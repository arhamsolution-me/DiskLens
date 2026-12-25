import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { api } from './lib/api';
import LoginPage from './components/LoginPage';
import Dashboard from './components/Dashboard';

export default function App() {
  const [user, setUser] = useState(null);
  const [backendStatus, setBackendStatus] = useState('checking');
  const [dark, setDark] = useState(() => localStorage.getItem('disklens-theme') === 'dark');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('disklens-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data?.session?.user ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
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

  async function handleSignOut() {
    await supabase.auth.signOut();
    setUser(null);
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
    <Dashboard
      user={user}
      dark={dark}
      onToggleTheme={() => setDark((d) => !d)}
      onSignOut={handleSignOut}
      backendStatus={backendStatus}
    />
  );
}
