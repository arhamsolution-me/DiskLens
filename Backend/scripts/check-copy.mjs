// Temporary, loopback-only PostgreSQL cluster. Uses the real auth/job API with a disposable user.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import pg from 'pg';
const folder = fs.mkdtempSync(path.join(os.tmpdir(),'dl-copy-'));
const data = path.join(folder,'data');
const bin = path.resolve('../agent/build/pg-check/node_modules/@embedded-postgres/windows-x64/native/bin');
const key = randomUUID();
const port = process.env.DISKLENS_MIGRATION_ONLY === '1' ? 55672 : 55671;
const run = (cmd,args, input) => execFileSync(path.join(bin,cmd+'.exe'),args,{windowsHide:true,input,stdio:cmd==='pg_ctl'?'ignore':'pipe',timeout:60000});
let started = false, server, db, closeUploadPool;
try {
  const pw = path.join(folder,'init.secret');
  fs.writeFileSync(pw,key);
  run('initdb',['-D',data,'--encoding=UTF8','--locale=C','--auth=scram-sha-256','-U','dl','--pwfile='+pw]);
  fs.unlinkSync(pw);
  run('pg_ctl',['-D',data,'-o','-p '+port+' -h 127.0.0.1','-l',path.join(folder,'pg.log'),'-w','start']);
  started = true;
  console.log("Local PostgreSQL ready");
  process.env.DATABASE_URL = 'postgresql://dl:'+key+'@127.0.0.1:'+port+'/postgres';
  process.env.DISKLENS_LOCAL_COPY = process.env.DISKLENS_FULL_SCAN = '1';
  db = new pg.Client({connectionString: process.env.DATABASE_URL});
  await db.connect();
  const sql = fs.readFileSync('supabase/migrations/003_scan_results_events.sql','utf8');
  await db.query('create table scan_jobs(id uuid primary key,status text);'+sql.slice(0,sql.indexOf('CREATE TABLE IF NOT EXISTS public.job_events'))+
    sql.slice(sql.indexOf('CREATE INDEX IF NOT EXISTS idx_scan_results_job_created'),sql.indexOf('CREATE INDEX IF NOT EXISTS idx_job_events')));
  // Exercise the REST fallback migration on an isolated cluster before the full scan.
  await db.query('create role anon; create role authenticated; create role service_role;');
  await db.query(fs.readFileSync('supabase/migrations/007_save_scan_batch.sql','utf8'));
  const id = randomUUID();
  await db.query("insert into scan_jobs(id,status) values ($1,'running')",[id]);
  for (const [file, expected] of [['a',0], ['b',1], ['b',1]]) {
    const input = [{name:file,path:file,size:4,extension:'',hash:'a'.repeat(64)}];
    const result = await db.query('select save_scan_batch($1,$2) as groups',[id,JSON.stringify(input)]);
    assert.equal(result.rows[0].groups, expected);
  }
  const saved = await db.query('select count(*) from scan_results where job_id=$1 and duplicate_count=2',[id]);
  assert.equal(Number(saved.rows[0].count),2);
  await db.query('delete from scan_jobs where id=$1',[id]);
  console.log('Migration 007 and repeated batch passed on local PostgreSQL');
  const bulk = await import('../src/modules/results/bulk.ts');
  closeUploadPool = bulk.closeUploadPool;
  await db.query("insert into scan_jobs(id,status) values ($1,'running')",[id]);
  const files = Array.from({ length: 2002 }, (_,i) => ({
    name: String(i), path: '/'+i, extension: '', size: i%1001,
    hash: 'a'.repeat(64), lastModified: null,
  }));
  await Promise.all([bulk.copyBatch(id,files.slice(0,1001)),bulk.copyBatch(id,files.slice(1001))]);
  await assert.rejects(bulk.finalizeDuplicates(id,2003),/Incomplete upload/);
  await Promise.all([bulk.finalizeDuplicates(id,2002),bulk.finalizeDuplicates(id,2002)]);
  await bulk.copyBatch(id,files.slice(0,1001));
  await bulk.finalizeDuplicates(id,2002);
  const check = await db.query('select count(*) from scan_results where job_id=$1 and is_duplicate and duplicate_count=2',[id]);
  assert.equal(Number(check.rows[0].count),2002);
  await db.query('delete from scan_jobs where id=$1',[id]);
  console.log('Concurrent completion, count guard, multi-page patch and replay passed');
  globalThis.copyDb = db;
  if (process.env.DISKLENS_MIGRATION_ONLY !== '1') {
    const { app } = await import('../src/app.ts');
    server = app.listen(3299,'127.0.0.1');
    await once(server,'listening');
    await import('./scan-live.mjs');
    console.log((await db.query('select count(*) filter(where is_duplicate) as duplicates, count(distinct duplicate_group) as groups from scan_results')).rows);
  }
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await closeUploadPool?.();
  await db?.end();
  if (started) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
  fs.rmSync(folder,{recursive:true,force:true,maxRetries:5});
}
