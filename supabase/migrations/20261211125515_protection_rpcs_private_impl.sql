grant usage on schema private to authenticated;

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
   or p_max_stake <= 0 or p_max_stake > 10000
   or p_max_session_loss <= 0 or p_max_session_loss > 10000
   or p_max_open_positions < 1 or p_max_open_positions > 10
   or p_heartbeat_interval_seconds < 10 or p_heartbeat_interval_seconds > 120 then
   raise exception 'Invalid protection settings.' using errcode='22023';
 end if;
 update public.ricom_protection_sessions set status='safe_paused',paused_at=now(),
  pause_reason='A newer protection session was started.',updated_at=now()
 where user_id=actor and status='active';
 insert into public.ricom_protection_sessions(user_id,client_id,mode,market_symbol,max_stake,max_session_loss,max_open_positions,heartbeat_interval_seconds,heartbeat_at)
 values(actor,p_client_id,'demo',p_market_symbol,p_max_stake,p_max_session_loss,p_max_open_positions,p_heartbeat_interval_seconds,now())
 returning id into new_id;
 return new_id;
end; $$;

create or replace function private.ricom_protection_heartbeat_impl(p_session_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); changed integer;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
 update public.ricom_protection_sessions set heartbeat_at=now(),updated_at=now()
 where id=p_session_id and user_id=actor and status='active';
 get diagnostics changed=row_count; return changed=1;
end; $$;

create or replace function private.ricom_protection_pause_impl(p_session_id uuid,p_reason text default 'Paused by customer')
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); changed integer;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
 update public.ricom_protection_sessions set status='safe_paused',paused_at=now(),
  pause_reason=left(coalesce(nullif(trim(p_reason),''),'Paused by customer'),160),updated_at=now()
 where id=p_session_id and user_id=actor and status='active';
 get diagnostics changed=row_count; return changed=1;
end; $$;

create or replace function private.ricom_protection_resume_impl(p_session_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); changed integer;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
 update public.ricom_protection_sessions set status='active',heartbeat_at=now(),paused_at=null,
  stopped_at=null,pause_reason=null,updated_at=now()
 where id=p_session_id and user_id=actor and status='safe_paused' and mode='demo';
 get diagnostics changed=row_count; return changed=1;
end; $$;

create or replace function private.ricom_protection_stop_impl(p_session_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); changed integer;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
 update public.ricom_protection_sessions set status='stopped',stopped_at=now(),updated_at=now(),
  pause_reason='Stopped by customer'
 where id=p_session_id and user_id=actor and status<>'stopped';
 get diagnostics changed=row_count; return changed=1;
end; $$;

revoke all on function private.ricom_protection_start_impl(uuid,text,text,numeric,numeric,integer,integer) from public,anon;
revoke all on function private.ricom_protection_heartbeat_impl(uuid) from public,anon;
revoke all on function private.ricom_protection_pause_impl(uuid,text) from public,anon;
revoke all on function private.ricom_protection_resume_impl(uuid) from public,anon;
revoke all on function private.ricom_protection_stop_impl(uuid) from public,anon;
grant execute on function private.ricom_protection_start_impl(uuid,text,text,numeric,numeric,integer,integer) to authenticated;
grant execute on function private.ricom_protection_heartbeat_impl(uuid) to authenticated;
grant execute on function private.ricom_protection_pause_impl(uuid,text) to authenticated;
grant execute on function private.ricom_protection_resume_impl(uuid) to authenticated;
grant execute on function private.ricom_protection_stop_impl(uuid) to authenticated;

create or replace function public.ricom_protection_start(
 p_client_id uuid,p_mode text,p_market_symbol text,p_max_stake numeric default 10,
 p_max_session_loss numeric default 25,p_max_open_positions integer default 1,
 p_heartbeat_interval_seconds integer default 15
) returns uuid language sql security invoker set search_path='' as $$
 select private.ricom_protection_start_impl($1,$2,$3,$4,$5,$6,$7);
$$;
create or replace function public.ricom_protection_heartbeat(p_session_id uuid)
returns boolean language sql security invoker set search_path='' as $$
 select private.ricom_protection_heartbeat_impl($1);
$$;
create or replace function public.ricom_protection_pause(p_session_id uuid,p_reason text default 'Paused by customer')
returns boolean language sql security invoker set search_path='' as $$
 select private.ricom_protection_pause_impl($1,$2);
$$;
create or replace function public.ricom_protection_resume(p_session_id uuid)
returns boolean language sql security invoker set search_path='' as $$
 select private.ricom_protection_resume_impl($1);
$$;
create or replace function public.ricom_protection_stop(p_session_id uuid)
returns boolean language sql security invoker set search_path='' as $$
 select private.ricom_protection_stop_impl($1);
$$;

revoke all on function public.ricom_protection_start(uuid,text,text,numeric,numeric,integer,integer) from public,anon;
revoke all on function public.ricom_protection_heartbeat(uuid) from public,anon;
revoke all on function public.ricom_protection_pause(uuid,text) from public,anon;
revoke all on function public.ricom_protection_resume(uuid) from public,anon;
revoke all on function public.ricom_protection_stop(uuid) from public,anon;
grant execute on function public.ricom_protection_start(uuid,text,text,numeric,numeric,integer,integer) to authenticated;
grant execute on function public.ricom_protection_heartbeat(uuid) to authenticated;
grant execute on function public.ricom_protection_pause(uuid,text) to authenticated;
grant execute on function public.ricom_protection_resume(uuid) to authenticated;
grant execute on function public.ricom_protection_stop(uuid) to authenticated;
