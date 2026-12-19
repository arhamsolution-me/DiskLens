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
