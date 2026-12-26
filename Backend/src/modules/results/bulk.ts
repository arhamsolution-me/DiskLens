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

async function transaction<T>(job: string, operation: (c: pg.PoolClient) => Promise<T>) {
  const c = await pool!.connect();
  try {
    await c.query('begin');
    await c.query("set local statement_timeout = '100s'");
    const check = await c.query(`select id from public.scan_jobs where id=$1
      and status in ('running','claimed','cancelled') for share`, [job]);
    if (!check.rowCount) throw Error('Invalid upload job');
    const result = await operation(c);
    await c.query('commit');
    return result;
  } catch (error) {
    await c.query('rollback').catch(() => {});
    throw error;
  } finally {
    c.release();
  }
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
    const result = await c.query(`insert into public.scan_results
      (job_id,name,path,extension,size_bytes,last_modified_epoch,sha256)
      select $1, name,path,extension,size_bytes,last_modified_epoch,sha256 from incoming order by path
      on conflict(job_id,path) do update set name=excluded.name,extension=excluded.extension,
      size_bytes=excluded.size_bytes,last_modified_epoch=excluded.last_modified_epoch,sha256=excluded.sha256`, [job]);
    if (result.rowCount !== files.length) throw Error('Partial batch');
    return 0;
  });
}

export async function finalizeDuplicates(job: string, expected?: number) {
  if (!pool) return;
  await transaction(job, async c => {
    await c.query('select id from public.scan_jobs where id=$1 for update', [job]);
    if (expected != null) {
      const { rows } = await c.query('select count(*) as n from public.scan_results where job_id=$1', [job]);
      if (Number(rows[0].n) !== expected) throw Error('Incomplete upload: saved ' + rows[0].n + ' of ' + expected);
    }
    await c.query(`with grouped as (
      select id,sha256,count(*) over(partition by size_bytes,sha256)::int as n
      from public.scan_results where job_id=$1 and sha256 is not null
    ) update public.scan_results r set is_duplicate=g.n>1, duplicate_count=g.n,
      duplicate_group=case when g.n>1 then g.sha256 end
      from grouped g where r.id=g.id and (r.duplicate_count<>g.n or r.is_duplicate<>(g.n>1)
        or (g.n>1 and r.duplicate_group is distinct from g.sha256))`, [job]);
  });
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
