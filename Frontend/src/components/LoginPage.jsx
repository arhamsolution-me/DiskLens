import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { supabase } from '../lib/supabase';
import { DiskLensLogo, ThemeSwitch } from './Icons';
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

function CpuIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
      <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
    </svg>
  );
}

function MetaIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      <line x1="9" y1="7" x2="15" y2="7" />
      <line x1="9" y1="11" x2="13" y2="11" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function HeroGraphic() {
  return (
    <div className="auth-hero" aria-hidden="true">
      <svg viewBox="0 0 360 360" fill="none">
        <defs>
          <linearGradient id="dl-sweep-grad" x1="0" y1="0" x2="360" y2="360" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#F97316" stopOpacity="0" />
            <stop offset="0.5" stopColor="#FB923C" />
            <stop offset="1" stopColor="#F97316" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="dl-lens-glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#F97316" stopOpacity="0.32" />
            <stop offset="1" stopColor="#F97316" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="180" cy="180" r="150" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
        <circle cx="180" cy="180" r="140" stroke="rgba(148,163,184,0.22)" strokeWidth="1.5" />
        <circle cx="180" cy="180" r="96" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
        <circle cx="180" cy="180" r="84" stroke="rgba(249,115,22,0.28)" strokeWidth="1.5" strokeDasharray="3 9" strokeLinecap="round" />

        <g className="auth-sweep">
          <circle
            cx="180"
            cy="180"
            r="112"
            stroke="url(#dl-sweep-grad)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray="90 613"
          />
          <circle cx="180" cy="68" r="9" fill="#F97316" opacity="0.25" />
          <circle cx="180" cy="68" r="4.5" fill="#FB923C" />
        </g>

        <circle className="auth-pulse" cx="180" cy="180" r="78" fill="url(#dl-lens-glow)" />

        <circle cx="180" cy="180" r="64" fill="rgba(249,115,22,0.08)" stroke="#F97316" strokeWidth="3" />
        <circle cx="180" cy="180" r="52" fill="#101A2E" stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
        <g transform="translate(180 180) scale(3) translate(-18 -18)">
          <circle cx="16.5" cy="16.5" r="8.5" fill="none" stroke="rgba(249,115,22,0.45)" strokeWidth="2.1" />
          <path d="M16.5 8A8.5 8.5 0 0 1 25 16.5" fill="none" stroke="#FB923C" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="16.5" cy="16.5" r="3" fill="#FDBA74" />
          <path d="M22.5 22.5L27.5 27.5" stroke="#FB923C" strokeWidth="2.6" strokeLinecap="round" />
        </g>
      </svg>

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
      <div className="auth-chip auth-chip--png">
        <span className="auth-chip-ic">PNG</span>
        <span>
          logo-final.png
          <small>12 KB</small>
        </span>
      </div>
      <div className="auth-chip auth-chip--iso">
        <span className="auth-chip-ic">ISO</span>
        <span>
          ubuntu.iso
          <small>4.1 GB</small>
        </span>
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

export default function LoginPage({ onSuccess, dark, onToggleTheme }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [capsOn, setCapsOn] = useState(false);
  const [capsOnConfirm, setCapsOnConfirm] = useState(false);
  const [success, setSuccess] = useState(false);
  const successTimer = useRef(null);
  const [cardAnim, setCardAnim] = useState(null);
  const flipTimer = useRef(null);
  const sweepTimer = useRef(null);
  const cardRef = useRef(null);

  useEffect(
    () => () => {
      clearTimeout(successTimer.current);
      clearTimeout(flipTimer.current);
      clearTimeout(sweepTimer.current);
    },
    []
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [failCount, setFailCount] = useState(0);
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
    if (loading || lockLeft > 0) return;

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
      return;
    }

    setFieldErrors({});
    setEmail(normalizedEmail);
    setLoading(true);
    try {
      if (mode === 'login') {
        const { data, error: err } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (err) throw err;
        setFailCount(0);
        setSuccess(true);
        successTimer.current = setTimeout(() => onSuccess?.(data.user), 1800);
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
          setSuccess(true);
          successTimer.current = setTimeout(() => onSuccess?.(data.user), 1800);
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
    setError('');
    setMessage('');
    setFieldErrors({});
    setPassword('');
    setConfirmPass('');
    setCapsOn(false);
    setCapsOnConfirm(false);
  }

  function switchMode(nextMode) {
    if (nextMode === mode || cardAnim) return;
    const dir = nextMode === 'signup' ? 'fwd' : 'back';
    clearTimeout(flipTimer.current);
    clearTimeout(sweepTimer.current);

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      applyMode(nextMode);
      return;
    }

    const card = cardRef.current;
    const h0 = card ? card.offsetHeight : 0;
    if (card) {
      card.style.height = `${h0}px`;
      card.style.overflow = 'hidden';
    }
    setCardAnim(`exit-${dir}`);

    flipTimer.current = setTimeout(() => {
      flushSync(() => {
        applyMode(nextMode);
        setCardAnim(`enter-${dir}`);
      });
      if (card) {
        card.style.height = 'auto';
        const h1 = card.offsetHeight;
        card.style.height = `${h0}px`;
        void card.offsetHeight;
        card.style.transition =
          'height 320ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 260ms ease';
        card.style.height = `${h1}px`;
        sweepTimer.current = setTimeout(() => {
          card.style.transition = '';
          card.style.height = '';
          card.style.overflow = '';
          setCardAnim(null);
        }, 340);
      } else {
        setCardAnim(null);
      }
    }, 200);
  }

  function handleCapsKey(e, setter) {
    if (typeof e.getModifierState === 'function') {
      setter(e.getModifierState('CapsLock'));
    }
  }

  const strength = passwordStrength(password);

  return (
    <div className="auth-page">
      <div className="auth-shell">
        <aside className="auth-brand">
          <div className="auth-brand-bg" aria-hidden="true" />

          <header className="auth-brand-head">
            <DiskLensLogo size={32} id="dlAuthBrandLogo" />
            <span className="auth-brand-name">DiskLens</span>
          </header>

          <div className="auth-brand-body">
            <h1 className="auth-brand-title">
              See what&apos;s really
              <br />
              on your <span className="auth-accent-word">disk.</span>
            </h1>
            <p className="auth-brand-sub">
              Scan locally, find duplicates, and reclaim space — without your files ever leaving your
              computer.
            </p>
            <HeroGraphic />
            <div className="auth-feats">
              <div className="auth-feat">
                <span className="auth-feat-ic">
                  <CpuIcon />
                </span>
                <strong>Local-first C++ Agent</strong>
                <span>Scans run on your own machine.</span>
              </div>
              <div className="auth-feat">
                <span className="auth-feat-ic">
                  <MetaIcon />
                </span>
                <strong>Metadata-only sync</strong>
                <span>Only file metadata leaves your device.</span>
              </div>
              <div className="auth-feat">
                <span className="auth-feat-ic">
                  <ShieldIcon />
                </span>
                <strong>Encrypted per-account</strong>
                <span>Every account stays fully isolated.</span>
              </div>
            </div>
          </div>

          <footer className="auth-brand-foot">DiskLens · Storage Analytics &amp; Deduplication</footer>
        </aside>

        <main className="auth-main">
          <div className="auth-main-top">
            <span className="auth-mobile-brand">
              <span className="auth-mobile-brand-icon">
                <DiskLensLogo size={26} id="dlAuthMobileLogo" />
              </span>
              DiskLens
            </span>
            <ThemeSwitch dark={dark} onToggle={onToggleTheme} />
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

            <div ref={cardRef} className={`auth-card${cardAnim ? ` anim-${cardAnim}` : ''}`}>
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

              <form className="auth-form" key={mode} onSubmit={handleSubmit} noValidate>
                {mode === 'signup' && (
                  <div className="auth-field">
                    <label htmlFor="dl-name">Full name</label>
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
                        placeholder="Your full name"
                      />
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
                  <label htmlFor="dl-email">Email</label>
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
                      placeholder="you@example.com"
                    />
                  </div>
                  {fieldErrors.email && (
                    <span className="auth-field-err" role="alert">
                      <AlertIcon size={12} />
                      {fieldErrors.email}
                    </span>
                  )}
                </div>

                <div className="auth-field">
                  <div className="auth-field-row">
                    <label htmlFor="dl-password">
                      {mode === 'signup' ? 'Choose password' : 'Password'}
                    </label>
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
                      placeholder={mode === 'signup' ? 'Create a password' : 'Enter your password'}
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
                    <label htmlFor="dl-confirm">Confirm password</label>
                    <div className={`auth-input-wrap${fieldErrors.confirmPass ? ' auth-input-wrap--invalid' : ''}`}>
                      <span className="auth-input-icon">
                        <LockIcon />
                      </span>
                      <input
                        id="dl-confirm"
                        className={`auth-input auth-input--password${capsOnConfirm ? ' auth-input--caps' : ''}`}
                        type={showPass ? 'text' : 'password'}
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
                        placeholder="Re-enter your password"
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

      {success && (
        <div className="auth-success" role="status" aria-live="assertive">
          <svg className="auth-success-check" viewBox="0 0 52 52" aria-hidden="true">
            <circle className="auth-success-circle" cx="26" cy="26" r="24" />
            <path className="auth-success-tick" d="M14 27l8 8 16-16" />
          </svg>
          <p className="auth-success-text">
            {mode === 'login' ? 'Welcome back!' : 'Account created!'}
          </p>
          <p className="auth-success-sub">Taking you to your dashboard…</p>
        </div>
      )}
    </div>
  );
}
