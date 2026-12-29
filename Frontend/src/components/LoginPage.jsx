import { useEffect, useState } from 'react';
import { Dialog } from './Feedback';
import { setPersistence } from '../lib/sessionStorage';
import { supabase } from '../lib/supabase';
import { DiskLensLogo } from './Icons';
import '../styles/login-split.css';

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

function UserIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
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

function CapsIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01" />
      <path d="M9 15h6" />
    </svg>
  );
}

function AlertIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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

function HeroGraphic() {
  return (
    <div className="auth-hero" aria-hidden="true">
      <svg viewBox="0 0 360 360" fill="none">
        <defs>
          <linearGradient id="dl-sweep-grad" x1="68" y1="180" x2="180" y2="68" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--action)" stopOpacity="0" />
            <stop offset=".65" stopColor="var(--action)" />
            <stop offset="1" stopColor="var(--lens-highlight)" />
          </linearGradient>
          <linearGradient id="dl-scan-beam" gradientUnits="userSpaceOnUse" x1="88" y1="90" x2="180" y2="90">
            <stop stopColor="var(--action)" stopOpacity="0" />
            <stop offset=".72" stopColor="var(--action)" stopOpacity=".16" />
            <stop offset="1" stopColor="#ff944c" stopOpacity=".46" />
          </linearGradient>
          <radialGradient id="dl-scanner-light">
            <stop stopColor="var(--lens-highlight)" />
            <stop offset=".3" stopColor="var(--action)" stopOpacity=".55" />
            <stop offset="1" stopColor="var(--action)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="dl-lens-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--lens-highlight)" />
            <stop offset="0.5" stopColor="var(--action)" />
            <stop offset="1" stopColor="var(--action-hover)" />
          </linearGradient>
          <radialGradient id="dl-lens-surface" cx="0.32" cy="0.22" r="0.85">
            <stop stopColor="#35455d" />
            <stop offset=".64" stopColor="#172135" />
            <stop offset="1" stopColor="#080f1c" />
          </radialGradient>
          <linearGradient id="dl-glass" x2="0" y2="1">
            <stop stopColor="#fff" stopOpacity=".24" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="dl-lens-glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="var(--action)" stopOpacity="0.32" />
            <stop offset="1" stopColor="var(--action)" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="180" cy="180" r="178" fill="url(#dl-lens-glow)" opacity=".42" />
        <circle cx="180" cy="180" r="150" fill="#0b1220" fillOpacity=".54" stroke="#94a3b8" strokeOpacity=".18" />
        <circle className="auth-orbit" cx="180" cy="180" r="150" pathLength="360"
          stroke="url(#dl-lens-ring)" strokeWidth="2" strokeDasharray="34 6 4 76" strokeLinecap="round" />
        <circle cx="180" cy="180" r="140" stroke="#93A8C6" opacity=".36" strokeWidth="5" pathLength="120" strokeDasharray=".14 .86" />
        <circle cx="180" cy="180" r="112" stroke="var(--action)" opacity=".18" />
        <circle cx="180" cy="180" r="96" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
        <circle cx="180" cy="180" r="84" stroke="rgba(204, 76, 12,0.28)" strokeWidth="1.5" strokeDasharray="3 9" strokeLinecap="round" />

        <g className="auth-sweep">
          <path d="M180 180 L68 180 A112 112 0 0 1 180 68 Z" fill="url(#dl-scan-beam)" />
          <path d="M68 180 A112 112 0 0 1 180 68" stroke="url(#dl-sweep-grad)" strokeWidth="3" />
          <path d="M180 116 V68" stroke="#ffd4af" strokeWidth="1.5" />
          <circle cx="180" cy="68" r="28" fill="url(#dl-scanner-light)" />
          <circle cx="180" cy="68" r="4.5" fill="#FFF1D6" stroke="var(--action)" strokeWidth="2" />
        </g>

        {['mp4', 'duplicate', 'png', 'iso'].map((type, index) => (
          <g key={type} transform={`rotate(${45 + index * 90} 180 180)`}>
            <g className={`auth-scan-target auth-chip--${type}`}>
              <path d="M139 61 A126 126 0 0 1 221 61" stroke="var(--file-color)" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="180" cy="89" r="11" fill="var(--file-color)" opacity=".2" />
              <circle className="auth-target-ring" cx="180" cy="89" r="5" stroke="var(--file-color)" />
              <circle cx="180" cy="89" r="4" fill="var(--file-color)" />
            </g>
          </g>
        ))}

        {[0, 90, 180, 270].map(angle => (
          <g key={angle} transform={`rotate(${angle} 180 180)`}>
            <g className="auth-scan-marker" style={{ '--phase': angle / 360 }}>
              <circle cx="180" cy="40" r="13" fill="url(#dl-scanner-light)" />
              <path d="M180 34 V46" stroke="var(--lens-highlight)" strokeWidth="3" strokeLinecap="round" />
            </g>
          </g>
        ))}

        <g className="auth-scan-waves" stroke="var(--action)" fill="none">
          <circle className="auth-scan-wave" cx="180" cy="180" r="64" strokeWidth="1.8" />
          <circle className="auth-scan-wave auth-scan-wave--second" cx="180" cy="180" r="64" strokeWidth="1.8" />
          <circle className="auth-scan-wave auth-scan-wave--third" cx="180" cy="180" r="64" strokeWidth="1.8" />
        </g>
        <circle className="auth-pulse" cx="180" cy="180" r="102" fill="url(#dl-lens-glow)" />

        <circle cx="180" cy="180" r="64" fill="rgba(204, 76, 12,0.08)" stroke="url(#dl-lens-ring)" strokeWidth="2.5" />
        <circle cx="180" cy="180" r="52" fill="url(#dl-lens-surface)" stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
        <g transform="translate(180 180) scale(3) translate(-18 -18)">
          <circle cx="16.5" cy="16.5" r="8.5" fill="none" stroke="rgba(204, 76, 12,0.45)" strokeWidth="2.1" />
          <path d="M16.5 8A8.5 8.5 0 0 1 25 16.5" fill="none" stroke="url(#dl-lens-ring)" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="16.5" cy="16.5" r="6" fill="url(#dl-scanner-light)" />
          <circle cx="16.5" cy="16.5" r="2.5" fill="#ffca96" />
          <path d="M22.5 22.5L27.5 27.5" stroke="var(--action)" strokeWidth="2.6" strokeLinecap="round" />
        </g>
        <path d="M132 180a48 48 0 0 1 96 0Q180 152 132 180Z" fill="url(#dl-glass)" />
      </svg>

      <div className="auth-file-row">
      <div className="auth-chip auth-chip--mp4">
        <span className="auth-chip-ic">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
            <rect x="2.5" y="4.5" width="19" height="15" rx="4" /><path d="M10 8.5 16 12l-6 3.5Z" fill="currentColor" stroke="none" />
          </svg>
        </span>
        <span>
          vacation.mp4
          <small>2.4 GB</small>
        </span>
      </div>
      <div className="auth-chip auth-chip--duplicate">
        <span className="auth-chip-ic">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
            <rect x="2.5" y="4.5" width="19" height="15" rx="4" /><path d="M10 8.5 16 12l-6 3.5Z" fill="currentColor" stroke="none" />
          </svg>
        </span>
        <span>
          vacation.mp4
          <small className="auth-match-label">2.4 GB · Duplicate</small>
        </span>
      </div>
      <div className="auth-chip auth-chip--png">
        <span className="auth-chip-ic">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
            <rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m4 17 4-4 3 3 5-6 5 6" />
          </svg>
        </span>
        <span>
          logo-final.png
          <small>12 KB</small>
        </span>
      </div>
      <div className="auth-chip auth-chip--iso">
        <span className="auth-chip-ic">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
            <circle cx="12" cy="12" r="9.5" /><circle cx="12" cy="12" r="2.5" /><path d="M6 11a6 6 0 0 1 5-5m7 7a6 6 0 0 1-5 5" />
          </svg>
        </span>
        <span>
          ubuntu.iso
          <small>4.1 GB</small>
        </span>
      </div>
      </div>
    </div>
  );
}

function friendlyAuthError(err) {
  const msg = (err && err.message) || '';
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Please try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address before signing in.';
  }
  if (lower.includes('already registered') || lower.includes('user already exists')) {
    return 'This email is already registered. Try signing in instead.';
  }
  if (lower.includes('is invalid') || lower.includes('invalid email')) {
    return 'Please enter a valid email address.';
  }
  if (lower.includes('password should be at least')) {
    return 'Password is too short. Use at least 8 characters.';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (lower.includes('failed to fetch') || lower.includes('fetch failed') || lower.includes('network')) {
    return 'Network problem. Check your connection and try again.';
  }
  if (lower.includes('banned') || lower.includes('blocked')) {
    return 'This account has been blocked. Please contact support.';
  }
  return msg || 'Authentication failed. Please try again.';
}

const NAME_MAX = 50;
const EMAIL_MAX = 254;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 64;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;

const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', 'password', 'password1', 'password12',
  'password123', 'passw0rd', 'p@ssw0rd', 'qwerty123', 'qwertyuiop', 'qwerty1234',
  'abc12345', 'abc123456', 'letmein', 'letmein123', 'welcome1', 'welcome123',
  'iloveyou', 'iloveyou1', 'admin123', 'administrator', 'monkey123', 'dragon123',
  'sunshine1', 'princess1', 'football1', 'baseball1', 'superman1', 'batman123',
  'trustno1', 'master123', 'login123', 'hello123', 'charlie123', 'donald123',
  'freedom1', 'whatever1', 'starwars1', 'shadow123', '1q2w3e4r', '1qaz2wsx',
  'zaq12wsx', '1234qwer', 'asdf1234', 'pokemon1', 'michael1', 'jordan123', 'secret123',
]);

// Only letters (any language), spaces, hyphens and apostrophes — real names pass.
const NAME_PATTERN = /^[\p{L}\p{M}' -]+$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeEmail(raw) {
  const trimmed = raw.trim();
  const at = trimmed.lastIndexOf('@');
  if (at === -1) return trimmed;
  return `${trimmed.slice(0, at)}@${trimmed.slice(at + 1).toLowerCase()}`;
}

function validateName(value) {
  const t = value.trim();
  if (!t) return 'Please enter your full name.';
  if (t.length < 2) return 'Name must be at least 2 characters.';
  if (t.length > NAME_MAX) return `Name must be ${NAME_MAX} characters or less.`;
  if (!NAME_PATTERN.test(t)) return 'Name can only contain letters, spaces, hyphens and apostrophes.';
  return '';
}

function validateEmail(value) {
  const t = value.trim();
  if (!t) return 'Please enter your email address.';
  if (t.length > EMAIL_MAX) return `Email must be ${EMAIL_MAX} characters or less.`;
  if (!EMAIL_PATTERN.test(t)) return 'Please enter a valid email address.';
  return '';
}

function validatePassword(value) {
  if (!value) return 'Please enter a password.';
  if (value.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`;
  if (value.length > PASSWORD_MAX) return `Password must be ${PASSWORD_MAX} characters or less.`;
  if (COMMON_PASSWORDS.has(value.toLowerCase())) return 'This password is too common. Please choose a different one.';
  return '';
}

function passwordStrength(pw) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { score: 1, label: 'Weak' };
  if (score <= 3) return { score: 2, label: 'Normal' };
  return { score: 3, label: 'Strong' };
}

export default function LoginPage({ initialError = '', onSuccess }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [capsOn, setCapsOn] = useState(false);
  const [capsOnConfirm, setCapsOnConfirm] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState('');

  async function requestReset() {
    if (resetBusy) return;
    const address = normalizeEmail(email);
    const invalid = validateEmail(address);
    if (invalid) return setResetError(invalid);
    setResetBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: window.location.origin + '/' });
      if (error) throw error;
      setResetOpen(false);
      setError('');
      setMessage('If this account exists, check your inbox for a password reset link.');
    } catch (err) {
      setResetError(err.message || 'Could not request a reset link. Please retry.');
    } finally {
      setResetBusy(false);
    }
  }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);
  const [message, setMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [, setFailCount] = useState(0);
  const [lockLeft, setLockLeft] = useState(0);
  const [termsAccepted, setTermsAccepted] = useState(false);

  useEffect(() => {
    if (lockLeft <= 0) return;
    const id = setInterval(() => setLockLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockLeft > 0]);

  function clearFieldError(key) {
    setFieldErrors((f) => (f[key] ? { ...f, [key]: '' } : f));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (loading || resetOpen || lockLeft > 0) return;

    setError('');
    setMessage('');

    const normalizedEmail = normalizeEmail(email);
    const nextFieldErrors = {};
    nextFieldErrors.email = validateEmail(normalizedEmail);

    if (mode === 'signup') {
      nextFieldErrors.name = validateName(name);
      nextFieldErrors.password = validatePassword(password);
      if (confirmPass !== password) {
        nextFieldErrors.confirmPass = 'Passwords do not match.';
      }
      if (!termsAccepted) {
        nextFieldErrors.terms = 'Please accept the Terms of Service and Privacy Policy to continue.';
      }
    } else if (!password) {
      nextFieldErrors.password = 'Please enter your password.';
    }

    if (Object.values(nextFieldErrors).some(Boolean)) {
      setFieldErrors(nextFieldErrors);
      requestAnimationFrame(() => document.querySelector('.auth-form [aria-invalid="true"]')?.focus());
      return;
    }

    setFieldErrors({});
    setEmail(normalizedEmail);
    setLoading(true);
    try {
      setPersistence(keepSignedIn);
      if (mode === 'login') {
        const { data, error: err } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (err) throw err;
        setFailCount(0);
        onSuccess?.(data.user);
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: { data: { full_name: name.trim() } },
        });
        if (err) throw err;
        if (data.user) {
          // Profiles row (RLS lets a user insert/update their own row) —
          // replaces the DB trigger from migration 005.
          supabase
            .from('profiles')
            .upsert(
              { user_id: data.user.id, display_name: name.trim() },
              { onConflict: 'user_id' },
            )
            .then(({ error: profileErr }) => {
              if (profileErr) console.warn('profile upsert failed:', profileErr.message);
            });
        }
        if (data.session) {
          onSuccess?.(data.user);
        } else {
          setMessage('Account created. Check your email to confirm before signing in.');
        }
      }
    } catch (err) {
      setError(friendlyAuthError(err));
      // keep everything except passwords after a failed attempt
      setPassword('');
      setConfirmPass('');
      setCapsOn(false);
      setCapsOnConfirm(false);
      if (mode === 'login') {
        setFailCount((c) => {
          const next = c + 1;
          if (next >= MAX_FAILED_ATTEMPTS) {
            setLockLeft(LOCKOUT_SECONDS);
            return 0;
          }
          return next;
        });
      }
    } finally {
      setLoading(false);
    }
  }

  function applyMode(nextMode) {
    setMode(nextMode);
    setTermsAccepted(false);
    setError('');
    setMessage('');
    setFieldErrors({});
    setPassword('');
    setConfirmPass('');
    setCapsOn(false);
    setCapsOnConfirm(false);
  }

  function switchMode(nextMode) {
    if (nextMode === mode || loading) return;
    setShowPass(false);
    setShowConfirm(false);
    applyMode(nextMode);
  }

  function handleCapsKey(e, setter) {
    if (typeof e.getModifierState === 'function') {
      setter(e.getModifierState('CapsLock'));
    }
  }

  const strength = passwordStrength(password);

  return (
    <div className="auth-page" data-mode={mode}>
      <div className="auth-shell">
        <aside className="auth-brand">
          <div className="auth-brand-bg" aria-hidden="true" />

          <div className="auth-brand-body">
            <h2 className="auth-brand-title">
              <span className="auth-title-line">Find duplicates.</span>
              <span className="auth-title-line auth-accent-word">Free up space.</span>
            </h2>
            <p className="auth-brand-sub">
              See what’s using your space and choose which copies to keep.
            </p>
            <HeroGraphic />
            <p className="auth-brand-privacy">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z" />
                <path d="m8 12 3 3 5-6" />
              </svg>
              Your files stay on your device.
            </p>
          </div>
        </aside>

        <main className="auth-main">
          <div className="auth-main-top">
            <span className="auth-mobile-brand">
              <span className="auth-mobile-brand-icon">
                <DiskLensLogo size={26} id="dlAuthMobileLogo" />
              </span>
              DiskLens
            </span>
          </div>

          <div className="auth-form-wrap">
            <header className="auth-form-head" key={mode}>
              <h1 className="auth-form-title">
                {mode === 'login' ? 'Sign in to DiskLens' : 'Create your account'}
              </h1>
              <p className="auth-form-sub">
                {mode === 'login'
                  ? 'Access your disk scans, duplicates, and paired agents.'
                  : 'Set up an isolated workspace for your local scans.'}
              </p>
            </header>

            <div className="auth-card">
              <div className="auth-seg" role="group" aria-label="Authentication mode">
                <button
                  type="button"
                  disabled={loading}
                  aria-pressed={mode === 'login'}
                  className={`auth-seg-btn${mode === 'login' ? ' active' : ''}`}
                  onClick={() => switchMode('login')}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  disabled={loading}
                  aria-pressed={mode === 'signup'}
                  className={`auth-seg-btn${mode === 'signup' ? ' active' : ''}`}
                  onClick={() => switchMode('signup')}
                >
                  Create account
                </button>
              </div>

              <form className="auth-form" key={mode} onSubmit={handleSubmit} noValidate>
                {mode === 'signup' && (
                  <div className="auth-field">
                    <div className={`auth-input-wrap${fieldErrors.name ? ' auth-input-wrap--invalid' : ''}`}>
                      <span className="auth-input-icon">
                        <UserIcon />
                      </span>
                      <input
                        id="dl-name"
                        className="auth-input"
                        type="text"
                        autoComplete="name"
                        maxLength={NAME_MAX}
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          clearFieldError('name');
                        }}
                        aria-invalid={Boolean(fieldErrors.name)}
                        placeholder=" "
                      />
                      <label className="auth-floating" htmlFor="dl-name">Full name</label>
                    </div>
                    {fieldErrors.name && (
                      <span className="auth-field-err" role="alert">
                        <AlertIcon size={12} />
                        {fieldErrors.name}
                      </span>
                    )}
                  </div>
                )}

                <div className="auth-field">
                  <div className={`auth-input-wrap${fieldErrors.email ? ' auth-input-wrap--invalid' : ''}`}>
                    <span className="auth-input-icon">
                      <MailIcon />
                    </span>
                    <input
                      id="dl-email"
                      className="auth-input"
                      type="email"
                      required
                      autoComplete={mode === 'signup' ? 'off' : 'email'}
                      maxLength={EMAIL_MAX}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError('email');
                      }}
                      aria-invalid={Boolean(fieldErrors.email)}
                      placeholder=" "
                    />
                    <label className="auth-floating" htmlFor="dl-email">Email</label>
                  </div>
                  {fieldErrors.email && (
                    <span className="auth-field-err" role="alert">
                      <AlertIcon size={12} />
                      {fieldErrors.email}
                    </span>
                  )}
                </div>

                <div className="auth-field">
                  <div className={`auth-input-wrap${fieldErrors.password ? ' auth-input-wrap--invalid' : ''}`}>
                    <span className="auth-input-icon">
                      <LockIcon />
                    </span>
                    <input
                      id="dl-password"
                      className={`auth-input auth-input--password${capsOn ? ' auth-input--caps' : ''}`}
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={PASSWORD_MIN}
                      maxLength={PASSWORD_MAX}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearFieldError('password');
                      }}
                      onKeyDown={(e) => handleCapsKey(e, setCapsOn)}
                      onKeyUp={(e) => handleCapsKey(e, setCapsOn)}
                      onBlur={() => setCapsOn(false)}
                      aria-invalid={Boolean(fieldErrors.password)}
                      placeholder=" "
                    />
                    <label className="auth-floating" htmlFor="dl-password">Password</label>
                    <button
                      type="button"
                      className="auth-eye-btn"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                    >
                      {showPass ? <EyeOffIcon /> : <EyeIcon />}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <span className="auth-field-err" role="alert">
                      <AlertIcon size={12} />
                      {fieldErrors.password}
                    </span>
                  )}
                  {capsOn && (
                    <div className="auth-caps" role="status">
                      <CapsIcon />
                      Caps Lock is on
                    </div>
                  )}
                  {mode === 'signup' && password.length > 0 && (
                    <div className="auth-strength">
                      <div className="auth-strength-bar" aria-hidden="true">
                        <i className={strength.score >= 1 ? `on s${strength.score}` : undefined} />
                        <i className={strength.score >= 2 ? `on s${strength.score}` : undefined} />
                        <i className={strength.score >= 3 ? `on s${strength.score}` : undefined} />
                      </div>
                      <span className={`auth-strength-label s${strength.score}`}>{strength.label}</span>
                    </div>
                  )}
                </div>

                {mode === 'signup' && (
                  <div className="auth-field">
                    <div className={`auth-input-wrap${fieldErrors.confirmPass ? ' auth-input-wrap--invalid' : ''}`}>
                      <span className="auth-input-icon">
                        <LockIcon />
                      </span>
                      <input
                        id="dl-confirm"
                        className={`auth-input auth-input--password${capsOnConfirm ? ' auth-input--caps' : ''}`}
                        type={showConfirm ? 'text' : 'password'}
                        required
                        maxLength={PASSWORD_MAX}
                        autoComplete="new-password"
                        value={confirmPass}
                        onChange={(e) => {
                          setConfirmPass(e.target.value);
                          clearFieldError('confirmPass');
                        }}
                        onKeyDown={(e) => handleCapsKey(e, setCapsOnConfirm)}
                        onKeyUp={(e) => handleCapsKey(e, setCapsOnConfirm)}
                        onBlur={() => setCapsOnConfirm(false)}
                        aria-invalid={Boolean(fieldErrors.confirmPass)}
                        placeholder=" "
                      />
                      <label className="auth-floating" htmlFor="dl-confirm">Confirm password</label>
                      <button
                        type="button"
                        className="auth-eye-btn"
                        onClick={() => setShowConfirm((v) => !v)}
                        aria-label={showConfirm ? 'Hide confirmation password' : 'Show confirmation password'}
                      >
                        {showConfirm ? <EyeOffIcon /> : <EyeIcon />}
                      </button>
                    </div>
                    {fieldErrors.confirmPass && (
                      <span className="auth-field-err" role="alert">
                        <AlertIcon size={12} />
                        {fieldErrors.confirmPass}
                      </span>
                    )}
                    {capsOnConfirm && (
                      <div className="auth-caps" role="status">
                        <CapsIcon />
                        Caps Lock is on
                      </div>
                    )}
                  </div>
                )}

                <div className="auth-options">
                  <label className="auth-check">
                    <input
                      type="checkbox"
                      checked={keepSignedIn}
                      onChange={(e) => setKeepSignedIn(e.target.checked)}
                    />
                    Keep this device signed in
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      className="auth-forgot"
                      disabled={loading}
                      onClick={() => { setResetError(''); setResetOpen(true); }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>

                {mode === 'signup' && (
                  <div className="auth-terms">
                    <label className="auth-check">
                      <input
                        type="checkbox"
                        checked={termsAccepted}
                        onChange={(e) => {
                          setTermsAccepted(e.target.checked);
                          clearFieldError('terms');
                        }}
                        aria-invalid={Boolean(fieldErrors.terms)}
                      />
                      <span>I agree to the Terms of Service and Privacy Policy.</span>
                    </label>
                    {fieldErrors.terms && (
                      <span className="auth-field-err" role="alert">
                        <AlertIcon size={12} />
                        {fieldErrors.terms}
                      </span>
                    )}
                  </div>
                )}

                {lockLeft > 0 && (
                  <div className="auth-alert auth-alert--error" role="alert">
                    <span className="auth-alert-ico">
                      <AlertIcon />
                    </span>
                    <span className="auth-alert-text">
                      Too many failed attempts. Please wait {lockLeft}s and try again.
                    </span>
                  </div>
                )}

                {error && (
                  <div key={error} className="auth-alert auth-alert--error" role="alert">
                    <span className="auth-alert-ico">
                      <AlertIcon />
                    </span>
                    <span className="auth-alert-text">{error}</span>
                  </div>
                )}

                {message && (
                  <div key={message} className="auth-alert auth-alert--success" role="status">
                    <span className="auth-alert-ico">
                      <InfoIcon />
                    </span>
                    <span className="auth-alert-text">{message}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="auth-submit"
                  disabled={loading || lockLeft > 0 || (mode === 'signup' && !termsAccepted)}
                >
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

            <p className="auth-legal">
              Local-first C++ Agent · Metadata-only sync · Encrypted per-account
            </p>
          </div>
        </main>
      </div>

      {resetOpen && (
        <Dialog title="Reset your password" close={() => setResetOpen(false)}
          busy={resetBusy} confirm={requestReset} action="Send reset link">
          <label className="dl-fld">Account email
            <input type="email" className="dl-input" autoComplete="email" required value={email}
              onChange={e => { setEmail(e.target.value); setResetError(''); }} />
          </label>
          {resetError && <p role="alert">{resetError}</p>}
        </Dialog>
      )}
    </div>
  );
}

export function PasswordUpdate({ close, signOutError }) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  async function update() {
    if (busy) return;
    const invalid = validatePassword(password);
    if (invalid || password !== repeat) return setError(invalid || 'Passwords do not match.');
    setBusy(true);
    try {
      const result = await supabase.auth.updateUser({ password });
      if (result.error) throw result.error;
      setDone(true);
    } catch (err) {
      setError(err.message || 'Could not update password. Request another link.');
    } finally {
      setBusy(false);
    }
  }
  return done ? <main className="dl-card" role="status">Password updated. {signOutError}
    <button className="dl-b1" onClick={close}>Return to sign in</button>
  </main> : <Dialog title="Set a new password" close={close} action="Update password" confirm={update} busy={busy}>
    <label className="dl-fld">New password<input className="dl-input" type="password" autoComplete="new-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
    <label className="dl-fld">Confirm password<input className="dl-input" type="password" autoComplete="new-password" required value={repeat} onChange={e => setRepeat(e.target.value)} /></label>
    {(error || signOutError) && <p role="alert">{error || signOutError}</p>}
  </Dialog>;
}
