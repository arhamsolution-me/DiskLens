import {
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
} from '../components/icons';
import { ThemeToggle } from '../components/ThemeToggle';
import { useAuth } from '../lib/auth-context';
import {
  getPostLoginPath,
  mapAuthError,
  validateLoginForm,
  type LoginFieldErrors,
} from '../lib/login';
import { getSupabaseConfigState } from '../lib/supabase';

interface BannerState {
  message: string;
  kind: 'error' | 'notice';
  key: string | number;
}

interface LoginBannerInput {
  message: string;
  kind: BannerState['kind'];
}

const SAMPLE_USED_PERCENT = 62;

export function LoginPage() {
  const { status, configured, notice, clearNotice, signIn } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const destination = getPostLoginPath(location.state);
  const configState = getSupabaseConfigState();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const bannerCounter = useRef(0);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  if (status === 'authenticated') {
    return <Navigate to={destination} replace />;
  }

  const showBanner = (message: string, kind: LoginBannerInput['kind']) => {
    bannerCounter.current += 1;
    setBanner({ message, kind, key: bannerCounter.current });
  };

  const clearTransientFeedback = () => {
    if (banner) setBanner(null);
    if (notice) clearNotice();
  };

  const handleEmailChange = (event: ChangeEvent<HTMLInputElement>) => {
    setEmail(event.target.value);
    if (fieldErrors.email) setFieldErrors((current) => ({ ...current, email: undefined }));
    clearTransientFeedback();
  };

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    setPassword(event.target.value);
    if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: undefined }));
    clearTransientFeedback();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !configured) return;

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
      showBanner(mapAuthError(error), 'error');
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
          <p className="login__eyebrow">Welcome back</p>
          <h1 className="login__title" id="login-title">
            Sign in to your workspace
          </h1>
          <p className="login__lead">
            Pick up where your last scan left off. Use the email and password tied to your
            DiskLens account.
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
                ) : (
                  <AlertIcon size={18} className="login-banner__icon" />
                )}
                <span>{activeBanner.message}</span>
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
                  autoComplete="current-password"
                  placeholder="Enter your password"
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

            <button
              type="submit"
              className="login-form__submit"
              disabled={!configured || submitting}
            >
              {submitting ? (
                <>
                  <span className="login-form__spinner" aria-hidden="true" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <span>Sign in</span>
                  <ArrowRightIcon size={18} />
                </>
              )}
            </button>
          </form>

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
