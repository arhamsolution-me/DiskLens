import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import { api } from './lib/api';
import LoginPage from './components/LoginPage';
import Dashboard from './components/Dashboard';

export default function App() {
  const [user, setUser] = useState(null);
  const [backendStatus, setBackendStatus] = useState('checking');
  const [dark, setDark] = useState(() => localStorage.getItem('disklens-theme') === 'dark');
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('disklens-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data?.session?.user ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      // SIGNED_IN is handled by LoginPage's onSuccess after its success animation;
      // reacting here would unmount the login page before the animation can play.
      if (event === 'SIGNED_IN') return;
      // keep the dashboard mounted while the sign-out animation plays
      if (event === 'SIGNED_OUT' && signingOutRef.current) return;
      setUser(session?.user ?? null);
    });

    api
      .health()
      .then(() => setBackendStatus('connected'))
      .catch(() => setBackendStatus('offline'));

    return () => {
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
      await supabase.auth.signOut();
    } finally {
      setTimeout(() => {
        setSigningOut(false);
        signingOutRef.current = false;
        setUser(null);
      }, 1400);
    }
  }

  if (!user) {
    return (
      <LoginPage
        onSuccess={(u) => setUser(u)}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
      />
    );
  }

  return (
    <>
      <Dashboard
        user={user}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
        onSignOut={handleSignOut}
        backendStatus={backendStatus}
      />
      {signingOut && (
        <div className="dl-signout-overlay" role="status" aria-live="assertive">
          <span className="dl-signout-spinner" aria-hidden="true" />
          <p className="dl-signout-text">Signing out…</p>
        </div>
      )}
    </>
  );
}
