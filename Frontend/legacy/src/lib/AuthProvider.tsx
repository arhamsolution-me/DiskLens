import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AuthContext,
  type AuthContextValue,
  type AuthStatus,
  type SignUpResult,
} from './auth-context';
import { UNAUTHORIZED_EVENT } from './auth-events';
import {
  AUTH_CONFIG_ERROR_MESSAGE,
  getSession,
  isSupabaseConfigured,
  onAuthStateChange,
  signInWithPassword,
  signOut as signOutWithSupabase,
  signUpWithPassword,
} from './supabase';
import type { Session } from '@supabase/supabase-js';

const SESSION_EXPIRED_NOTICE = 'Your session expired. Sign in again to continue.';

interface AuthState {
  status: AuthStatus;
  session: Session | null;
}

/** Owns the Supabase Auth session for the whole app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const configured = isSupabaseConfigured();
  const [authState, setAuthState] = useState<AuthState>(() => ({
    status: configured ? 'loading' : 'unconfigured',
    session: null,
  }));
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!configured) return;

    let cancelled = false;

    getSession()
      .then((session) => {
        if (cancelled) return;
        setAuthState({
          status: session ? 'authenticated' : 'unauthenticated',
          session,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setAuthState({ status: 'unauthenticated', session: null });
      });

    const subscription = onAuthStateChange((_event, session) => {
      if (cancelled) return;
      setAuthState({
        status: session ? 'authenticated' : 'unauthenticated',
        session,
      });
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [configured]);

  useEffect(() => {
    if (!configured || typeof window === 'undefined') return;

    const onUnauthorized = () => {
      setNotice(SESSION_EXPIRED_NOTICE);
      void signOutWithSupabase()
        .catch(() => undefined)
        .finally(() => {
          setAuthState({ status: 'unauthenticated', session: null });
        });
    };

    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [configured]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!configured) throw new Error(AUTH_CONFIG_ERROR_MESSAGE);
      const session = await signInWithPassword(email, password);
      setNotice(null);
      setAuthState({ status: 'authenticated', session });
    },
    [configured],
  );

  const signUp = useCallback(
    async (email: string, password: string, fullName?: string): Promise<SignUpResult> => {
      if (!configured) throw new Error(AUTH_CONFIG_ERROR_MESSAGE);
      const outcome = await signUpWithPassword(email, password, fullName);
      setNotice(null);

      if (outcome.session) {
        setAuthState({ status: 'authenticated', session: outcome.session });
        return { status: 'signed-in' };
      }

      if (outcome.alreadyRegistered) {
        return { status: 'already-registered', email };
      }

      return { status: 'confirmation-required', email };
    },
    [configured],
  );

  const signOut = useCallback(async () => {
    try {
      await signOutWithSupabase();
    } catch {
      // Clear local state even if the auth service is unreachable; the stored
      // token is removed on the next successful sign-out.
    } finally {
      setNotice(null);
      setAuthState({
        status: configured ? 'unauthenticated' : 'unconfigured',
        session: null,
      });
    }
  }, [configured]);

  const clearNotice = useCallback(() => setNotice(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status: authState.status,
      session: authState.session,
      user: authState.session?.user ?? null,
      configured,
      notice,
      signIn,
      signUp,
      signOut,
      clearNotice,
    }),
    [authState, clearNotice, configured, notice, signIn, signOut, signUp],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
