import { Notice, Skeleton } from './components/Feedback';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import { api } from './lib/api';
import LoginPage, { PasswordUpdate } from './components/LoginPage';

const Dashboard = lazy(() => import('./components/Dashboard.jsx'));

export default function App() {
  const [recovering, setRecovering] = useState(false);
  const [user, setUser] = useState(undefined);
  const [authError, setAuthError] = useState('');
  const [backendStatus, setBackendStatus] = useState('checking');
  const [dark, setDark] = useState(() => localStorage.getItem('disklens-theme') === 'dark');
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('disklens-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) throw error;
      setUser(data?.session?.user ?? null);
    }).catch(() => {
      if (active) {
        setUser(null);
        setAuthError('Could not restore your session. Sign in again.');
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') {
        setRecovering(false);
        api.invalidateJobResultsCache?.();
      }
      if (event === 'SIGNED_IN') return;
      if (event === 'SIGNED_OUT' && signingOutRef.current) return;
      setUser(session?.user ?? null);
    });

    api
      .health()
      .then(() => setBackendStatus('connected'))
      .catch(() => setBackendStatus('offline'));

    return () => {
      active = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      if (!signingOutRef.current) handleSignOut();
    };
    window.addEventListener('dl:unauthorized', onUnauthorized);
    return () => window.removeEventListener('dl:unauthorized', onUnauthorized);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSignOut() {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    try {
      setAuthError('');
      const response = await supabase.auth.signOut();
      if (response?.error) throw response.error;
      window.history.replaceState(null, '', '/');
      setRecovering(false);
      setUser(null);
    } catch {
      setAuthError('Could not sign out. Check your connection and retry.');
    } finally {
      setSigningOut(false);
      signingOutRef.current = false;
    }
  }

  if (recovering) return <PasswordUpdate close={handleSignOut} signOutError={authError} />;
  if (user === undefined) return <Skeleton label="Opening DiskLens" />;

  if (!user) {
    return (
      <LoginPage initialError={authError}
        onSuccess={(u) => {
          // Only explicit sign-ins reset navigation. Session restoration keeps the current tab.
          setAuthError('');
          window.history.replaceState(null, '', '/dashboard');
          setUser(u);
        }}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
      />
    );
  }

  return (
    <>
      {authError && <Notice retry={handleSignOut}>{authError}</Notice>}
      <Suspense fallback={<Skeleton label="Loading dashboard" />}>
        <Dashboard
          user={user}
          dark={dark}
          onToggleTheme={() => setDark((d) => !d)}
          onSignOut={handleSignOut}
          backendStatus={backendStatus}
        />
      </Suspense>
      {signingOut && (
        <div className="dl-signout-overlay" role="status" aria-live="assertive">
          <span className="dl-signout-spinner" aria-hidden="true" />
          <p className="dl-signout-text">Signing out…</p>
        </div>
      )}
    </>
  );
}
