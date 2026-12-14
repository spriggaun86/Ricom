create table if not exists public.strategy_rule_tests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  strategy_id uuid null references public.strategies(id) on delete set null,
  tick_values jsonb not null check (
    jsonb_typeof(tick_values) = 'array'
    and jsonb_array_length(tick_values) between 1 and 5000
  ),
  direction text not null check (direction in ('rise', 'fall')),
  threshold integer not null check (threshold between 1 and 100),
  matching_percent integer not null check (matching_percent between 0 and 100),
  moves_checked integer not null check (moves_checked between 1 and 5000),
  result text not null check (result in ('signal', 'no-signal')),
  evaluated_signals integer not null default 0 check (evaluated_signals >= 0),
  resolved_signals integer not null default 0 check (resolved_signals >= 0),
  favorable_signals integer not null default 0 check (favorable_signals >= 0 and favorable_signals <= resolved_signals),
  created_at timestamptz not null default now()
);

create index if not exists strategy_rule_tests_user_created_idx
  on public.strategy_rule_tests(user_id, created_at desc);
create index if not exists strategy_rule_tests_strategy_id_idx
  on public.strategy_rule_tests(strategy_id);

alter table public.strategy_rule_tests enable row level security;

drop policy if exists "Users can read their own rule tests" on public.strategy_rule_tests;
create policy "Users can read their own rule tests"
  on public.strategy_rule_tests for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own rule tests" on public.strategy_rule_tests;
create policy "Users can insert their own rule tests"
  on public.strategy_rule_tests for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and (strategy_id is null or exists (
      select 1 from public.strategies s
      where s.id = strategy_id and s.user_id = (select auth.uid())
    ))
  );

grant select, insert on public.strategy_rule_tests to authenticated;
