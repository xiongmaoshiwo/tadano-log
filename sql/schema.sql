-- 「趣味ログ」専用の新しい Supabase プロジェクト向け。
-- 初回に SQL Editor に貼り付けて実行してください。既存 DB に無断で適用しないこと。
begin;

create schema if not exists log_private;
revoke all on schema log_private from public, anon, authenticated;

create table log_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
revoke all on log_private.admins from public, anon, authenticated;
alter table log_private.admins enable row level security;

create function public.is_log_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from log_private.admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_log_admin() from public, anon, authenticated;
grant execute on function public.is_log_admin() to authenticated;

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  tags text[] not null default '{}' check (cardinality(tags) <= 10 and array_position(tags, null) is null),
  image_url text check (image_url is null or (image_url like 'https://%' and char_length(image_url) <= 2048)),
  image_path text check (image_path is null or char_length(image_path) <= 500),
  link_url text check (link_url is null or ((link_url like 'https://%' or link_url like 'http://%') and char_length(link_url) <= 2048)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  posted_at timestamptz,
  timeline_at timestamptz generated always as (coalesce(posted_at, created_at)) stored
);
create index posts_timeline_idx on public.posts (created_at desc, id desc);
create index posts_display_timeline_idx on public.posts (timeline_at desc, id desc);
create index posts_tags_idx on public.posts using gin(tags);

alter table public.posts enable row level security;
revoke all on public.posts from public, anon, authenticated;
grant select on public.posts to anon, authenticated;
grant insert, update, delete on public.posts to authenticated;
create policy posts_public_read on public.posts for select to anon, authenticated using (true);
create policy posts_admin_insert on public.posts for insert to authenticated with check ((select public.is_log_admin()));
create policy posts_admin_update on public.posts for update to authenticated using ((select public.is_log_admin())) with check ((select public.is_log_admin()));
create policy posts_admin_delete on public.posts for delete to authenticated using ((select public.is_log_admin()));

-- 管理者が登録・削除できるタグの独立したリスト。過去投稿のタグは変更しない。
create table public.log_tags (
  tag text primary key check (char_length(tag) between 1 and 30 and tag !~ '[[:space:]#,、]'),
  created_at timestamptz not null default now()
);
insert into public.log_tags(tag)
select distinct t.tag from public.posts p cross join lateral unnest(p.tags) as t(tag)
where char_length(t.tag) between 1 and 30 and t.tag !~ '[[:space:]#,、]';
alter table public.log_tags enable row level security;
revoke all on public.log_tags from public, anon, authenticated;
grant select, insert, delete on public.log_tags to authenticated;
create policy log_tags_admin_read on public.log_tags for select to authenticated using ((select public.is_log_admin()));
create policy log_tags_admin_insert on public.log_tags for insert to authenticated with check ((select public.is_log_admin()));
create policy log_tags_admin_delete on public.log_tags for delete to authenticated using ((select public.is_log_admin()));

create table public.post_logs (
  id bigint generated always as identity primary key,
  post_id uuid not null,
  operation text not null check (operation in ('INSERT','UPDATE','DELETE')),
  actor_id uuid,
  created_at timestamptz not null default now(),
  body text not null,
  before_body text,
  before_snapshot jsonb,
  after_snapshot jsonb
);
-- ログには削除内容も保存するため、投稿への外部キーは設けない。
alter table public.post_logs enable row level security;
revoke all on public.post_logs from public, anon, authenticated;
grant select on public.post_logs to authenticated;
create policy post_logs_admin_read on public.post_logs for select to authenticated using ((select public.is_log_admin()));
create index post_logs_time_idx on public.post_logs (created_at desc, id desc);

create function log_private.set_post_times()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := new.created_at;
  else
    new.id := old.id;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function log_private.set_post_times() from public, anon, authenticated;
create trigger posts_set_times before insert or update on public.posts
for each row execute function log_private.set_post_times();

create function log_private.audit_post()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into public.post_logs(post_id, operation, actor_id, body, before_body, before_snapshot)
    values (old.id, tg_op, auth.uid(), old.body, old.body, to_jsonb(old));
    return old;
  elsif tg_op = 'UPDATE' then
    insert into public.post_logs(post_id, operation, actor_id, body, before_body, before_snapshot, after_snapshot)
    values (new.id, tg_op, auth.uid(), new.body, old.body, to_jsonb(old), to_jsonb(new));
  else
    insert into public.post_logs(post_id, operation, actor_id, body, after_snapshot)
    values (new.id, tg_op, auth.uid(), new.body, to_jsonb(new));
  end if;
  return new;
end;
$$;
revoke all on function log_private.audit_post() from public, anon, authenticated;
create trigger posts_audit after insert or update or delete on public.posts
for each row execute function log_private.audit_post();

-- 公開タイムラインのタグ一覧。権限は posts の RLS に従う。
create function public.list_log_tags()
returns table(tag text)
language sql stable security invoker
set search_path = ''
as $$
  select distinct t.tag from public.posts p cross join lateral unnest(p.tags) as t(tag)
  order by t.tag;
$$;
revoke all on function public.list_log_tags() from public, anon, authenticated;
grant execute on function public.list_log_tags() to anon, authenticated;

-- 公開記事の画像保存用。ファイル自体はURLを知っていれば誰でもアクセス可能。
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('post-images', 'post-images', true, 5242880, array['image/jpeg','image/png','image/webp','image/gif']);
create policy log_images_admin_insert on storage.objects for insert to authenticated
with check (bucket_id = 'post-images' and (select public.is_log_admin()));

commit;

-- ログインして auth.users に自分のGitHubユーザーができた後、
-- Authentication > Users の UUID を確認し、以下を別途実行してください。
-- insert into log_private.admins(user_id) values ('YOUR-USER-UUID'::uuid);
--
-- 他のユーザーはログインできても、書き込み権限は得られません。
-- 初回のアカウント作成後、必要に応じて新規ユーザー登録を無効化してください。
