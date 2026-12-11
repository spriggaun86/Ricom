create table if not exists public.user_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
create index if not exists user_presence_last_seen_idx on public.user_presence(last_seen_at desc);
alter table public.user_presence enable row level security;
revoke all privileges on table public.user_presence from public, anon, authenticated;

create or replace function public.ricom_presence_heartbeat()
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  insert into public.user_presence(user_id,last_seen_at) values(actor,now())
  on conflict(user_id) do update set last_seen_at=excluded.last_seen_at;
end; $$;

create or replace function public.ricom_presence_offline()
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is not null then delete from public.user_presence where user_id=actor; end if;
end; $$;

create or replace function public.ricom_admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); payload jsonb;
begin
  if actor is null or not exists(select 1 from private.user_roles ur where ur.user_id=actor and ur.role='admin') then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'total_users',(select count(*) from auth.users),
    'online_users',(select count(*) from public.user_presence where last_seen_at>now()-interval '90 seconds'),
    'active_subscriptions',(select count(*) from public.subscriptions where status='active'),
    'strategy_tests',(select count(*) from public.strategy_rule_tests),
    'active_simulations',(select count(*) from public.simulation_runs where status in ('queued','running')),
    'admin_accounts',(select count(*) from private.user_roles where role='admin'),
    'live_broker_deals',null,
    'broker_execution_connected',false,
    'updated_at',now()
  ) into payload;
  return payload;
end; $$;

revoke all on function public.ricom_presence_heartbeat() from public,anon;
revoke all on function public.ricom_presence_offline() from public,anon;
revoke all on function public.ricom_admin_overview() from public,anon;
grant execute on function public.ricom_presence_heartbeat() to authenticated;
grant execute on function public.ricom_presence_offline() to authenticated;
grant execute on function public.ricom_admin_overview() to authenticated;
