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
