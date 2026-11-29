-- Run once in Supabase > SQL Editor. Stores scan history per account (each user only sees their own rows).
create table if not exists public.scan_history (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ca text not null check (char_length(ca) between 32 and 44),
  symbol text check (char_length(symbol) <= 24),
  name text check (char_length(name) <= 80),
  score int check (score between 0 and 100),
  level text check (level in ('LOW','MEDIUM','HIGH')),
  verdict text check (char_length(verdict) <= 20),
  created_at timestamptz not null default now()
);
create index if not exists scan_history_user_idx on public.scan_history (user_id, created_at desc);
alter table public.scan_history enable row level security;

-- Biar bisa di-Run ulang tanpa error "policy already exists"
drop policy if exists "read own history" on public.scan_history;
drop policy if exists "insert own history" on public.scan_history;
drop policy if exists "delete own history" on public.scan_history;

create policy "read own history"   on public.scan_history for select using (auth.uid() = user_id);
create policy "insert own history" on public.scan_history for insert with check (auth.uid() = user_id);
create policy "delete own history" on public.scan_history for delete using (auth.uid() = user_id);
