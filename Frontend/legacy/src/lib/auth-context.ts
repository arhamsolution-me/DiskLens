import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'unconfigured';

export type SignUpResult =
  | { status: 'signed-in' }
  | { status: 'confirmation-required'; email: string }
  | { status: 'already-registered'; email: string };

export interface AuthContextValue {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  configured: boolean;
  /** Session-level message shown on the login screen (for example after a 401). */
  notice: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName?: string) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
  clearNotice: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return context;
}
