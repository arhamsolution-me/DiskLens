// Run from Backend with node --env-file=.env scripts/apply-upload-migration.mjs
import pg from 'pg';
import fs from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';

const { DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
const target = new URL(DATABASE_URL);
const project = new URL(SUPABASE_URL).hostname.split('.')[0];
const direct = target.hostname === 'db.' + project + '.supabase.co';
const session = target.hostname.endsWith('.pooler.supabase.com') && target.username.endsWith('.' + project);
if ((!direct && !session) || (target.port && target.port !== '5432')) throw Error('Check Supabase project and session port');
const db = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 10000 });
try {
  await db.connect();
  await db.query('begin');
  await db.query("set local lock_timeout='5s'");
  await db.query(await fs.readFile(new URL('../supabase/migrations/007_save_scan_batch.sql',import.meta.url),'utf8'));
  const check = await db.query("select has_function_privilege('service_role','public.save_scan_batch(uuid,jsonb)','execute') as allowed, has_function_privilege('anon','public.save_scan_batch(uuid,jsonb)','execute') as exposed");
  if (!check.rows[0].allowed || check.rows[0].exposed) throw Error('Unexpected RPC permissions');
  await db.query("notify pgrst, 'reload schema'");
  await db.query('commit');
  console.log('Migration 007 committed');
  const client = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { error } = await client.rpc('save_scan_batch', { p_job: null, p_files: [] });
  console.log('RPC probe',error?.code === 'P0001' ? 'visible' : error?.code);
} catch (err) {
  await db.query('rollback').catch(() => {});
  console.error('Migration check failed',err.code ?? err.name);
  process.exitCode = 1;
} finally {
  await db.end();
}
