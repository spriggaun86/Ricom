-- Server-side Deriv OAuth token vault. Tokens are encrypted before they reach Postgres.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.deriv_oauth_vault (
  user_id uuid primary key references auth.users(id) on delete cascade,
  encrypted_access_token text not null,
  encryption_iv text not null,
  token_expires_at timestamptz not null,
  token_type text not null default 'Bearer' check (token_type = 'Bearer'),
  accounts jsonb not null default '[]'::jsonb check (jsonb_typeof(accounts) = 'array'),
  accounts_last_checked_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table private.deriv_oauth_vault enable row level security;
revoke all on table private.deriv_oauth_vault from public, anon, authenticated;
grant all on table private.deriv_oauth_vault to service_role;

create table if not exists private.deriv_oauth_exchange_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);
alter table private.deriv_oauth_exchange_limits enable row level security;
revoke all on table private.deriv_oauth_exchange_limits from public, anon, authenticated;
grant all on table private.deriv_oauth_exchange_limits to service_role;

create or replace function private.consume_deriv_oauth_exchange_limit(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare current_count integer;
begin
  if p_user_id is null then return false; end if;
  insert into private.deriv_oauth_exchange_limits(user_id, window_started_at, request_count)
  values (p_user_id, now(), 1)
  on conflict (user_id) do update
    set window_started_at = case
          when private.deriv_oauth_exchange_limits.window_started_at < now() - interval '1 minute'
            then now()
          else private.deriv_oauth_exchange_limits.window_started_at
        end,
        request_count = case
          when private.deriv_oauth_exchange_limits.window_started_at < now() - interval '1 minute'
            then 1
          else private.deriv_oauth_exchange_limits.request_count + 1
        end
  returning request_count into current_count;
  return current_count <= 3;
end;
$$;
revoke all on function private.consume_deriv_oauth_exchange_limit(uuid) from public, anon, authenticated;
grant execute on function private.consume_deriv_oauth_exchange_limit(uuid) to service_role;
