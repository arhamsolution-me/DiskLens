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
