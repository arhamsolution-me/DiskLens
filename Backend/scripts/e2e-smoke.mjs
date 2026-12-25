// End-to-end smoke test: simulates the C++ agent protocol against the real
// backend + Supabase. Prints only booleans/statuses/counts — never secrets.
// Run:  cd Backend && node --env-file=.env scripts/e2e-smoke.mjs
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const sha256 = (raw) => crypto.createHash('sha256').update(raw).digest('hex');

const BASE = 'http://localhost:3000';
const url = process.env.SUPABASE_URL;
const anon = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anon || !service) {
  console.error('Missing SUPABASE env vars');
  process.exit(1);
}

const admin = createClient(url, service, { auth: { autoRefreshToken: false, persistSession: false } });
const anonClient = createClient(url, anon, { auth: { autoRefreshToken: false, persistSession: false } });

const out = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function req(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

// ---------- 1. Schema presence ----------
out.tables = {};
for (const t of ['profiles', 'devices', 'pairing_codes', 'agent_credentials', 'scan_jobs', 'scan_results', 'job_events', 'trash_requests']) {
  const { error } = await admin.from(t).select('id', { head: true, count: 'exact' }).limit(1);
  out.tables[t] = error ? (error.message.includes('does not exist') ? 'MISSING' : 'ERR: ' + error.message.slice(0, 60)) : 'ok';
}

// ---------- 2. Test user ----------
const email = `e2e-${Date.now()}@example.com`;
const password = 'E2e-Test-Pass-123!';
const userId = `${Date.now()}`;
const { error: cuErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'E2E Test' } });
out.createUser = cuErr ? 'ERR: ' + cuErr.message : 'ok';

const { data: su, error: suErr } = await anonClient.auth.signInWithPassword({ email, password });
out.signIn = suErr ? 'ERR: ' + suErr.message : 'ok';
const token = su?.session?.access_token;
const uid = su?.user?.id;

// ---------- 3. Pairing + agent registration ----------
const pc = await req('/api/pairing-codes', { method: 'POST', token, body: {} });
out.pairingCode = { status: pc.status, hasCode: !!pc.json?.code };
let code = pc.json?.code;

// Migration 006 makes the DB compute pairing expiry (now() + 5 min). Until it
// is applied, the app server's clock can differ from Supabase's (observed 5h
// skew here). Fix up the row (or seed it directly when the endpoint can't
// insert without the 006 default) so the rest of the chain runs for real.
let expiresCorrected = false;
let directInsertUsed = false;
{
  const probe = await fetch(`${url}/rest/v1/pairing_codes?select=id&limit=1`, {
    headers: { apikey: anon, Authorization: `Bearer ${anon}` },
  });
  const serverDate = probe.headers.get('date');
  if (serverDate) {
    const fixed = new Date(new Date(serverDate).getTime() + 5 * 60 * 1000).toISOString();
    if (code) {
      const { error: fixErr } = await admin
        .from('pairing_codes')
        .update({ expires_at: fixed })
        .eq('code_hash', sha256(code));
      expiresCorrected = !fixErr;
    } else {
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const bytes = crypto.randomBytes(6);
      let gen = '';
      for (let i = 0; i < 6; i++) gen += alphabet[bytes[i] % alphabet.length];
      code = gen;
      const { error: insErr } = await admin.from('pairing_codes').insert({
        user_id: uid,
        code_hash: sha256(code),
        expires_at: fixed,
      });
      directInsertUsed = !insErr;
    }
  }
}
out.pairingCode.expiresCorrectedToDbClock = expiresCorrected;
out.pairingCode.directInsertUsed = directInsertUsed;

const installationId = 'e2e-install-' + Date.now();
const reg = await req('/api/agents/register', {
  method: 'POST',
  body: { deviceName: 'E2E Test PC', osName: 'windows', installationId, agentVersion: '0.1.0', pairingCode: code },
});
out.register = { status: reg.status, hasAgentId: !!reg.json?.agentId, hasEnrollment: !!reg.json?.enrollmentToken };
const agentId = reg.json?.agentId;

const authn = await req('/api/agents/authenticate', { method: 'POST', body: { agentId, enrollmentToken: reg.json?.enrollmentToken } });
out.authenticate = { status: authn.status, hasAccess: !!authn.json?.accessToken, hasRefresh: !!authn.json?.refreshToken };
const agentToken = authn.json?.accessToken;
const refreshToken = authn.json?.refreshToken;

const refresh = await req('/api/agents/refresh', { method: 'POST', body: { refreshToken } });
out.refresh = { status: refresh.status, hasNewAccess: !!refresh.json?.accessToken };

const hb = await req('/api/agents/heartbeat', { method: 'POST', token: agentToken, body: { agentId, status: 'online' } });
out.heartbeat = { status: hb.status, ok: hb.json?.ok };

const ag = await req('/api/agents', { token });
out.listAgents = { status: ag.status, count: ag.json?.devices?.length };

// ---------- 4. Job lifecycle ----------
const cj = await req('/api/jobs', {
  method: 'POST',
  token,
  body: { deviceId: agentId, scanMode: 'quick_scan', targetPath: 'C:\\Users\\Test', fullScanApproved: false, options: { includeHidden: false, hashDuplicates: true, ignorePackages: false } },
});
out.createJob = { status: cj.status, jobId: cj.json?.job?.id };
const jobId = cj.json?.job?.id;

const nj = await req('/api/agents/jobs/next', { token: agentToken });
out.nextJob = { status: nj.status, jobId: nj.json?.jobId, command: nj.json?.command, hasPath: !!nj.json?.path };

const ps = await req(`/api/jobs/${jobId}/progress`, { method: 'POST', token: agentToken, body: { jobId, status: 'started', progress: 0 } });
out.progressStarted = ps.status;

const h64 = (ch) => ch.repeat(64);
const files = [
  { name: 'a.txt', path: 'C:\\Users\\Test\\a.txt', extension: 'txt', size: 100, lastModified: 1700000000000, hash: h64('a') },
  { name: 'a-copy.txt', path: 'C:\\Users\\Test\\a-copy.txt', extension: 'txt', size: 100, lastModified: 1700000000001, hash: h64('a') },
  { name: 'b.txt', path: 'C:\\Users\\Test\\b.txt', extension: 'txt', size: 200, lastModified: 1700000000002, hash: h64('b') },
  { name: 'b-copy.txt', path: 'C:\\Users\\Test\\b-copy.txt', extension: 'txt', size: 200, lastModified: 1700000000003, hash: h64('b') },
  { name: 'c.txt', path: 'C:\\Users\\Test\\c.txt', extension: 'txt', size: 300, lastModified: 1700000000004, hash: h64('c') },
  { name: 'd.txt', path: 'C:\\Users\\Test\\d.txt', extension: 'txt', size: 400, lastModified: 1700000000005, hash: h64('d') },
];
const ru = await req(`/api/jobs/${jobId}/results`, { method: 'POST', token: agentToken, body: { jobId, files } });
out.uploadResults = { status: ru.status, accepted: ru.json?.accepted, dupGroupsFound: ru.json?.duplicateGroupsFound };

const pDone = await req(`/api/jobs/${jobId}/progress`, { method: 'POST', token: agentToken, body: { jobId, status: 'completed', progress: 100, filesScanned: 6, bytesScanned: 1200 } });
out.progressCompleted = pDone.status;

const gr = await req(`/api/jobs/${jobId}/results?limit=100`, { token });
out.getResults = {
  status: gr.status,
  total: gr.json?.total,
  groups: gr.json?.duplicateGroups?.length,
  reclaimableBytes: gr.json?.summary?.reclaimableBytes,
};

// ---------- 5. Trash flow ----------
const tr = await req('/api/duplicates/trash', { method: 'POST', token, body: { jobId, paths: ['C:\\Users\\Test\\a-copy.txt'] } });
out.createTrash = { status: tr.status, requestId: tr.json?.request?.id };

const tn = await req('/api/agents/trash/next', { token: agentToken });
out.trashNext = { status: tn.status, requestId: tn.json?.requestId, items: tn.json?.items?.length };

const tDone = await req(`/api/agents/trash/${tn.json?.requestId}/result`, {
  method: 'POST',
  token: agentToken,
  body: { status: 'completed', movedPaths: ['C:\\Users\\Test\\a-copy.txt'], failedItems: [] },
});
out.trashResult = tDone.status;

const tl = await req(`/api/duplicates/trash?jobId=${jobId}`, { token });
out.trashList = { status: tl.status, count: tl.json?.requests?.length, firstStatus: tl.json?.requests?.[0]?.status };

// ---------- 6. Agent binary download ----------
const dl = await fetch(BASE + '/api/agents/download', { headers: { Authorization: `Bearer ${token}` } });
const dlBuf = await dl.arrayBuffer();
out.download = { status: dl.status, bytes: dlBuf.byteLength, type: dl.headers.get('content-type') };

// ---------- 7. Cleanup ----------
out.cleanup = {};
if (jobId) {
  const { error: e1 } = await admin.from('trash_requests').delete().eq('job_id', jobId);
  const { error: e2 } = await admin.from('scan_results').delete().eq('job_id', jobId);
  const { error: e3 } = await admin.from('scan_jobs').delete().eq('id', jobId);
  out.cleanup.jobRows = [e1, e2, e3].map((e) => (e ? e.message.slice(0, 40) : 'ok'));
}
if (agentId) {
  const { error: e4 } = await admin.from('agent_credentials').delete().eq('device_id', agentId);
  const { error: e5 } = await admin.from('devices').delete().eq('id', agentId);
  out.cleanup.agentRows = [e4, e5].map((e) => (e ? e.message.slice(0, 40) : 'ok'));
}
if (uid) {
  const { error: e7 } = await admin.from('pairing_codes').delete().eq('user_id', uid);
  out.cleanup.pairingRows = e7 ? e7.message.slice(0, 40) : 'ok';
  const { error: e6 } = await admin.auth.admin.deleteUser(uid);
  out.cleanup.user = e6 ? 'ERR: ' + e6.message : 'ok';
} else {
  out.cleanup.user = 'no uid (skip)';
}
void userId;

console.log(JSON.stringify(out, null, 2));
