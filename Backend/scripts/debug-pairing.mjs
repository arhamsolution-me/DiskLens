// Debug pairing-code hash mismatch. Never prints secrets.
// Run: cd Backend && node --env-file=.env scripts/debug-pairing.mjs
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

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
const sha256 = (raw) => crypto.createHash('sha256').update(raw).digest('hex');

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
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: res.status, json };
}

const email = `dbg-${Date.now()}@example.com`;
const password = 'Dbg-Test-Pass-123!';
await admin.auth.admin.createUser({ email, password, email_confirm: true });
const { data: su } = await anonClient.auth.signInWithPassword({ email, password });
const token = su.session.access_token;
const uid = su.user.id;

const pc = await req('/api/pairing-codes', { method: 'POST', token, body: {} });
const code = pc.json?.code;
console.log('pairing-code status:', pc.status, 'code:', code, 'code length:', code?.length);

const { data: rows, error: selErr } = await admin
  .from('pairing_codes')
  .select('id, code_hash, expires_at, consumed_at, created_at')
  .eq('user_id', uid)
  .order('created_at', { ascending: false })
  .limit(5);
console.log('select error:', selErr?.message ?? 'none');
console.log('stored rows:', JSON.stringify(rows ?? null, null, 2));

if (code) {
  const variants = {
    raw: sha256(code),
    upper: sha256(code.toUpperCase()),
    lower: sha256(code.toLowerCase()),
    trim: sha256(code.trim()),
    upperTrim: sha256(code.toUpperCase().trim()),
  };
  console.log('computed variants:');
  for (const [k, v] of Object.entries(variants)) console.log('  ', k, v);
  const stored = rows?.[0]?.code_hash;
  for (const [k, v] of Object.entries(variants)) {
    if (stored && v === stored) console.log('MATCH FOUND:', k);
  }
  if (stored) console.log('stored[0] === variants.raw ?', stored === variants.raw);
}

const reg = await req('/api/agents/register', {
  method: 'POST',
  body: { deviceName: 'DBG PC', osName: 'windows', installationId: 'dbg-install-' + Date.now(), agentVersion: '0.1.0', pairingCode: code },
});
console.log('register:', reg.status, JSON.stringify(reg.json));

// cleanup
if (uid) {
  await admin.from('pairing_codes').delete().eq('user_id', uid);
  await admin.auth.admin.deleteUser(uid);
}
