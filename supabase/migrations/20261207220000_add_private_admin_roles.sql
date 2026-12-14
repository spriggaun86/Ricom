create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists private.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin')),
  created_at timestamptz not null default now()
);

alter table private.user_roles enable row level security;
revoke all on table private.user_roles from public, anon;
grant select on table private.user_roles to authenticated;

drop policy if exists "Users can read their own Ricom role" on private.user_roles;
create policy "Users can read their own Ricom role"
on private.user_roles for select to authenticated
using (user_id = (select auth.uid()));

create or replace function public.is_ricom_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from private.user_roles as ur
    where ur.user_id = (select auth.uid())
      and ur.role = 'admin'
  );
$$;

revoke all on function public.is_ricom_admin() from public, anon;
grant execute on function public.is_ricom_admin() to authenticated;
