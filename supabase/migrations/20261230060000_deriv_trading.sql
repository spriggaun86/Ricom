create table if not exists public.deriv_trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null unique,
  mode text not null check (mode in ('demo','real')),
  account_id text not null,
  symbol text not null,
  contract_type text not null check (contract_type in ('CALL','PUT')),
  stake numeric(12,2) not null check (stake > 0),
  status text not null default 'pending' check (status in ('pending','open','settled','rejected','unknown')),
  contract_id bigint,
  profit numeric(12,2),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists deriv_trades_user_day on public.deriv_trades (user_id, mode, created_at desc);
alter table public.deriv_trades enable row level security;
revoke all on table public.deriv_trades from public, anon, authenticated;
grant select, insert, update on table public.deriv_trades to service_role;

-- Atomically reserve a trade. Unsettled stakes count as possible losses.
create or replace function public.reserve_deriv_trade(
  p_user uuid, p_request uuid, p_mode text, p_account text,
  p_symbol text, p_type text, p_stake numeric, p_max_daily_loss numeric
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare exposure numeric; new_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_user::text || p_mode));
  select coalesce(sum(case
      when status = 'rejected' then 0
      when status = 'settled' then greatest(-coalesce(profit, -stake), 0)
      else stake end), 0)
    into exposure from public.deriv_trades
    where user_id = p_user and mode = p_mode
      and (status in ('pending','open','unknown')
        or created_at >= (pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'utc') at time zone 'utc'));
  if exposure + p_stake > p_max_daily_loss then
    raise exception 'daily_loss_limit';
  end if;
  insert into public.deriv_trades (user_id, request_id, mode, account_id, symbol, contract_type, stake)
    values (p_user, p_request, p_mode, p_account, p_symbol, p_type, p_stake) returning id into new_id;
  return new_id;
end $$;
revoke all on function public.reserve_deriv_trade(uuid,uuid,text,text,text,text,numeric,numeric) from public, anon, authenticated;
grant execute on function public.reserve_deriv_trade(uuid,uuid,text,text,text,text,numeric,numeric) to service_role;
