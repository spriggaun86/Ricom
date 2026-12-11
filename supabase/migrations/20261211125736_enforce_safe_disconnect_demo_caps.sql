create unique index if not exists ricom_protection_one_active_per_user_idx
  on public.ricom_protection_sessions(user_id)
  where status='active';

do $$
begin
 if not exists(select 1 from pg_constraint where conname='ricom_protection_demo_stake_cap') then
  alter table public.ricom_protection_sessions add constraint ricom_protection_demo_stake_cap check (max_stake <= 10);
 end if;
 if not exists(select 1 from pg_constraint where conname='ricom_protection_demo_loss_cap') then
  alter table public.ricom_protection_sessions add constraint ricom_protection_demo_loss_cap check (max_session_loss <= 25);
 end if;
 if not exists(select 1 from pg_constraint where conname='ricom_protection_demo_one_position') then
  alter table public.ricom_protection_sessions add constraint ricom_protection_demo_one_position check (max_open_positions = 1);
 end if;
end $$;

create or replace function private.ricom_protection_start_impl(
 p_client_id uuid,p_mode text,p_market_symbol text,p_max_stake numeric default 10,
 p_max_session_loss numeric default 25,p_max_open_positions integer default 1,
 p_heartbeat_interval_seconds integer default 15
) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); new_id uuid;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if p_mode <> 'demo' then raise exception 'Live protection cannot be armed: authenticated Deriv execution and broker-side contract protection are not connected.' using errcode='0A000'; end if;
 if p_client_id is null or p_market_symbol !~ '^[A-Za-z0-9_]{1,32}$'
   or p_max_stake <> 10 or p_max_session_loss <> 25 or p_max_open_positions <> 1
   or p_heartbeat_interval_seconds < 10 or p_heartbeat_interval_seconds > 120 then
   raise exception 'Only the approved demo safety profile is available: $10 max stake, $25 loss cap and one open position.' using errcode='22023';
 end if;
 update public.ricom_protection_sessions set status='safe_paused',paused_at=now(),
  pause_reason='A newer protection session was started.',updated_at=now()
 where user_id=actor and status='active';
 insert into public.ricom_protection_sessions(user_id,client_id,mode,market_symbol,max_stake,max_session_loss,max_open_positions,heartbeat_interval_seconds,heartbeat_at)
 values(actor,p_client_id,'demo',p_market_symbol,10,25,1,p_heartbeat_interval_seconds,now())
 returning id into new_id;
 return new_id;
end; $$;
