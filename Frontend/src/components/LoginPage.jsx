import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { DiskLensLogo } from './Icons';

export default function LoginPage({ onSuccess, dark, onToggleTheme }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const { data, error: err } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (err) throw err;
        onSuccess?.(data.user);
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email,
          password,
        });
        if (err) throw err;
        if (data.session) {
          onSuccess?.(data.user);
        } else {
          setMessage('Account created. Check your email to confirm before signing in.');
        }
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--dl-login-bg)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        position: 'relative',
      }}
    >
      <button
        type="button"
        onClick={onToggleTheme}
        className="dl-theme-btn"
        style={{ position: 'fixed', top: 18, right: 20 }}
      >
        {dark ? 'Light' : 'Dark'}
      </button>

      <div
        className="dl-card"
        style={{
          width: '100%',
          maxWidth: 410,
          borderRadius: 22,
          padding: '34px 32px',
          gap: 22,
          boxShadow: '0 20px 50px rgba(0,0,0,.35)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <DiskLensLogo size={36} id="dlLoginLogo" />
            <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--dl-text)' }}>
              DiskLens
            </span>
          </div>
          <span className="dl-chip neutral">Supabase Auth</span>
        </div>

        <div>
          <h1 style={{ margin: '0 0 4px', fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--dl-text)' }}>
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </h1>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--dl-text-secondary)' }}>
            {mode === 'login'
              ? 'Each account has isolated scans, results, and paired agents.'
              : 'Sign up to start scanning disks with your local agent.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <label className="dl-fld">
            <span>Email address</span>
            <input
              className="dl-input"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </label>

          <div style={{ position: 'relative' }}>
            <label className="dl-fld">
              <span>Password</span>
              <input
                className="dl-input"
                type={showPass ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                style={{ paddingRight: 64 }}
              />
            </label>
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              style={{
                position: 'absolute',
                right: 10,
                top: 31,
                minHeight: 30,
                padding: '0 8px',
                border: 0,
                background: 'transparent',
                color: 'var(--dl-text-secondary)',
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {showPass ? 'Hide' : 'Show'}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: '#DC2626',
                background: 'rgba(220, 38, 38, 0.08)',
                border: '1px solid rgba(220, 38, 38, 0.2)',
                padding: '10px 12px',
                borderRadius: 10,
              }}
            >
              {error}
            </div>
          )}

          {message && (
            <div
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: '#15803D',
                background: 'rgba(22, 163, 74, 0.08)',
                border: '1px solid rgba(22, 163, 74, 0.2)',
                padding: '10px 12px',
                borderRadius: 10,
              }}
            >
              {message}
            </div>
          )}

          <button type="submit" disabled={loading} className="dl-b1" style={{ width: '100%' }}>
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div style={{ fontSize: 13, color: 'var(--dl-text-secondary)', textAlign: 'center' }}>
          {mode === 'login' ? (
            <>
              Need an account?{' '}
              <button
                type="button"
                onClick={() => { setMode('signup'); setError(''); setMessage(''); }}
                style={{ background: 'none', border: 0, color: '#F97316', fontWeight: 600, padding: 0 }}
              >
                Sign up
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => { setMode('login'); setError(''); setMessage(''); }}
                style={{ background: 'none', border: 0, color: '#F97316', fontWeight: 600, padding: 0 }}
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
