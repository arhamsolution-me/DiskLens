import 'dotenv/config';

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const supabaseApiKey =
  process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
  process.env.SUPABASE_ANON_KEY?.trim();
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const port = Number((process.env.PORT ?? '3000').trim());
const nodeEnv = (process.env.NODE_ENV ?? 'development').trim();

if (!supabaseUrl) {
  throw new Error('SUPABASE_URL is required');
}

let parsedSupabaseUrl: URL;
try {
  parsedSupabaseUrl = new URL(supabaseUrl);
} catch {
  throw new Error('SUPABASE_URL must be a valid URL');
}

if (
  parsedSupabaseUrl.protocol !== 'https:' &&
  !(nodeEnv === 'development' && parsedSupabaseUrl.hostname === 'localhost')
) {
  throw new Error('SUPABASE_URL must use HTTPS outside localhost development');
}

if (!supabaseApiKey) {
  throw new Error(
    'Set SUPABASE_PUBLISHABLE_KEY or SUPABASE_ANON_KEY in Backend/.env',
  );
}

if (!supabaseServiceRoleKey) {
  throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for trusted backend operations');
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

if (!['development', 'test', 'production'].includes(nodeEnv)) {
  throw new Error('NODE_ENV must be development, test, or production');
}

export const env = {
  nodeEnv,
  port,
  supabaseApiKey,
  supabaseServiceRoleKey,
  supabaseUrl: supabaseUrl.replace(/\/+$/, ''),
};
