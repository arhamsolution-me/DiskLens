import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';

// Run from Backend with node --env-file=.env scripts/scan-live.mjs.
// Requires both dev servers and a fresh agent build. Uses a disposable account.
const env = process.env;
const localCopy = env.DISKLENS_LOCAL_COPY === '1';
const cloudCopy = env.DISKLENS_CLOUD_COPY === '1';
if (cloudCopy && (localCopy || !env.DATABASE_URL)) throw Error('Expected cloud PostgreSQL connection');
const apiBase = localCopy || cloudCopy ? 'http://127.0.0.1:3299' : 'http://localhost:5173';
const full = env.DISKLENS_FULL_SCAN === '1';
const bulk = env.DISKLENS_TEST_BULK === '1';
const client = key => createClient(env.SUPABASE_URL, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const admin = client(env.SUPABASE_SERVICE_ROLE_KEY).auth.admin;
const auth = client(env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY).auth;
const bin = env.DISKLENS_TEST_INSTALLED === '1'
  ? path.join(os.homedir(), 'Downloads', 'disklens-agent')
  : path.resolve(import.meta.dirname, '../../agent/build');
const scannerPath = path.join(bin, 'disklens-scanner.exe');
const scannerSha256 = createHash('sha256').update(fs.readFileSync(scannerPath)).digest('hex');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'DiskLens-test-'));
const targetPath = full ? 'C:\\' : path.join(home, 'sample');
const copy = path.join(home, 'sample', 'copy.txt');
let uid, child, token, testJob;
async function api(route, body) {
  const response = await fetch(apiBase + '/api' + route, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Error(route + ' HTTP ' + response.status + ' ' + (data?.error?.code || data?.message || ''));
  return data;
}
async function waitFor(check) {
  for (let i = 0; i < (full ? 3600 : bulk ? 140 : 30); i++) {
    if (child.exitCode !== null) throw Error('Agent exited ' + child.exitCode);
    const result = await check();
    if (result) return result;
    await delay(full ? 5000 : 1500);
  }
  throw Error('Timed out waiting for agent');
}
try {
  if (!full) fs.mkdirSync(targetPath);
  fs.mkdirSync(path.join(home, 'config'));
  fs.writeFileSync(path.join(home, 'config/agent.json'), JSON.stringify({
    backendUrl: localCopy || cloudCopy ? apiBase : 'http://localhost:3000', scannerPath, scannerSha256,
    allowedScanRoots: [targetPath], heartbeatIntervalSeconds: 5,
  }));
  if (!full) {
    fs.writeFileSync(copy, 'sample'.repeat(1024));
    fs.copyFileSync(copy, path.join(targetPath, 'original.txt'));
    fs.writeFileSync(path.join(targetPath, 'other.txt'), 'different');
    if (bulk) {
      for (let i = 0; i < 5002; ++i) {
        fs.writeFileSync(path.join(targetPath, i === 0 ? 'token' : 'content=' + i), 'sample-' + i);
      }
    }
  }
  const credentials = { email: 'disklens-' + randomUUID() + '@example.com', password: randomUUID() + 'Az9!' };
  const created = await admin.createUser({ ...credentials, email_confirm: true });
  if (created.error) throw created.error;
  uid = created.data.user.id;
  const login = await auth.signInWithPassword(credentials);
  if (login.error) throw login.error;
  token = login.data.session.access_token;
  console.log('Signed in');
  const { code } = await api('/pairing-codes', {});
  assert.ok(code);
  const agentEnv = { DISKLENS_HOME: home };
  for (const key of ['PATH','SystemRoot','TEMP','TMP','LOCALAPPDATA','USERPROFILE','COMSPEC'])
    agentEnv[key] = env[key];
  if (env.DISKLENS_TEST_INSTALLED !== '1') agentEnv.PATH = [env.MINGW_BIN || 'C:/msys64/ucrt64/bin', env.PATH].join(path.delimiter);
  child = spawn(path.join(bin, 'disklens-agent.exe'), [], {
    env: agentEnv, cwd: home, windowsHide: true, stdio: ['pipe','pipe','pipe'],
  });
  child.stdout.on('data', data => {
    if (bulk || full) for (const line of data.toString().split('\n')) {
      if (/\[(SCAN|RESULTS)\]/.test(line)) console.log(Date.now(), line.trim());
    }
    if (data.toString().includes('Wrong or expired')) child.kill();
  });
  child.stderr.on('data', data => {
    const errors = data.toString().match(/HTTP \d+|Scanner result page unavailable|incomplete result acknowledgement/g);
    if (full || bulk) for (const line of data.toString().split('\n')) if (line.includes('[RESULTS]')) console.log(line.trim());
    if ((full || bulk) && errors) console.log(errors);
  });
  child.stdin.write(code + '\n');
  const device = await waitFor(async () => (await api('/agents')).devices[0]);
  console.log('Paired');
  const started = Date.now();
  const { job } = await api('/jobs', { deviceId: device.id, targetPath, fullScanApproved: full, scanMode: full ? 'full_scan' : 'custom_scan',
    options: { hashDuplicates: true, includeHidden: false, ignorePackages: full } });
  if (localCopy) await globalThis.copyDb.query("insert into scan_jobs(id,status) values ($1,'running')",[job.id]);
  testJob = job.id;
  console.log('Queued', job.id, Date.now());
  await waitFor(async () => {
    const row = (await api('/jobs')).jobs.find(j => j.id === job.id);
    if (localCopy && row.upload) {
      const { rows } = await globalThis.copyDb.query('select count(*) as saved from scan_results where job_id=$1',[job.id]);
      console.log('Database rows',rows[0].saved);
    }
    if (full || row.upload) console.log(row.status,row.progress,row.files_scanned,JSON.stringify(row.upload));
    if (bulk && row.status === 'failed') console.log('Failed at', row.progress);
    if (row.status === 'failed') throw Error('Scan failed');
    return row.status === 'completed';
  });
  if (full) {
    const db = client(env.SUPABASE_SERVICE_ROLE_KEY);
    const result = localCopy
      ? { count: Number((await globalThis.copyDb.query('select count(*) from scan_results where job_id=$1',[job.id])).rows[0].count) }
      : await db.from('scan_results').select('id',{count:'exact',head:true}).eq('job_id',job.id);
    const row = (await api('/jobs')).jobs.find(j => j.id === job.id);
    assert.equal(result.count,row.files_scanned);
    if (cloudCopy) {
      assert.equal(row.progress,100);
      const { default: pg } = await import('pg');
      const connection = new pg.Client({connectionString: env.DATABASE_URL});
      await connection.connect();
      try {
        const {rows} = await connection.query(`with verify as (
          select sha256,is_duplicate,duplicate_group,duplicate_count,
          case when sha256 is null then 1 else count(*) over(partition by size_bytes,sha256) end n
          from scan_results where job_id=$1
        ) select count(*) total,count(*) filter(where n>1) duplicates,
          count(distinct duplicate_group) groups,
          count(*) filter(where is_duplicate<>(n>1) or duplicate_count<>n or
            duplicate_group is distinct from (case when n>1 then sha256 end)) mismatches
          from verify`,[job.id]);
        console.log('Independent verification',rows[0]);
        assert.equal(Number(rows[0].total),result.count);
        assert.equal(Number(rows[0].mismatches),0);
      } finally { await connection.end(); }
    }
    console.log('Verified uploaded total', result.count, 'elapsed ms',Date.now()-started);
  } else {
    const results = await api('/jobs/' + job.id + '/results');
    console.log('Results', results.total, results.duplicateGroups.length, results.summary.reclaimableBytes);
    console.log('Queue to results (ms)', Date.now() - started);
    assert.equal(results.total, bulk ? 5005 : 3);
    assert.equal(results.duplicateGroups.length, 1);
    assert.equal(results.summary.reclaimableBytes, 6144);
    if (bulk) {
      const duplicates = await api('/jobs/' + job.id + '/results?duplicatesOnly=true');
      assert.equal(duplicates.total, 2);
    } else {
      await api('/duplicates/trash', { jobId: job.id, paths: [copy] });
      await waitFor(async () => {
        const row = (await api('/duplicates/trash?jobId=' + job.id)).requests[0];
        if (row.status === 'failed') throw Error('Trash failed');
        return row.status === 'completed';
      });
      assert.ok(!fs.existsSync(copy));
      assert.equal(fs.readFileSync(path.join(targetPath, 'original.txt'), 'utf8'), 'sample'.repeat(1024));
      assert.equal(fs.readFileSync(path.join(targetPath, 'other.txt'), 'utf8'), 'different');
      console.log('Recycle Bin verified, original and unique files intact');
    }
  }
} finally {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  if (cloudCopy && full && uid && testJob) {
    // Avoid the auth API cascading a full scan deletion under its short timeout.
    const { default: pg } = await import('pg');
    const cleanup = new pg.Client({connectionString: env.DATABASE_URL});
    await cleanup.connect();
    try {
      await cleanup.query("set statement_timeout='240s'");
      const deleted = await cleanup.query(`delete from scan_results where job_id=$1
        and exists(select 1 from scan_jobs where id=$1 and user_id=$2)`,[testJob,uid]);
      console.log('Temporary results removed',deleted.rowCount);
    } finally { await cleanup.end(); }
  }
  if (uid) {
    const result = await admin.deleteUser(uid);
    if (result.error) throw result.error;
    console.log('Temporary user removed');
  }
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
}
