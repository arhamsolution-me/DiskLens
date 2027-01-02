import pg from 'pg';
import { from as copyFrom } from 'pg-copy-streams';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import type { ResultsReportInput } from './result.schemas.ts';

const url = process.env.DATABASE_URL;
const pool = url ? new pg.Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 10000 }) : null;
pool?.on('error', () => console.error('Idle upload connection failed'));

export async function closeUploadPool() {
  await pool?.end();
}

async function databaseTransaction<T>(
  operation: (c: pg.PoolClient) => Promise<T>,
  statementTimeoutMs = 100000,
) {
  const c = await pool!.connect();
  let connectionError: Error | undefined;
  let rejectConnection: (error: Error) => void = () => {};
  const disconnected = new Promise<never>((_resolve, reject) => {
    rejectConnection = reject;
  });
  const onConnectionError = (error: Error) => {
    connectionError = error;
    rejectConnection(error);
  };
  // Pool error listeners only cover idle clients. COPY owns a checked-out
  // client, so a socket reset must reject the request instead of crashing Node.
  c.on('error', onConnectionError);
  try {
    return await Promise.race([disconnected, (async () => {
      await c.query('begin');
      await c.query("select set_config('statement_timeout', $1, true)", [String(statementTimeoutMs)]);
      const result = await operation(c);
      await c.query('commit');
      return result;
    })()]);
  } catch (error) {
    if (!connectionError) {
      try {
        await c.query('rollback');
      } catch {
        connectionError = new Error('Rollback failed');
      }
    }
    throw error;
  } finally {
    c.release(connectionError);
    c.removeListener('error', onConnectionError);
  }
}

async function transaction<T>(job: string, operation: (c: pg.PoolClient) => Promise<T>, finishing = false) {
  return databaseTransaction(async c => {
    // Take the final lock directly. Upgrading two shared locks caused deadlocks.
    const lock = finishing ? 'for update' : 'for share';
    const check = await c.query(`select id from public.scan_jobs where id=$1
      and status in ('running','claimed','cancelled') ${lock}`, [job]);
    if (!check.rowCount) throw Error('Invalid upload job');
    return operation(c);
  });
}

export type ScanDeletionOutcome = 'deleted' | 'missing' | 'forbidden' | 'active';

// Large foreign-key cascades can exceed the PostgREST request timeout.
// Lock and authorize the parent in the same direct PostgreSQL transaction.
export async function deleteScanJob(jobId: string, userId: string): Promise<ScanDeletionOutcome | null> {
  if (!pool) return null;
  return databaseTransaction(async c => {
    const { rows } = await c.query(
      'select user_id, status from public.scan_jobs where id=$1 for update',
      [jobId],
    );
    const job = rows[0];
    if (!job) return 'missing';
    if (job.user_id !== userId) return 'forbidden';
    if (job.status === 'running') return 'active';
    await c.query('delete from public.scan_jobs where id=$1 and user_id=$2', [jobId, userId]);
    return 'deleted';
  }, 240000);
}

function* csv(files: ResultsReportInput['files']) {
  for (const f of files) {
    yield [f.name, f.path, f.extension.toLowerCase(), f.size, f.lastModified, f.hash]
      .map(v => v == null ? '' : '"' + String(v).replaceAll('"', '""') + '"').join(',') + '\n';
  }
}

export async function copyBatch(job: string, files: ResultsReportInput['files']) {
  if (!pool) return null;
  return transaction(job, async c => {
    await c.query(`create temporary table incoming(name text,path text,extension text,
      size_bytes bigint,last_modified_epoch bigint,sha256 text) on commit drop`);
    const sink = c.query(copyFrom('copy incoming from stdin with (format csv)'));
    await pipeline(Readable.from(csv(files), { objectMode: false }), sink);
    // Use the server's own counts. Identical retries need no heap or index writes.
    await c.query(`insert into public.scan_results as r
      (job_id,name,path,extension,size_bytes,last_modified_epoch,sha256,is_duplicate,duplicate_group,duplicate_count)
      select $1,name,path,extension,size_bytes,last_modified_epoch,sha256,n>1,
             case when n>1 then sha256 end,n
      from (select incoming.*,case when sha256 is null then 1 else
          count(*) over (partition by size_bytes,sha256)::int end n from incoming) b
      order by path
      on conflict(job_id,path) do update set name=excluded.name,extension=excluded.extension,
      size_bytes=excluded.size_bytes,last_modified_epoch=excluded.last_modified_epoch,sha256=excluded.sha256,
      is_duplicate=excluded.is_duplicate,duplicate_group=excluded.duplicate_group,duplicate_count=excluded.duplicate_count
      where (r.name,r.extension,r.size_bytes,r.last_modified_epoch,r.sha256) is distinct from
        (excluded.name,excluded.extension,excluded.size_bytes,excluded.last_modified_epoch,excluded.sha256)`, [job]);
    return 0;
  });
}

const finalizing = new Map<string, Promise<void>>();

export async function finalizeDuplicates(job: string, expected?: number) {
  if (!pool) return;
  const key = job + ':' + expected;
  const pending = finalizing.get(key);
  if (pending) return pending;
  const work = transaction(job, async c => {
    const started = Date.now();
    if (expected != null) {
      const { rows } = await c.query('select count(*) as n from public.scan_results where job_id=$1', [job]);
      if (Number(rows[0].n) !== expected) throw Error('Incomplete upload: saved ' + rows[0].n + ' of ' + expected);
    }
    // Compute once, keep only cross-batch corrections, and update in physical order.
    await c.query(`create temporary table corrections on commit drop as
      select row_number() over(order by location) as seq,id,n from (
        select id,ctid as location,sha256,duplicate_count,is_duplicate,duplicate_group,
        count(*) over(partition by size_bytes,sha256)::int as n
        from public.scan_results where job_id=$1 and sha256 is not null
      ) g where duplicate_count<>n or is_duplicate<>(n>1) or
        duplicate_group is distinct from (case when n>1 then sha256 end)`, [job]);
    const { rows } = await c.query('select count(*) as n from corrections');
    const changed = Number(rows[0].n);
    if (changed > 1000) await c.query('create index on corrections(seq)');
    await c.query('analyze corrections');
    for (let start = 0; start < changed; start += 1000) {
      const patch = await c.query(`update public.scan_results r set is_duplicate=g.n>1,
        duplicate_count=g.n,duplicate_group=case when g.n>1 then r.sha256 end
        from corrections g where g.seq>$2 and g.seq<=$3 and r.job_id=$1 and r.id=g.id`,
        [job,start,start+1000]);
      if (patch.rowCount !== Math.min(1000,changed-start)) throw Error('Incomplete duplicate correction');
    }
    console.info('Duplicate reconciliation', { changed, elapsedMs: Date.now()-started });
  }, true);
  finalizing.set(key, work);
  try { await work; } finally { finalizing.delete(key); }
}

// Serialize the legacy read/merge/write path for each job within this server.
const tails = new Map<string, Promise<void>>();
export async function orderedFallback<T>(id: string, run: () => Promise<T>) {
  if (pool) return run();
  const result = (tails.get(id) ?? Promise.resolve()).then(run);
  const tail = result.then(() => {}, () => {});
  tails.set(id, tail);
  try { return await result; }
  finally { if (tails.get(id) === tail) tails.delete(id); }
}

export async function readDashboardChunk(jobId: string, userId: string, cursor?: string) {
  if (!pool) return null;
  const { rows } = await pool.query(`
    select r.id, r.path, r.name, r.extension, r.size_bytes::float8 as "sizeBytes",
      r.last_modified_epoch::float8 as "lastModifiedEpoch", r.is_duplicate as "isDuplicate",
      case when r.is_duplicate then r.sha256 end as sha256
    from public.scan_results r
    where r.job_id=$1 and exists (
      select 1 from public.scan_jobs where id=$1 and user_id=$2
    ) ${cursor ? 'and r.path > (select path from public.scan_results where job_id=$1 and id=$3)' : ''}
    order by r.path limit 20001`, cursor ? [jobId, userId, cursor] : [jobId, userId]);
  const more = rows.length > 20000;
  if (more) rows.pop();
  return { results: rows, nextCursor: more ? rows.at(-1).id : null };
}
