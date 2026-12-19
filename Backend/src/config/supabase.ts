import { createClient } from '@supabase/supabase-js';
import { env } from './env.ts';

const authOptions = {
  autoRefreshToken: false,
  detectSessionInUrl: false,
  persistSession: false,
};

export const supabase = createClient(
  env.supabaseUrl,
  env.supabaseApiKey,
  {
    auth: authOptions,
  },
);

export const supabaseAdmin = createClient(
  env.supabaseUrl,
  env.supabaseServiceRoleKey,
  {
    auth: authOptions,
  },
);

export function createUserSupabaseClient(accessToken: string) {
  if (!accessToken.trim()) {
    throw new Error('A verified user access token is required');
  }

  return createClient(env.supabaseUrl, env.supabaseApiKey, {
    auth: authOptions,
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}
