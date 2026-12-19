-- DiskLens Combined Supabase Schema (001 + 002 + 003)
-- Safe to run in Supabase SQL Editor.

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

-- 002_scan_jobs.sql
-- Scan-job lifecycle table, constraints, indexes, owner RLS policies, and atomic job-claim RPC.

CREATE TABLE IF NOT EXISTS public.scan_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  scan_mode text NOT NULL CHECK (scan_mode IN ('quick_scan', 'custom_scan', 'full_scan', 'scheduled_scan')),
  target_path text NOT NULL,
  full_scan_approved boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'claimed', 'running', 'completed', 'failed', 'cancelled')),
  progress integer NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  files_scanned bigint NOT NULL DEFAULT 0 CHECK (files_scanned >= 0),
  bytes_scanned bigint NOT NULL DEFAULT 0 CHECK (bytes_scanned >= 0),
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_scan_jobs_user_created ON public.scan_jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scan_jobs_device_status ON public.scan_jobs (device_id, status, created_at ASC);

ALTER TABLE public.scan_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "scan_jobs_owner_all" ON public.scan_jobs;
CREATE POLICY "scan_jobs_owner_all" ON public.scan_jobs
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.claim_next_scan_job(
  p_device_id uuid,
  p_lease_seconds integer DEFAULT 300
)
RETURNS SETOF public.scan_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job_id uuid;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Only trusted backend service_role may claim scan jobs'
      USING ERRCODE = '42501';
  END IF;

  IF p_device_id IS NULL THEN
    RAISE EXCEPTION 'Device ID is required'
      USING ERRCODE = '22023';
  END IF;

  IF p_lease_seconds IS NULL OR p_lease_seconds < 1 OR p_lease_seconds > 3600 THEN
    RAISE EXCEPTION 'Lease duration is out of range'
      USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_job_id
  FROM public.scan_jobs
  WHERE device_id = p_device_id
    AND (
      status = 'queued'
      OR (status = 'claimed' AND lease_until IS NOT NULL AND lease_until < now())
    )
  ORDER BY created_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_job_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.scan_jobs
  SET status = 'claimed',
      lease_until = now() + make_interval(secs => p_lease_seconds),
      started_at = COALESCE(started_at, now())
  WHERE id = v_job_id
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_next_scan_job(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_scan_job(uuid, integer) TO service_role;

-- 003_scan_results_events.sql
-- Developer 4: Progress, results, and scan reporting (metadata-only storage)

CREATE TABLE IF NOT EXISTS public.scan_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.scan_jobs(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) > 0 AND char_length(name) <= 512),
  path text NOT NULL CHECK (char_length(path) > 0 AND char_length(path) <= 4096),
  extension text NOT NULL DEFAULT '' CHECK (char_length(extension) <= 64),
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  last_modified_epoch bigint CHECK (last_modified_epoch IS NULL OR last_modified_epoch >= 0),
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  is_duplicate boolean NOT NULL DEFAULT false,
  duplicate_group text CHECK (duplicate_group IS NULL OR char_length(duplicate_group) <= 128),
  duplicate_count integer NOT NULL DEFAULT 1 CHECK (duplicate_count >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scan_results_duplicate_consistency CHECK (NOT is_duplicate OR duplicate_count >= 2),
  CONSTRAINT scan_results_job_path_unique UNIQUE (job_id, path)
);

CREATE TABLE IF NOT EXISTS public.job_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.scan_jobs(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (char_length(event_type) > 0 AND char_length(event_type) <= 64),
  message text NOT NULL CHECK (char_length(message) <= 2000),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for job result pagination, duplicate grouping, and event history
CREATE INDEX IF NOT EXISTS idx_scan_results_job_created
  ON public.scan_results (job_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_scan_results_job_size_sha256
  ON public.scan_results (job_id, size_bytes, sha256)
  WHERE sha256 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_scan_results_job_duplicates
  ON public.scan_results (job_id, duplicate_group)
  WHERE is_duplicate = true;

CREATE INDEX IF NOT EXISTS idx_job_events_job_created
  ON public.job_events (job_id, created_at DESC);

-- Row Level Security (RLS)
ALTER TABLE public.scan_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_events ENABLE ROW LEVEL SECURITY;

-- Owner read-only policies (writes are performed by the trusted backend API after Agent auth)
DROP POLICY IF EXISTS "scan_results_select_own" ON public.scan_results;
CREATE POLICY "scan_results_select_own"
  ON public.scan_results
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.scan_jobs j
      WHERE j.id = scan_results.job_id
        AND j.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "job_events_select_own" ON public.job_events;
CREATE POLICY "job_events_select_own"
  ON public.job_events
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.scan_jobs j
      WHERE j.id = job_events.job_id
        AND j.user_id = auth.uid()
    )
  );
