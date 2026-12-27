-- Private, first-party analytics. Run after schema.sql and migration_003 on an existing project.
-- Only aggregate dates/counts persist. Daily random browser/visit IDs are kept transiently
-- for de-duplication and removed on the next day with a visit. Existing posts are untouched.
begin;
create table if not exists log_private.analytics_daily (
  day date not null,
  target_id uuid not null,
  views bigint not null default 0 check (views >= 0),
  visitors bigint not null default 0 check (visitors >= 0),
  primary key (day, target_id)
);
create table if not exists log_private.analytics_events (
  day date not null,
  visitor_id uuid not null,
  visit_id uuid not null,
  target_id uuid not null,
  primary key (day, visit_id, target_id)
);
create index if not exists analytics_event_visitor_idx
  on log_private.analytics_events(day, visitor_id, target_id);
create table if not exists log_private.analytics_excluded (
  day date not null,
  visitor_id uuid not null,
  primary key(day, visitor_id)
);
alter table log_private.analytics_daily enable row level security;
alter table log_private.analytics_events enable row level security;
alter table log_private.analytics_excluded enable row level security;
revoke all on log_private.analytics_daily, log_private.analytics_events,
  log_private.analytics_excluded from public, anon, authenticated;

-- target_id = zero UUID denotes an actual page load, rather than a post impression.
create or replace function public.record_log_view(
  p_visitor uuid, p_visit uuid, p_post uuid default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'Asia/Tokyo')::date;
  v_site constant uuid := '00000000-0000-0000-0000-000000000000';
  v_target uuid := coalesce(p_post, v_site);
  v_first boolean;
begin
  -- Authenticated administrators are excluded even if a client ignores its local setting.
  if exists(select 1 from log_private.admins where user_id = auth.uid()) then return; end if;
  if p_visitor is null or p_visit is null or p_visitor = v_site or p_visit = v_site then return; end if;
  if p_post is not null and not exists(select 1 from public.posts where id = p_post) then return; end if;
  -- Primary key makes duplicate/retried requests idempotent; serialize per daily browser
  -- so that two tabs do not both count it as a unique visitor.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_visitor::text, 0));
  if exists(select 1 from log_private.analytics_excluded where day=v_day and visitor_id=p_visitor) then return; end if;
  if (select count(*) from log_private.analytics_events where day=v_day and visitor_id=p_visitor) >= 500 then return; end if;
  if p_post is not null and not exists (
    select 1 from log_private.analytics_events
    where day=v_day and visitor_id=p_visitor and visit_id=p_visit and target_id=v_site
  ) then return; end if;
  if p_post is null then
    delete from log_private.analytics_events where day < v_day;
    delete from log_private.analytics_excluded where day < v_day;
  end if;
  select not exists (
    select 1 from log_private.analytics_events
    where day=v_day and visitor_id=p_visitor and target_id=v_target
  ) into v_first;
  insert into log_private.analytics_events(day,visitor_id,visit_id,target_id)
    values(v_day,p_visitor,p_visit,v_target) on conflict do nothing;
  if not found then return; end if;
  insert into log_private.analytics_daily as a(day,target_id,views,visitors)
    values(v_day,v_target,1,case when v_first then 1 else 0 end)
    on conflict(day,target_id) do update
    set views=a.views+1, visitors=a.visitors+excluded.visitors;
end;
$$;
revoke all on function public.record_log_view(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.record_log_view(uuid,uuid,uuid) to anon, authenticated;

-- If the owner browsed while logged out today, remove only that browser's counts
-- when they subsequently authenticate. Its daily ID cannot identify other days.
create or replace function public.exclude_my_log_views(p_visitor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'Asia/Tokyo')::date;
begin
  if not exists(select 1 from log_private.admins where user_id=auth.uid()) then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if p_visitor is null then return; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_visitor::text, 0));
  insert into log_private.analytics_excluded(day,visitor_id) values(v_day,p_visitor) on conflict do nothing;
  with removed as (
    delete from log_private.analytics_events
    where day=v_day and visitor_id=p_visitor returning target_id
  ), totals as (
    select target_id,count(*) as views from removed group by target_id
  )
  update log_private.analytics_daily a
  set views=greatest(0,a.views-t.views),visitors=greatest(0,a.visitors-1)
  from totals t where a.day=v_day and a.target_id=t.target_id;
end;
$$;
revoke all on function public.exclude_my_log_views(uuid) from public, anon, authenticated;
grant execute on function public.exclude_my_log_views(uuid) to authenticated;

-- Only the authenticated administrator may retrieve aggregate counts.
create or replace function public.get_log_analytics(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_start date := v_today - (greatest(1,least(coalesce(p_days,30),90))-1);
  v_site constant uuid := '00000000-0000-0000-0000-000000000000';
  v_result jsonb;
begin
  if not exists(select 1 from log_private.admins where user_id=auth.uid()) then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  select jsonb_build_object(
    'summary', (
      select jsonb_build_object(
        'views',coalesce(sum(views) filter(where target_id=v_site and day>=v_start),0),
        'visitors',coalesce(sum(visitors) filter(where target_id=v_site and day>=v_start),0),
        'post_views',coalesce(sum(views) filter(where target_id<>v_site and day>=v_start),0),
        'total_views',coalesce(sum(views) filter(where target_id=v_site),0)
      ) from log_private.analytics_daily
    ),
    'days',(
      select coalesce(jsonb_agg(to_jsonb(d) order by d.day),'[]'::jsonb)
      from (
        select g.day::date as day,
          coalesce(sum(a.views) filter(where a.target_id=v_site),0) as views,
          coalesce(sum(a.visitors) filter(where a.target_id=v_site),0) as visitors,
          coalesce(sum(a.views) filter(where a.target_id<>v_site),0) as post_views
        from generate_series(v_start::timestamp,v_today::timestamp,interval '1 day') g(day)
        left join log_private.analytics_daily a on a.day=g.day::date
        group by g.day
      ) d
    ),
    'posts',(
      select coalesce(jsonb_agg(to_jsonb(p) order by p.views desc,p.posted_at desc),'[]'::jsonb)
      from (
        select b.id, left(b.body,120) as body, b.timeline_at as posted_at,
          coalesce(sum(a.views) filter(where a.day>=v_start),0) as views,
          coalesce(sum(a.visitors) filter(where a.day>=v_start),0) as visitors,
          coalesce(sum(a.views),0) as total_views
        from public.posts b
        left join log_private.analytics_daily a on a.target_id=b.id
        group by b.id,b.body,b.timeline_at
        order by views desc,b.timeline_at desc,b.id desc limit 100
      ) p
    )
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.get_log_analytics(integer) from public, anon, authenticated;
grant execute on function public.get_log_analytics(integer) to authenticated;
commit;
notify pgrst, 'reload schema';
