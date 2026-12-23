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
