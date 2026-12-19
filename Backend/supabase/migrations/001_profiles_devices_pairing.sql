-- 001_profiles_devices_pairing.sql
-- Developer 2: Database foundation, pairing, and Agent identity

create extension if not exists "pgcrypto";

-- 1. Application user profiles (linked to Supabase auth.users; no password storage)
create table if not exists public.profiles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    display_name text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 2. Registered DiskLens Local Agents
create table if not exists public.devices (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    installation_id text unique not null,
    device_name text not null,
    os_name text not null,
    agent_version text not null,
    status text not null default 'registered'
        check (status in ('registered', 'paired', 'online', 'offline', 'revoked')),
    last_seen_at timestamptz,
    created_at timestamptz not null default now(),
    revoked_at timestamptz
);

-- 3. Short-lived, single-use pairing codes (hashed only)
create table if not exists public.pairing_codes (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    code_hash text not null,
    expires_at timestamptz not null,
    consumed_at timestamptz,
    created_at timestamptz not null default now()
);

-- 4. Hashed Agent credentials (enrollment, access, refresh)
create table if not exists public.agent_credentials (
    id uuid primary key default gen_random_uuid(),
    device_id uuid not null references public.devices(id) on delete cascade,
    credential_hash text not null,
    credential_type text not null
        check (credential_type in ('enrollment', 'access', 'refresh')),
    expires_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz not null default now()
);

-- Indexes for ownership, status, and token/code lookup
create index if not exists idx_devices_user_status
    on public.devices(user_id, status);

create index if not exists idx_pairing_codes_hash
    on public.pairing_codes(code_hash);

create index if not exists idx_pairing_codes_user_created
    on public.pairing_codes(user_id, created_at desc);

create index if not exists idx_agent_credentials_device
    on public.agent_credentials(device_id, credential_type);

create index if not exists idx_agent_credentials_hash
    on public.agent_credentials(credential_hash);

-- Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.devices enable row level security;
alter table public.pairing_codes enable row level security;
alter table public.agent_credentials enable row level security;

-- Owner policies: profiles
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
    on public.profiles for select
    using (auth.uid() = user_id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
    on public.profiles for insert
    with check (auth.uid() = user_id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
    on public.profiles for update
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

-- Owner policies: devices
drop policy if exists "devices_select_own" on public.devices;
create policy "devices_select_own"
    on public.devices for select
    using (auth.uid() = user_id);

drop policy if exists "devices_update_own" on public.devices;
create policy "devices_update_own"
    on public.devices for update
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "devices_delete_own" on public.devices;
create policy "devices_delete_own"
    on public.devices for delete
    using (auth.uid() = user_id);

-- Owner policies: pairing_codes
drop policy if exists "pairing_codes_select_own" on public.pairing_codes;
create policy "pairing_codes_select_own"
    on public.pairing_codes for select
    using (auth.uid() = user_id);

drop policy if exists "pairing_codes_insert_own" on public.pairing_codes;
create policy "pairing_codes_insert_own"
    on public.pairing_codes for insert
    with check (auth.uid() = user_id);

-- Owner policies: agent_credentials (scoped through owning device)
drop policy if exists "agent_credentials_select_own" on public.agent_credentials;
create policy "agent_credentials_select_own"
    on public.agent_credentials for select
    using (
        exists (
            select 1
            from public.devices d
            where d.id = agent_credentials.device_id
              and d.user_id = auth.uid()
        )
    );

-- Atomic RPC to consume a pairing code once and register/update the device
create or replace function public.consume_pairing_code_and_register_device(
    p_code_hash text,
    p_installation_id text,
    p_device_name text,
    p_os_name text,
    p_agent_version text
)
returns table (
    device_id uuid,
    owner_user_id uuid,
    code_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
    v_code record;
    v_device_id uuid;
begin
    select id, user_id, expires_at, consumed_at
    into v_code
    from public.pairing_codes
    where code_hash = p_code_hash
    order by created_at desc
    limit 1
    for update;

    if not found then
        return query select null::uuid, null::uuid, 'invalid'::text;
        return;
    end if;

    if v_code.consumed_at is not null then
        return query select null::uuid, null::uuid, 'consumed'::text;
        return;
    end if;

    if v_code.expires_at <= now() then
        return query select null::uuid, null::uuid, 'expired'::text;
        return;
    end if;

    update public.pairing_codes
    set consumed_at = now()
    where id = v_code.id
      and consumed_at is null;

    if not found then
        return query select null::uuid, null::uuid, 'consumed'::text;
        return;
    end if;

    insert into public.devices (
        user_id,
        installation_id,
        device_name,
        os_name,
        agent_version,
        status,
        last_seen_at
    )
    values (
        v_code.user_id,
        p_installation_id,
        p_device_name,
        p_os_name,
        p_agent_version,
        'registered',
        now()
    )
    on conflict (installation_id) do update
        set user_id = excluded.user_id,
            device_name = excluded.device_name,
            os_name = excluded.os_name,
            agent_version = excluded.agent_version,
            status = 'registered',
            revoked_at = null,
            last_seen_at = now()
    returning id into v_device_id;

    return query select v_device_id, v_code.user_id, 'ok'::text;
end;
$$;

revoke all on function public.consume_pairing_code_and_register_device(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.consume_pairing_code_and_register_device(text, text, text, text, text) to service_role;
