create schema if not exists private;

create table if not exists private.chat_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  request_count integer not null check (request_count >= 0),
  window_started_at timestamptz not null
);

create index if not exists chat_rate_limits_window_idx
  on private.chat_rate_limits (window_started_at);

alter table private.chat_rate_limits enable row level security;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;
revoke all on private.chat_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on private.chat_rate_limits to service_role;

create or replace function public.consume_chat_rate_limit(
  p_user_id uuid,
  p_limit integer default 10,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_user_id is null or p_limit < 1 or p_limit > 100
     or p_window_seconds < 1 or p_window_seconds > 3600 then
    return false;
  end if;

  insert into private.chat_rate_limits (user_id, request_count, window_started_at)
  values (p_user_id, 1, clock_timestamp())
  on conflict (user_id) do update
    set request_count = case
      when private.chat_rate_limits.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds) then 1
      else least(private.chat_rate_limits.request_count + 1, p_limit + 1)
    end,
    window_started_at = case
      when private.chat_rate_limits.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds) then clock_timestamp()
      else private.chat_rate_limits.window_started_at
    end
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_chat_rate_limit(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_chat_rate_limit(uuid, integer, integer) to service_role;