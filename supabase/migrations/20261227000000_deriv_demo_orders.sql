-- Demo-only order ledger and server-enforced limits. Requires the Deriv OAuth vault migration.
-- Browser roles get no access; only the deriv-demo-trade Edge Function (service_role) uses these.
create table public.deriv_demo_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  symbol text not null,
  direction text not null check (direction in ('rise','fall')),
  stake numeric(10,2) not null check (stake > 0 and stake <= 10),
  duration_seconds integer not null check (duration_seconds between 15 and 300),
  status text not null default 'pending' check (status in ('pending','open','unknown','unresolved','settled','rejected')),
  contract_id bigint,
  profit numeric(12,2),
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);
create unique index deriv_demo_orders_one_active on public.deriv_demo_orders(user_id)
  where status in ('pending','open','unknown');
create index deriv_demo_orders_user_time on public.deriv_demo_orders(user_id, created_at desc);

create table public.deriv_demo_controls (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stopped boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.deriv_demo_orders enable row level security;
alter table public.deriv_demo_controls enable row level security;
revoke all on table public.deriv_demo_orders, public.deriv_demo_controls from public, anon, authenticated;
grant all on table public.deriv_demo_orders, public.deriv_demo_controls to service_role;

-- Checks every limit and reserves the order in one locked transaction.
create function public.reserve_deriv_demo_order(
  p_user_id uuid, p_request_id uuid, p_symbol text, p_direction text, p_stake numeric, p_duration integer
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  day_start timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  lost numeric; used integer; streak integer; new_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  -- An order whose outcome was never confirmed counts as a full loss.
  update public.deriv_demo_orders set status = 'unknown'
    where user_id = p_user_id and status = 'pending' and created_at < now() - interval '2 minutes';
  update public.deriv_demo_orders set status = 'unresolved', profit = -stake
    where user_id = p_user_id and status in ('unknown','open') and created_at < now() - interval '1 hour';

  if exists (select 1 from public.deriv_demo_controls where user_id = p_user_id and stopped) then
    return jsonb_build_object('reason', 'Emergency stop is on.');
  end if;
  if exists (select 1 from public.deriv_demo_orders where user_id = p_user_id and request_id = p_request_id) then
    return jsonb_build_object('reason', 'This order was already submitted.');
  end if;
  if exists (select 1 from public.deriv_demo_orders where user_id = p_user_id and status in ('pending','open','unknown')) then
    return jsonb_build_object('reason', 'Another demo order is still open or unconfirmed.');
  end if;

  select coalesce(sum(-profit) filter (where profit < 0), 0), count(*) filter (where status <> 'rejected')
    into lost, used
    from public.deriv_demo_orders where user_id = p_user_id and created_at >= day_start;
  if lost + p_stake > 25 then return jsonb_build_object('reason', 'Daily demo loss limit of 25 reached.'); end if;
  if used >= 20 then return jsonb_build_object('reason', 'Daily limit of 20 demo orders reached.'); end if;

  select count(*) filter (where profit < 0) into streak from (
    select profit from public.deriv_demo_orders
    where user_id = p_user_id and created_at >= day_start and profit is not null
    order by created_at desc limit 3
  ) recent;
  if streak >= 3 then return jsonb_build_object('reason', 'Stopped for today after 3 losses in a row.'); end if;

  insert into public.deriv_demo_orders(user_id, request_id, symbol, direction, stake, duration_seconds)
  values (p_user_id, p_request_id, p_symbol, p_direction, p_stake, p_duration) returning id into new_id;
  return jsonb_build_object('orderId', new_id);
end; $$;
revoke all on function public.reserve_deriv_demo_order(uuid,uuid,text,text,numeric,integer) from public, anon, authenticated;
grant execute on function public.reserve_deriv_demo_order(uuid,uuid,text,text,numeric,integer) to service_role;
