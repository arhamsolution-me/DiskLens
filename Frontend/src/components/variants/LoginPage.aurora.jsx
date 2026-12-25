import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { DiskLensLogo, ThemeSwitch } from '../Icons';
import '../../styles/login-aurora.css';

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

function CpuIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
      <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
    </svg>
  );
}

function MetaIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      <line x1="9" y1="7" x2="15" y2="7" />
      <line x1="9" y1="11" x2="13" y2="11" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function AmbientRing() {
  return (
    <div className="auth-ring" aria-hidden="true">
      <svg viewBox="0 0 800 800" fill="none">
        <defs>
          <linearGradient id="dl-ring-grad" x1="0" y1="0" x2="800" y2="800" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#F97316" stopOpacity="0" />
            <stop offset="0.5" stopColor="#F97316" stopOpacity="0.7" />
            <stop offset="1" stopColor="#F97316" stopOpacity="0" />
          </linearGradient>
        </defs>
        <circle cx="400" cy="400" r="380" stroke="rgba(148,163,184,0.10)" strokeWidth="1" />
        <circle cx="400" cy="400" r="340" stroke="rgba(249,115,22,0.16)" strokeWidth="1.5" strokeDasharray="2 12" strokeLinecap="round" />
        <circle cx="400" cy="400" r="300" stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
        <g className="auth-ring-spin">
          <circle
            cx="400"
            cy="400"
            r="340"
            stroke="url(#dl-ring-grad)"
            strokeWidth="2"
            strokeDasharray="140 1996"
            strokeLinecap="round"
          />
          <circle cx="400" cy="60" r="5" fill="#F97316" opacity="0.8" />
        </g>
      </svg>
    </div>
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
        <div className="auth-blob auth-blob--1" />
        <div className="auth-blob auth-blob--2" />
        <div className="auth-blob auth-blob--3" />
      </div>

      <header className="auth-top">
        <span className="auth-top-brand">
          <DiskLensLogo size={26} id="dlAuthLogo" />
          DiskLens
        </span>
        <ThemeSwitch dark={dark} onToggle={onToggleTheme} />
      </header>

      <main className="auth-center">
        <div className="auth-stage">
          <AmbientRing />

          <div className="auth-card">
            <header className="auth-card-head">
              <span className="auth-card-mark">
                <DiskLensLogo size={30} id="dlCardLogo" />
              </span>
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
          <span className="auth-feat">
            <span className="auth-feat-ic">
              <CpuIcon />
            </span>
            Local-first C++ Agent
          </span>
          <span className="auth-feat">
            <span className="auth-feat-ic">
              <MetaIcon />
            </span>
            Metadata-only sync
          </span>
          <span className="auth-feat">
            <span className="auth-feat-ic">
              <ShieldIcon />
            </span>
            Encrypted per-account
          </span>
        </div>

        <footer className="auth-foot">DiskLens · Storage Analytics &amp; Deduplication</footer>
      </main>
    </div>
  );
}
