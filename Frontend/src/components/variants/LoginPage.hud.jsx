import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { DiskLensLogo, ThemeSwitch } from '../Icons';
import '../../styles/login-hud.css';

function MailIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="4" width="20" height="16" rx="3" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

export default function LoginPage({ onSuccess, dark, onToggleTheme }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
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

  function switchMode(nextMode) {
    setMode(nextMode);
    setError('');
    setMessage('');
  }

  return (
    <div className="auth-page">
      <div className="auth-bg" aria-hidden="true">
        <div className="auth-grid" />
        <div className="auth-glow" />
        <div className="auth-scanline" />
        <div className="auth-radar">
          <div className="auth-radar-ring auth-radar-ring--1" />
          <div className="auth-radar-ring auth-radar-ring--2" />
          <div className="auth-radar-ring auth-radar-ring--3" />
          <div className="auth-radar-ring auth-radar-ring--4" />
          <div className="auth-radar-sweep" />
          <span className="auth-radar-core" />
          <span className="auth-blip auth-blip--1" />
          <span className="auth-blip auth-blip--2" />
          <span className="auth-blip auth-blip--3" />
        </div>
        <span className="auth-corner auth-corner--tl" />
        <span className="auth-corner auth-corner--tr" />
        <span className="auth-corner auth-corner--bl" />
        <span className="auth-corner auth-corner--br" />
      </div>

      <header className="auth-top">
        <span className="auth-top-brand">
          <DiskLensLogo size={26} id="dlAuthLogo" />
          DiskLens
        </span>
        <span className="auth-top-right">
          <span className="auth-sys">
            SYS:<strong>READY</strong> · v2.1.0
          </span>
          <ThemeSwitch dark={dark} onToggle={onToggleTheme} />
        </span>
      </header>

      <main className="auth-center">
        <div className="auth-stage">
          <div className="auth-card">
            <header className="auth-card-head">
              <p className="auth-eyebrow">// authentication required</p>
              <h1 className="auth-card-title">
                {mode === 'login' ? 'Sign in to DiskLens' : 'Create your account'}
              </h1>
              <p className="auth-card-sub">
                {mode === 'login'
                  ? 'Access your disk scans, duplicates, and paired agents.'
                  : 'Set up an isolated workspace for your local scans.'}
              </p>
            </header>

            <div className="auth-seg" role="tablist" aria-label="Authentication mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={`auth-seg-btn${mode === 'login' ? ' active' : ''}`}
                onClick={() => switchMode('login')}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={`auth-seg-btn${mode === 'signup' ? ' active' : ''}`}
                onClick={() => switchMode('signup')}
              >
                Create account
              </button>
            </div>

            <form className="auth-form" onSubmit={handleSubmit}>
              <div className="auth-field">
                <label htmlFor="dl-email">Email</label>
                <div className="auth-input-wrap">
                  <span className="auth-input-icon">
                    <MailIcon />
                  </span>
                  <input
                    id="dl-email"
                    className="auth-input"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
              </div>

              <div className="auth-field">
                <div className="auth-field-row">
                  <label htmlFor="dl-password">Password</label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      className="auth-forgot"
                      onClick={() => {
                        setError('');
                        setMessage('Password reset links can be requested from your Supabase project.');
                      }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="auth-input-wrap">
                  <span className="auth-input-icon">
                    <LockIcon />
                  </span>
                  <input
                    id="dl-password"
                    className="auth-input auth-input--password"
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                  >
                    {showPass ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </div>
              </div>

              <div className="auth-options">
                <label className="auth-check">
                  <input
                    type="checkbox"
                    checked={keepSignedIn}
                    onChange={(e) => setKeepSignedIn(e.target.checked)}
                  />
                  Keep this device signed in
                </label>
              </div>

              {error && (
                <div className="auth-alert auth-alert--error" role="alert">
                  <AlertIcon />
                  <span>{error}</span>
                </div>
              )}

              {message && (
                <div className="auth-alert auth-alert--success" role="status">
                  <InfoIcon />
                  <span>{message}</span>
                </div>
              )}

              <button type="submit" className="auth-submit" disabled={loading}>
                {loading
                  ? mode === 'login'
                    ? 'Signing in...'
                    : 'Creating account...'
                  : mode === 'login'
                    ? 'Sign in'
                    : 'Create account'}
              </button>
            </form>
          </div>

          <div className="auth-chip auth-chip--mp4">
            <span className="auth-chip-ic">MP4</span>
            <span>
              vacation.mp4
              <small>2.4 GB</small>
            </span>
          </div>
          <div className="auth-chip auth-chip--zip">
            <span className="auth-chip-ic">ZIP</span>
            <span>
              backups.zip
              <small>890 MB</small>
            </span>
          </div>
        </div>

        <div className="auth-feats">
          <span>LOCAL-FIRST C++ AGENT</span>
          <span className="auth-feat-sep" aria-hidden="true">/</span>
          <span>METADATA-ONLY SYNC</span>
          <span className="auth-feat-sep" aria-hidden="true">/</span>
          <span>ENCRYPTED PER-ACCOUNT</span>
        </div>

        <footer className="auth-foot">
          DISKLENS · STORAGE ANALYTICS &amp; DEDUPLICATION · X:0517 Y:0924
        </footer>
      </main>
    </div>
  );
}
