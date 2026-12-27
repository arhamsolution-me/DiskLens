-- DiskLens Combined Supabase Schema (001 through 006)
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

CREATE INDEX IF NOT EXISTS idx_scan_results_sha_lookup
  ON public.scan_results (sha256) WHERE sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scan_results_duplicate_jobs
  ON public.scan_results (job_id) WHERE is_duplicate;
DROP INDEX IF EXISTS public.idx_scan_results_job_hash_size;
DROP INDEX IF EXISTS public.idx_scan_results_job_size_sha256;
DROP INDEX IF EXISTS public.idx_scan_results_job_duplicates;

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

-- 004_trash_requests.sql
-- 004_trash_requests.sql
-- Safe duplicate Recycle Bin requests with mandatory local agent approval

CREATE TABLE IF NOT EXISTS public.trash_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.scan_jobs(id) ON DELETE CASCADE,
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) >= 1),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'awaiting_approval', 'completed', 'partial', 'rejected', 'failed')),
  moved_paths jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(moved_paths) = 'array'),
  failed_items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(failed_items) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_trash_requests_user_created
  ON public.trash_requests (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trash_requests_device_status
  ON public.trash_requests (device_id, status, created_at ASC);

ALTER TABLE public.trash_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "trash_requests_select_own" ON public.trash_requests;
CREATE POLICY "trash_requests_select_own"
  ON public.trash_requests
  FOR SELECT
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.claim_next_trash_request(
  p_device_id uuid
)
RETURNS SETOF public.trash_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Only trusted backend service_role may claim trash requests'
      USING ERRCODE = '42501';
  END IF;

  IF p_device_id IS NULL THEN
    RAISE EXCEPTION 'Device ID is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_id
  FROM public.trash_requests
  WHERE device_id = p_device_id
    AND status = 'pending'
  ORDER BY created_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.trash_requests
  SET status = 'awaiting_approval',
      claimed_at = now()
  WHERE id = v_id
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_next_trash_request(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_trash_request(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';

-- 005_profiles_trigger.sql
-- 005 (OPTIONAL): create a profile row automatically when a new auth user
-- signs up. The frontend now upserts the profile row right after signup, so
-- this trigger is no longer required. Apply it if you prefer the DB-side
-- guarantee as well.
-- Note: migrations are applied manually in the Supabase SQL editor.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 006_pairing_expiry_db_clock.sql
-- 006 (OPTIONAL): pairing-code expiry hardening.
-- The backend now anchors pairing expiry to the Supabase server clock at
-- runtime (HTTP Date header), so this migration is no longer required for
-- the app to work. Apply it if you also want the DB default and the
-- created_at fallback in the RPC as defense in depth.
-- Note: migrations are applied manually in the Supabase SQL editor.

alter table public.pairing_codes
  alter column expires_at set default (now() + interval '5 minutes');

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
    select id, user_id, expires_at, created_at, consumed_at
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

    if v_code.expires_at <= now()
       or v_code.created_at + interval '5 minutes' <= now() then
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

-- 007_save_scan_batch.sql
-- Only the backend calls this function after checking agent ownership.
create or replace function public.save_scan_batch(p_job uuid, p_files jsonb)
returns integer language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  group_count integer;
begin
  -- Serialize concurrent retries for the same job.
  perform 1 from public.scan_jobs where id = p_job and status in ('claimed','running','cancelled') for update;
  if not found then raise exception 'Job cannot accept results'; end if;

  insert into public.scan_results as r
    (job_id, path, name, extension, size_bytes, last_modified_epoch, sha256)
  select p_job, path, name, lower(extension), size, "lastModified", hash
  from jsonb_to_recordset(p_files) as f(path text, name text, extension text, size bigint, "lastModified" bigint, hash text)
  on conflict (job_id, path) do update set
    name = excluded.name, extension = excluded.extension, size_bytes = excluded.size_bytes,
    last_modified_epoch = excluded.last_modified_epoch, sha256 = excluded.sha256,
    is_duplicate = false, duplicate_group = null, duplicate_count = 1;

  with keys as (
    select distinct size, hash from jsonb_to_recordset(p_files) as f(size bigint, hash text)
    where hash is not null
  ), groups_found as (
    select r.size_bytes, r.sha256, count(*)::integer as n
    from public.scan_results r join keys k on r.size_bytes = k.size and r.sha256 = k.hash
    where r.job_id = p_job and r.sha256 is not null
    group by r.size_bytes, r.sha256 having count(*) > 1
  ), patched as (
    update public.scan_results r set is_duplicate = true, duplicate_group = g.sha256, duplicate_count = g.n
    from groups_found g where r.job_id = p_job and r.size_bytes = g.size_bytes and r.sha256 = g.sha256
      and (not r.is_duplicate or r.duplicate_count <> g.n)
  )
  select count(*) into group_count from groups_found;
  return group_count;
end;
$$;
revoke all on function public.save_scan_batch(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.save_scan_batch(uuid,jsonb) to service_role;
