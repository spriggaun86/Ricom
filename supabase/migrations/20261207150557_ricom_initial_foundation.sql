-- Baseline for the core application tables.
--
-- Reconstructed from the live production schema (December 2026) because the original
-- "ricom_initial_foundation" migration was applied outside version control. It uses the same
-- version number as the production migration history, so `supabase db push` skips it on
-- production, while a fresh database (staging, local) can now be built from this repository.
-- Every statement is idempotent.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique check (username is null or (char_length(username) >= 3 and char_length(username) <= 24)),
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) >= 1 and char_length(name) <= 80),
  description text,
  broker text not null default 'deriv' check (broker = 'deriv'),
  market text,
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  is_template boolean not null default false,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.simulation_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  strategy_id uuid references public.strategies(id) on delete set null,
  market text not null,
  status text not null default 'queued' check (status in ('queued','running','completed','stopped','failed')),
  starting_balance numeric not null default 1000 check (starting_balance > 0),
  ending_balance numeric,
  total_trades integer not null default 0 check (total_trades >= 0),
  winning_trades integer not null default 0 check (winning_trades >= 0),
  losing_trades integer not null default 0 check (losing_trades >= 0),
  net_profit numeric not null default 0,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.simulated_trades (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.simulation_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  sequence_number integer not null check (sequence_number > 0),
  direction text not null check (direction in ('rise','fall')),
  stake numeric not null check (stake > 0),
  duration_ticks integer not null check (duration_ticks >= 1 and duration_ticks <= 10000),
  entry_value numeric,
  exit_value numeric,
  outcome text not null check (outcome in ('pending','win','loss','draw')),
  profit_loss numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (run_id, sequence_number)
);

alter table public.profiles enable row level security;
alter table public.strategies enable row level security;
alter table public.simulation_runs enable row level security;
alter table public.simulated_trades enable row level security;

drop policy if exists "Profiles are viewable by owner" on public.profiles;
create policy "Profiles are viewable by owner" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "Users can create own profile" on public.profiles;
create policy "Users can create own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "Users can view own strategies and public templates" on public.strategies;
create policy "Users can view own strategies and public templates" on public.strategies
  for select to authenticated using (((select auth.uid()) = user_id) or (is_template = true));
drop policy if exists "Users can create own strategies" on public.strategies;
create policy "Users can create own strategies" on public.strategies
  for insert to authenticated with check (((select auth.uid()) = user_id) and (is_template = false));
drop policy if exists "Users can update own strategies" on public.strategies;
create policy "Users can update own strategies" on public.strategies
  for update to authenticated
  using (((select auth.uid()) = user_id) and (is_template = false))
  with check (((select auth.uid()) = user_id) and (is_template = false));
drop policy if exists "Users can delete own strategies" on public.strategies;
create policy "Users can delete own strategies" on public.strategies
  for delete to authenticated using (((select auth.uid()) = user_id) and (is_template = false));

drop policy if exists "Users can view own simulation runs" on public.simulation_runs;
create policy "Users can view own simulation runs" on public.simulation_runs
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can create own simulation runs" on public.simulation_runs;
create policy "Users can create own simulation runs" on public.simulation_runs
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update own simulation runs" on public.simulation_runs;
create policy "Users can update own simulation runs" on public.simulation_runs
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "Users can view own simulated trades" on public.simulated_trades;
create policy "Users can view own simulated trades" on public.simulated_trades
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can create own simulated trades" on public.simulated_trades;
create policy "Users can create own simulated trades" on public.simulated_trades
  for insert to authenticated with check (
    ((select auth.uid()) = user_id)
    and exists (
      select 1 from public.simulation_runs r
      where r.id = simulated_trades.run_id and r.user_id = (select auth.uid())
    )
  );
