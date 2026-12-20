-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- One private row per user holding the whole reading state as JSON.
create table if not exists public.reading_state (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.reading_state enable row level security;

drop policy if exists "own row select" on public.reading_state;
drop policy if exists "own row insert" on public.reading_state;
drop policy if exists "own row update" on public.reading_state;
drop policy if exists "own row delete" on public.reading_state;

create policy "own row select" on public.reading_state for select to authenticated using ((select auth.uid()) = user_id);
create policy "own row insert" on public.reading_state for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own row update" on public.reading_state for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own row delete" on public.reading_state for delete to authenticated using ((select auth.uid()) = user_id);

-- Nobody who is signed out can read or write anything.
revoke all on public.reading_state from anon;
grant select, insert, update, delete on public.reading_state to authenticated;
