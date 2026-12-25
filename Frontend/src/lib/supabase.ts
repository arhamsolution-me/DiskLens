import {
  createClient,
  type AuthChangeEvent,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';

export interface SupabaseConfigState {
  configured: boolean;
  url: string;
  anonKey: string;
  missing: Array<'VITE_SUPABASE_URL' | 'VITE_SUPABASE_ANON_KEY'>;
  invalidUrl: boolean;
}

export const AUTH_CONFIG_ERROR_MESSAGE =
  'Supabase Auth is not configured for this build. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to Frontend/.env and restart the dev server.';

/** Reads public Supabase Auth settings exposed by Vite at build time. */
export function getSupabaseConfigState(): SupabaseConfigState {
  const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const missing: SupabaseConfigState['missing'] = [];

  if (!url) missing.push('VITE_SUPABASE_URL');
  if (!anonKey) missing.push('VITE_SUPABASE_ANON_KEY');

  const invalidUrl = url.length > 0 && !/^https?:\/\/[^\s]+$/i.test(url);

  return {
    configured: missing.length === 0 && !invalidUrl,
    url,
    anonKey,
    missing,
    invalidUrl,
  };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfigState().configured;
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

/**
 * Lazily creates the browser Supabase client so importing this module never
 * throws when local environment variables have not been configured yet.
 */
export function getSupabaseClient(): SupabaseClient {
  const config = getSupabaseConfigState();
  if (!config.configured) {
    throw new Error(AUTH_CONFIG_ERROR_MESSAGE);
  }

  const signature = `${config.url}::${config.anonKey}`;
  if (!cachedClient || cachedSignature !== signature) {
    cachedClient = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    cachedSignature = signature;
  }

  return cachedClient;
}

export async function getSession(): Promise<Session | null> {
  if (!isSupabaseConfigured()) return null;

  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function getAccessToken(): Promise<string | null> {
  const session = await getSession();
  return session?.access_token ?? null;
}

export async function signInWithPassword(email: string, password: string): Promise<Session> {
  const { data, error } = await getSupabaseClient().auth.signInWithPassword({
    email,
    password,
  });

  if (error) throw error;
  if (!data.session) {
    throw new Error('Sign in succeeded without returning a session.');
  }

  return data.session;
}

export interface SignUpOutcome {
  session: Session | null;
  user: User | null;
  /** True when Supabase created the account but requires email confirmation first. */
  needsEmailConfirmation: boolean;
  /** Supabase hides duplicate accounts behind an identities-free user when confirmation is on. */
  alreadyRegistered: boolean;
}

/**
 * Creates a Supabase Auth account. When the project requires email confirmation
 * Supabase returns a user without a session until the address is verified.
 */
export async function signUpWithPassword(
  email: string,
  password: string,
  fullName?: string,
): Promise<SignUpOutcome> {
  const name = fullName?.trim();
  const emailRedirectTo =
    typeof window !== 'undefined' && window.location.origin
      ? `${window.location.origin}/login`
      : undefined;

  const { data, error } = await getSupabaseClient().auth.signUp({
    email,
    password,
    options: {
      data: name ? { full_name: name } : undefined,
      emailRedirectTo,
    },
  });

  if (error) throw error;

  const alreadyRegistered =
    !data.session &&
    Array.isArray(data.user?.identities) &&
    data.user.identities.length === 0;

  return {
    session: data.session ?? null,
    user: data.user ?? null,
    needsEmailConfirmation: !data.session && !alreadyRegistered,
    alreadyRegistered,
  };
}

/** Ends the local browser session; the Backend validates JWTs per request. */
export async function signOut(): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const { error } = await getSupabaseClient().auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export function onAuthStateChange(
  listener: (event: AuthChangeEvent, session: Session | null) => void,
): { unsubscribe: () => void } {
  if (!isSupabaseConfigured()) {
    return { unsubscribe: () => undefined };
  }

  const { data } = getSupabaseClient().auth.onAuthStateChange(listener);
  return {
    unsubscribe: () => data.subscription.unsubscribe(),
  };
}

/**
 * Small auth facade for feature modules that prefer `supabase.auth.*` style
 * calls. Every method is safe to import even before env vars are configured.
 */
export const supabase = {
  auth: {
    getSession,
    getAccessToken,
    signInWithPassword,
    signUpWithPassword,
    signOut,
    onAuthStateChange,
  },
} as const;
