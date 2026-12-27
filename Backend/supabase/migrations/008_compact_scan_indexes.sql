-- Keep the unique (job_id,path), primary key and job/created_at indexes.
-- Hash equality lookups can combine with the job index. Duplicate-only
-- filtering needs just the job key, without storing another long digest.
CREATE INDEX IF NOT EXISTS idx_scan_results_sha_lookup
  ON public.scan_results (sha256) WHERE sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scan_results_duplicate_jobs
  ON public.scan_results (job_id) WHERE is_duplicate;
DROP INDEX IF EXISTS public.idx_scan_results_job_hash_size;
DROP INDEX IF EXISTS public.idx_scan_results_job_size_sha256;
DROP INDEX IF EXISTS public.idx_scan_results_job_duplicates;
