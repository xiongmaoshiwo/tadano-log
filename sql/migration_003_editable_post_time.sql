-- YAMA LOG: 既存投稿の記録時刻を保存しながら、表示用日時を追加。
-- 既存の行は直接更新しない。認証・RLS・操作履歴のルールも変更しない。
begin;
alter table public.posts
  add column if not exists posted_at timestamptz;
alter table public.posts
  add column if not exists timeline_at timestamptz
    generated always as (coalesce(posted_at, created_at)) stored;
create index if not exists posts_display_timeline_idx
  on public.posts (timeline_at desc, id desc);
commit;
notify pgrst, 'reload schema';
