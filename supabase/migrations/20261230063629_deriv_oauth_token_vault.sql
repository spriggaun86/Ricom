-- Server-side Deriv OAuth token vault. Tokens are encrypted before they reach Postgres.
-- The table is in public only because Supabase PostgREST exposes configured schemas;
-- all browser roles have zero table privileges and no RLS policies. Only service_role can access it.
create table if not exists public.deriv_oauth_vault (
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
alter table public.deriv_oauth_vault enable row level security;
revoke all on table public.deriv_oauth_vault from public, anon, authenticated;
grant all on table public.deriv_oauth_vault to service_role;

create table if not exists public.deriv_oauth_exchange_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);
alter table public.deriv_oauth_exchange_limits enable row level security;
revoke all on table public.deriv_oauth_exchange_limits from public, anon, authenticated;
grant all on table public.deriv_oauth_exchange_limits to service_role;

create or replace function public.consume_deriv_oauth_exchange_limit(p_user_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare current_count integer;
begin
  if p_user_id is null then return false; end if;
  insert into public.deriv_oauth_exchange_limits(user_id, window_started_at, request_count)
  values (p_user_id, now(), 1)
  on conflict (user_id) do update
    set window_started_at = case
          when public.deriv_oauth_exchange_limits.window_started_at < now() - interval '1 minute'
            then now()
          else public.deriv_oauth_exchange_limits.window_started_at
        end,
        request_count = case
          when public.deriv_oauth_exchange_limits.window_started_at < now() - interval '1 minute'
            then 1
          else public.deriv_oauth_exchange_limits.request_count + 1
        end
  returning request_count into current_count;
  return current_count <= 3;
end;
$$;
revoke all on function public.consume_deriv_oauth_exchange_limit(uuid) from public, anon, authenticated;
grant execute on function public.consume_deriv_oauth_exchange_limit(uuid) to service_role;

-- One active, expiring OAuth attempt per Ricom user. Store only a hash of the CSRF state.
create table if not exists public.deriv_oauth_pending (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state_hash text not null check (state_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.deriv_oauth_pending enable row level security;
revoke all on table public.deriv_oauth_pending from public, anon, authenticated;
grant all on table public.deriv_oauth_pending to service_role;
