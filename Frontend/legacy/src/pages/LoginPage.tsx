import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertIcon,
  ArrowRightIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  LogoMark,
  MailIcon,
  ShieldIcon,
  UserIcon,
} from '../components/icons';
import { ThemeToggle } from '../components/ThemeToggle';
import { useAuth } from '../lib/auth-context';
import {
  getPostLoginPath,
  mapAuthError,
  validateLoginForm,
  validateSignUpForm,
  type AuthMode,
} from '../lib/login';
import { getSupabaseConfigState } from '../lib/supabase';

interface BannerState {
  message: string;
  kind: 'error' | 'notice' | 'success';
  key: string | number;
}

interface LoginBannerInput {
  message: string;
  kind: BannerState['kind'];
}

interface FormFieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

const SAMPLE_USED_PERCENT = 62;

export function LoginPage() {
  const { status, configured, notice, clearNotice, signIn, signUp } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const destination = getPostLoginPath(location.state);
  const configState = getSupabaseConfigState();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const bannerCounter = useRef(0);
  const fullNameInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const confirmPasswordInputRef = useRef<HTMLInputElement>(null);
  const previousModeRef = useRef<AuthMode | null>(null);

  useEffect(() => {
    const previousMode = previousModeRef.current;
    previousModeRef.current = mode;
    if (previousMode === null || previousMode === mode) return;

    if (mode === 'signup') {
      fullNameInputRef.current?.focus();
    } else if (email.trim()) {
      passwordInputRef.current?.focus();
    } else {
      emailInputRef.current?.focus();
    }
  }, [email, mode]);

  if (status === 'authenticated') {
    return <Navigate to={destination} replace />;
  }

  const isSignUp = mode === 'signup';

  const showBanner = (message: string, kind: LoginBannerInput['kind']) => {
    bannerCounter.current += 1;
    setBanner({ message, kind, key: bannerCounter.current });
  };

  const clearTransientFeedback = () => {
    if (banner) setBanner(null);
    if (notice) clearNotice();
  };

  const switchMode = (nextMode: AuthMode) => {
    if (submitting || nextMode === mode) return;
    setMode(nextMode);
    setFieldErrors({});
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    clearTransientFeedback();
  };

  const handleFullNameChange = (event: ChangeEvent<HTMLInputElement>) => {
    setFullName(event.target.value);
    if (fieldErrors.fullName) {
      setFieldErrors((current) => ({ ...current, fullName: undefined }));
    }
    clearTransientFeedback();
  };

  const handleEmailChange = (event: ChangeEvent<HTMLInputElement>) => {
    setEmail(event.target.value);
    if (fieldErrors.email) {
      setFieldErrors((current) => ({ ...current, email: undefined }));
    }
    clearTransientFeedback();
  };

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    setPassword(event.target.value);
    if (fieldErrors.password || fieldErrors.confirmPassword) {
      setFieldErrors((current) => ({
        ...current,
        password: undefined,
        confirmPassword: undefined,
      }));
    }
    clearTransientFeedback();
  };

  const handleConfirmPasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    setConfirmPassword(event.target.value);
    if (fieldErrors.confirmPassword) {
      setFieldErrors((current) => ({ ...current, confirmPassword: undefined }));
    }
    clearTransientFeedback();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !configured) return;

    if (!isSignUp) {
      const validation = validateLoginForm({ email, password });
      setFieldErrors(validation.errors);

      if (!validation.valid) {
        showBanner(validation.firstError ?? 'Check your email and password.', 'error');
        if (validation.errors.email) {
          emailInputRef.current?.focus();
        } else {
          passwordInputRef.current?.focus();
        }
        return;
      }

      setSubmitting(true);
      setBanner(null);
      clearNotice();

      try {
        await signIn(validation.values.email, validation.values.password);
        navigate(destination, { replace: true });
      } catch (error) {
        setSubmitting(false);
        showBanner(mapAuthError(error, 'signin'), 'error');
        passwordInputRef.current?.focus();
      }
      return;
    }

    const validation = validateSignUpForm({
      fullName,
      email,
      password,
      confirmPassword,
    });
    setFieldErrors(validation.errors);

    if (!validation.valid) {
      showBanner(
        validation.firstError ?? 'Check the highlighted fields and try again.',
        'error',
      );
      if (validation.errors.fullName) {
        fullNameInputRef.current?.focus();
      } else if (validation.errors.email) {
        emailInputRef.current?.focus();
      } else if (validation.errors.password) {
        passwordInputRef.current?.focus();
      } else {
        confirmPasswordInputRef.current?.focus();
      }
      return;
    }

    setSubmitting(true);
    setBanner(null);
    clearNotice();

    try {
      const result = await signUp(
        validation.values.email,
        validation.values.password,
        validation.values.fullName || undefined,
      );

      if (result.status === 'signed-in') {
        navigate(destination, { replace: true });
        return;
      }

      setSubmitting(false);
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setFieldErrors({});
      setMode('signin');

      if (result.status === 'already-registered') {
        showBanner('An account with this email already exists. Sign in instead.', 'error');
      } else {
        showBanner(
          `Account created. We sent a confirmation link to ${result.email}. Confirm your email, then sign in.`,
          'success',
        );
      }
    } catch (error) {
      setSubmitting(false);
      showBanner(mapAuthError(error, 'signup'), 'error');
      passwordInputRef.current?.focus();
    }
  };

  const activeBanner: BannerState | null =
    banner ??
    (notice ? { message: notice, kind: 'notice', key: `notice:${notice}` } : null);

  return (
    <div className="login">
      <header className="login__header">
        <div className="login__brand" aria-label="DiskLens">
          <LogoMark size={34} />
          <span className="login__brand-name">DiskLens</span>
        </div>
        <ThemeToggle />
      </header>

      <main className="login__main">
        <section className="login__form-col" aria-labelledby="login-title">
          <p className="login__eyebrow">{isSignUp ? 'Get started' : 'Welcome back'}</p>
          <h1 className="login__title" id="login-title">
            {isSignUp ? 'Create your DiskLens account' : 'Sign in to your workspace'}
          </h1>
          <p className="login__lead">
            {isSignUp
              ? 'One account keeps your scans, duplicate reviews, and paired devices together. It takes less than a minute.'
              : 'Pick up where your last scan left off. Use the email and password tied to your DiskLens account.'}
          </p>

          {!configured && (
            <div className="login__config" role="status">
              <span className="login__config-icon" aria-hidden="true">
                <AlertIcon size={19} />
              </span>
              <div>
                <strong>Authentication is not configured for this build.</strong>
                <p>
                  {configState.invalidUrl
                    ? 'VITE_SUPABASE_URL is not a valid http(s) URL.'
                    : `Add ${configState.missing.join(' and ')} to Frontend/.env, then restart the dev server.`}
                </p>
              </div>
            </div>
          )}

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            {activeBanner && (
              <div
                key={activeBanner.key}
                className={`login-banner login-banner--${activeBanner.kind}`}
                role={activeBanner.kind === 'error' ? 'alert' : 'status'}
              >
                {activeBanner.kind === 'error' ? (
                  <span className="login-banner__dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : activeBanner.kind === 'success' ? (
                  <CheckIcon size={18} className="login-banner__icon" />
                ) : (
                  <AlertIcon size={18} className="login-banner__icon" />
                )}
                <span>{activeBanner.message}</span>
              </div>
            )}

            {isSignUp && (
              <div className="login-field">
                <div className="login-field__label-row">
                  <label htmlFor="login-fullname">Full name</label>
                  <span className="login-field__hint">Optional</span>
                </div>
                <div
                  className={`login-field__control${fieldErrors.fullName ? ' has-error' : ''}`}
                >
                  <UserIcon size={18} className="login-field__icon" />
                  <input
                    ref={fullNameInputRef}
                    id="login-fullname"
                    name="name"
                    type="text"
                    autoComplete="name"
                    placeholder="Your full name"
                    value={fullName}
                    onChange={handleFullNameChange}
                    disabled={!configured || submitting}
                    aria-invalid={fieldErrors.fullName ? true : undefined}
                    aria-describedby={fieldErrors.fullName ? 'login-fullname-error' : undefined}
                  />
                </div>
                {fieldErrors.fullName && (
                  <p className="login-field__error" id="login-fullname-error">
                    {fieldErrors.fullName}
                  </p>
                )}
              </div>
            )}

            <div className="login-field">
              <label htmlFor="login-email">Email address</label>
              <div
                className={`login-field__control${fieldErrors.email ? ' has-error' : ''}`}
              >
                <MailIcon size={18} className="login-field__icon" />
                <input
                  ref={emailInputRef}
                  id="login-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={handleEmailChange}
                  disabled={!configured || submitting}
                  aria-invalid={fieldErrors.email ? true : undefined}
                  aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
                  autoFocus
                />
              </div>
              {fieldErrors.email && (
                <p className="login-field__error" id="login-email-error">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div className="login-field">
              <div className="login-field__label-row">
                <label htmlFor="login-password">Password</label>
                <span className="login-field__hint">At least 6 characters</span>
              </div>
              <div
                className={`login-field__control has-action${fieldErrors.password ? ' has-error' : ''}`}
              >
                <LockIcon size={18} className="login-field__icon" />
                <input
                  ref={passwordInputRef}
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                  placeholder={isSignUp ? 'Create a password' : 'Enter your password'}
                  value={password}
                  onChange={handlePasswordChange}
                  disabled={!configured || submitting}
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
                />
                <button
                  type="button"
                  className="login-field__toggle"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
                </button>
              </div>
              {fieldErrors.password && (
                <p className="login-field__error" id="login-password-error">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            {isSignUp && (
              <div className="login-field">
                <label htmlFor="login-confirm-password">Confirm password</label>
                <div
                  className={`login-field__control${fieldErrors.confirmPassword ? ' has-error' : ''}`}
                >
                  <LockIcon size={18} className="login-field__icon" />
                  <input
                    ref={confirmPasswordInputRef}
                    id="login-confirm-password"
                    name="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    value={confirmPassword}
                    onChange={handleConfirmPasswordChange}
                    disabled={!configured || submitting}
                    aria-invalid={fieldErrors.confirmPassword ? true : undefined}
                    aria-describedby={
                      fieldErrors.confirmPassword ? 'login-confirm-password-error' : undefined
                    }
                  />
                </div>
                {fieldErrors.confirmPassword && (
                  <p className="login-field__error" id="login-confirm-password-error">
                    {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              className="login-form__submit"
              disabled={!configured || submitting}
            >
              {submitting ? (
                <>
                  <span className="login-form__spinner" aria-hidden="true" />
                  <span>{isSignUp ? 'Creating account...' : 'Signing in...'}</span>
                </>
              ) : (
                <>
                  <span>{isSignUp ? 'Create account' : 'Sign in'}</span>
                  <ArrowRightIcon size={18} />
                </>
              )}
            </button>
          </form>

          <p className="login__switch">
            <span>{isSignUp ? 'Already have an account?' : 'New to DiskLens?'}</span>{' '}
            <button
              type="button"
              className="login__switch-button"
              onClick={() => switchMode(isSignUp ? 'signin' : 'signup')}
              disabled={submitting}
            >
              {isSignUp ? 'Sign in' : 'Create an account'}
            </button>
          </p>

          <p className="login__trust">
            <ShieldIcon size={16} />
            <span>Metadata only. Your file contents never leave your computer.</span>
          </p>
        </section>

        <aside className="login__showcase" aria-label="Sample DiskLens scan preview">
          <div className="showcase__topline">
            <span className="showcase__tag">Sample scan</span>
            <span className="showcase__device">Workstation / 128 GB drive</span>
          </div>

          <h2 className="showcase__title">Know what is worth keeping.</h2>
          <p className="showcase__copy">
            DiskLens reads file metadata only, groups identical copies, and moves extras to
            Trash. Nothing is deleted behind your back.
          </p>

          <div className="showcase__preview">
            <div className="showcase-ring" aria-hidden="true">
              <svg viewBox="0 0 120 120" className="showcase-ring__svg">
                <circle
                  cx="60"
                  cy="60"
                  r="46"
                  fill="none"
                  stroke="rgba(148, 163, 184, 0.22)"
                  strokeWidth="10"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="46"
                  fill="none"
                  stroke="#F97316"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={`${(2 * Math.PI * 46 * SAMPLE_USED_PERCENT) / 100} ${2 * Math.PI * 46}`}
                  transform="rotate(-90 60 60)"
                />
              </svg>
              <div className="showcase-ring__label">
                <strong>{SAMPLE_USED_PERCENT}%</strong>
                <span>used</span>
              </div>
            </div>

            <dl className="showcase__stats">
              <div>
                <dt>Used</dt>
                <dd>79.4 GB</dd>
              </div>
              <div>
                <dt>Free</dt>
                <dd>48.6 GB</dd>
              </div>
              <div className="showcase__stats-highlight">
                <dt>Reclaimable</dt>
                <dd>4.8 GB</dd>
              </div>
            </dl>
          </div>

          <div className="showcase__group">
            <div className="showcase__group-head">
              <span className="showcase__file">render-final.mp4</span>
              <span className="showcase__group-meta">2 copies / 1.4 GB each</span>
            </div>
            <ul className="showcase__copies">
              <li>
                <span className="showcase__path">Work/launch/render-final.mp4</span>
                <span className="showcase__decision showcase__decision--keep">
                  <CheckIcon size={13} />
                  Keep
                </span>
              </li>
              <li>
                <span className="showcase__path">Downloads/render-final (1).mp4</span>
                <span className="showcase__decision showcase__decision--trash">
                  Move to Trash
                </span>
              </li>
            </ul>
          </div>

          <ol className="showcase__steps">
            <li>
              <span>01</span>
              Scan locally
            </li>
            <li>
              <span>02</span>
              Review copies
            </li>
            <li>
              <span>03</span>
              Trash extras safely
            </li>
          </ol>
        </aside>
      </main>

      <footer className="login__footer">
        <span>DiskLens 1.0</span>
        <span aria-hidden="true">/</span>
        <span>Local-first disk analysis</span>
      </footer>
    </div>
  );
}
