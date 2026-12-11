create extension if not exists pg_cron with schema pg_catalog;

create table if not exists public.ricom_protection_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null,
  mode text not null check (mode in ('demo','live')),
  status text not null default 'active' check (status in ('active','safe_paused','stopped')),
  market_symbol text not null check (market_symbol ~ '^[A-Za-z0-9_]{1,32}$'),
  max_stake numeric(14,2) not null check (max_stake > 0 and max_stake <= 10000),
  max_session_loss numeric(14,2) not null check (max_session_loss > 0 and max_session_loss <= 10000),
  max_open_positions integer not null check (max_open_positions between 1 and 10),
  heartbeat_interval_seconds integer not null default 15 check (heartbeat_interval_seconds between 10 and 120),
  heartbeat_at timestamptz not null default now(),
  started_at timestamptz not null default now(),
  paused_at timestamptz,
  stopped_at timestamptz,
  pause_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ricom_protection_sessions_user_idx
  on public.ricom_protection_sessions(user_id, created_at desc);
create index if not exists ricom_protection_sessions_watchdog_idx
  on public.ricom_protection_sessions(status, heartbeat_at)
  where status = 'active';

alter table public.ricom_protection_sessions enable row level security;
revoke all privileges on table public.ricom_protection_sessions from public, anon, authenticated;
grant select on table public.ricom_protection_sessions to authenticated;

drop policy if exists "Users and admins can read protection sessions" on public.ricom_protection_sessions;
create policy "Users and admins can read protection sessions"
  on public.ricom_protection_sessions for select to authenticated
  using ((select auth.uid()) = user_id or (select public.is_ricom_admin()));

create or replace function public.ricom_protection_start(
  p_client_id uuid,
  p_mode text,
  p_market_symbol text,
  p_max_stake numeric default 10,
  p_max_session_loss numeric default 25,
  p_max_open_positions integer default 1,
  p_heartbeat_interval_seconds integer default 15
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); new_id uuid;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_mode <> 'demo' then
    raise exception 'Live protection cannot be armed: authenticated Deriv execution and broker-side contract protection are not connected.' using errcode = '0A000';
  end if;
  if p_client_id is null or p_market_symbol !~ '^[A-Za-z0-9_]{1,32}$'
    or p_max_stake <= 0 or p_max_stake > 10000
    or p_max_session_loss <= 0 or p_max_session_loss > 10000
    or p_max_open_positions < 1 or p_max_open_positions > 10
    or p_heartbeat_interval_seconds < 10 or p_heartbeat_interval_seconds > 120 then
    raise exception 'Invalid protection settings.' using errcode = '22023';
  end if;

  update public.ricom_protection_sessions
  set status = 'safe_paused', paused_at = now(),
      pause_reason = 'A newer protection session was started.',
      updated_at = now()
  where user_id = actor and status = 'active';

  insert into public.ricom_protection_sessions(
    user_id, client_id, mode, market_symbol, max_stake, max_session_loss,
    max_open_positions, heartbeat_interval_seconds, heartbeat_at
  ) values (
    actor, p_client_id, 'demo', p_market_symbol, p_max_stake, p_max_session_loss,
    p_max_open_positions, p_heartbeat_interval_seconds, now()
  ) returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.ricom_protection_heartbeat(p_session_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); changed integer;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  update public.ricom_protection_sessions
  set heartbeat_at = now(), updated_at = now()
  where id = p_session_id and user_id = actor and status = 'active';
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

create or replace function public.ricom_protection_pause(p_session_id uuid, p_reason text default 'Paused by customer')
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); changed integer;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  update public.ricom_protection_sessions
  set status = 'safe_paused', paused_at = now(),
      pause_reason = left(coalesce(nullif(trim(p_reason),''),'Paused by customer'),160),
      updated_at = now()
  where id = p_session_id and user_id = actor and status = 'active';
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

create or replace function public.ricom_protection_resume(p_session_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); changed integer;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  update public.ricom_protection_sessions
  set status = 'active', heartbeat_at = now(), paused_at = null,
      stopped_at = null, pause_reason = null, updated_at = now()
  where id = p_session_id and user_id = actor and status = 'safe_paused' and mode = 'demo';
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

create or replace function public.ricom_protection_stop(p_session_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid(); changed integer;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  update public.ricom_protection_sessions
  set status = 'stopped', stopped_at = now(), updated_at = now(),
      pause_reason = 'Stopped by customer'
  where id = p_session_id and user_id = actor and status <> 'stopped';
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

revoke all on function public.ricom_protection_start(uuid,text,text,numeric,numeric,integer,integer) from public, anon;
revoke all on function public.ricom_protection_heartbeat(uuid) from public, anon;
revoke all on function public.ricom_protection_pause(uuid,text) from public, anon;
revoke all on function public.ricom_protection_resume(uuid) from public, anon;
revoke all on function public.ricom_protection_stop(uuid) from public, anon;
grant execute on function public.ricom_protection_start(uuid,text,text,numeric,numeric,integer,integer) to authenticated;
grant execute on function public.ricom_protection_heartbeat(uuid) to authenticated;
grant execute on function public.ricom_protection_pause(uuid,text) to authenticated;
grant execute on function public.ricom_protection_resume(uuid) to authenticated;
grant execute on function public.ricom_protection_stop(uuid) to authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'ricom-safe-disconnect-watchdog') then
    perform cron.unschedule('ricom-safe-disconnect-watchdog');
  end if;
  perform cron.schedule(
    'ricom-safe-disconnect-watchdog',
    '30 seconds',
    $job$
      update public.ricom_protection_sessions
      set status = 'safe_paused',
          paused_at = now(),
          pause_reason = 'Heartbeat missed: device or internet connection may be unavailable.',
          updated_at = now()
      where status = 'active'
        and heartbeat_at < now() - make_interval(secs => heartbeat_interval_seconds * 3);
    $job$
  );
end;
$$;
