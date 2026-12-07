create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  plan_code text not null check (plan_code in ('pro_monthly','pro_annual')),
  status text not null default 'pending' check (status in ('pending','active','past_due','cancelled','expired')),
  provider text not null check (provider in ('flutterwave','pesapal','manual')),
  provider_customer_id text,
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  provider text not null check (provider in ('flutterwave','pesapal','manual')),
  provider_reference text unique,
  plan_code text not null check (plan_code in ('pro_monthly','pro_annual')),
  amount_kes numeric(12,2) not null check (amount_kes > 0),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'pending' check (status in ('pending','successful','failed','refunded')),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists subscriptions_user_status_idx on public.subscriptions(user_id, status);
create index if not exists payment_transactions_user_created_idx on public.payment_transactions(user_id, created_at desc);
create index if not exists payment_transactions_subscription_id_idx on public.payment_transactions(subscription_id);

alter table public.subscriptions enable row level security;
alter table public.payment_transactions enable row level security;

revoke all privileges on table public.subscriptions from anon, public, authenticated;
revoke all privileges on table public.payment_transactions from anon, public, authenticated;
grant select on table public.subscriptions to authenticated;
grant select on table public.payment_transactions to authenticated;

drop policy if exists "Users can view their own subscription" on public.subscriptions;
create policy "Users can view their own subscription"
  on public.subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can view their own payment transactions" on public.payment_transactions;
create policy "Users can view their own payment transactions"
  on public.payment_transactions for select to authenticated
  using ((select auth.uid()) = user_id);
