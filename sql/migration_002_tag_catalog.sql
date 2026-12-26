-- 旧「ただのログ」のDBを既に構築済みの場合に一度だけ実行。
-- 新規構築では schema.sql に同じ定義が含まれるため不要。
-- 過去の投稿を変更せず、既存のタグを登録済みタグとして初期登録する。
begin;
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
commit;
