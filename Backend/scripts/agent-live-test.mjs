// Live test: runs the REAL agent binary against the real backend + Supabase.
// Seeds a pairing row directly (endpoint needs migration 006) and spawns
// build/pkg/disklens-agent.exe with a fresh DISKLENS_HOME temp dir, then
// verifies the device appears in Supabase. Never prints secrets.
// Run: cd Backend && node --env-file=.env scripts/agent-live-test.mjs
import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

const email = `agent-${Date.now()}@example.com`;
const { data: created, error: cuErr } = await admin.auth.admin.createUser({
  email,
  password: 'Agent-Test-Pass-123!',
  email_confirm: true,
});
if (cuErr) {
  console.error('createUser failed:', cuErr.message);
  process.exit(1);
}
const uid = created.user.id;

// Real pairing endpoint (backend anchors expiry to the Supabase server clock)
const { data: su, error: suErr } = await anonClient.auth.signInWithPassword({
  email,
  password: 'Agent-Test-Pass-123!',
});
if (suErr) {
  console.error('signIn failed:', suErr.message);
  process.exit(1);
}
const token = su.session.access_token;
const pcRes = await fetch('http://localhost:3000/api/pairing-codes', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: '{}',
});
const pcJson = await pcRes.json().catch(() => null);
out.pairingCode = { status: pcRes.status, hasCode: !!pcJson?.code };
const code = pcJson?.code;
if (!code) {
  console.error('pairing code endpoint failed:', JSON.stringify(pcJson));
  process.exit(1);
}

const exe = path.resolve(import.meta.dirname, '../../agent/build/pkg/disklens-agent.exe');
if (!fs.existsSync(exe)) {
  console.error('agent exe not found:', exe);
  process.exit(1);
}
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-agent-home-'));
out.tempHome = home;

function runAgent(args, ms, matchText) {
  return new Promise((resolve) => {
    const child = spawn(exe, args, {
      env: { ...process.env, DISKLENS_HOME: home },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let matched = false;
    child.stdout.on('data', (d) => {
      stdout += d.toString();
      if (matchText && stdout.includes(matchText)) matched = true;
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    const timer = setTimeout(() => {
      child.kill();
      resolve({ matched, exited: false, stdout, stderr });
    }, ms);
    child.on('exit', (codex) => {
      clearTimeout(timer);
      resolve({ matched, exited: true, exitCode: codex, stdout, stderr });
    });
  });
}

// 1. Fresh home, no args: must NOT exit instantly; should prompt for pairing code
const fresh = await runAgent([], 12000, 'Enter pairing code');
out.freshNoArgs = {
  prompted: fresh.matched,
  stayedRunning: !fresh.exited,
  exitCode: fresh.exitCode,
  stdoutTail: fresh.stdout.trim().split('\n').slice(-3),
  stderrTail: fresh.stderr.trim().split('\n').slice(-2),
};

// 2. Stale registration data: agent must fall back to unregistered, not crash
fs.mkdirSync(path.join(home, 'data'), { recursive: true });
fs.writeFileSync(path.join(home, 'data', 'registration.json'), JSON.stringify({ agentId: 'mock-agent-1' }));
const stale = await runAgent([], 12000, 'Enter pairing code');
out.staleRegistration = {
  prompted: stale.matched,
  stayedRunning: !stale.exited,
  exitCode: stale.exitCode,
  stderrTail: stale.stderr.trim().split('\n').slice(-2),
};
// remove stale file so the registration test below starts clean
fs.rmSync(path.join(home, 'data', 'registration.json'), { force: true });

// 3. Real registration against the live backend
const reg = await runAgent(['--register', code], 45000, null);
out.liveRegister = {
  stayedRunning: !reg.exited,
  exitCode: reg.exitCode,
  stdoutTail: reg.stdout.trim().split('\n').slice(-4),
  stderrTail: reg.stderr.trim().split('\n').slice(-2),
};

const { data: devices, error: devErr } = await admin
  .from('devices')
  .select('id, installation_id, device_name, os_name, status')
  .eq('user_id', uid);
out.deviceRow = devErr ? 'ERR: ' + devErr.message : (devices ?? []).map((d) => ({
  id: d.id,
  installationId: d.installation_id,
  name: d.device_name,
  os: d.os_name,
  status: d.status,
}));

// cleanup
const { error: e1 } = await admin.from('devices').delete().eq('user_id', uid);
const { error: e2 } = await admin.from('pairing_codes').delete().eq('user_id', uid);
const { error: e3 } = await admin.auth.admin.deleteUser(uid);
out.cleanup = {
  devices: e1 ? e1.message.slice(0, 40) : 'ok',
  pairing: e2 ? e2.message.slice(0, 40) : 'ok',
  user: e3 ? 'ERR: ' + e3.message : 'ok',
  tempHomeRemoved: (() => { try { fs.rmSync(home, { recursive: true, force: true }); return true; } catch { return false; } })(),
};

console.log(JSON.stringify(out, null, 2));
