export type AuthMode = 'signin' | 'signup';

export interface LoginFormValues {
  email: string;
  password: string;
}

export interface LoginFieldErrors {
  email?: string;
  password?: string;
}

export interface LoginValidationResult {
  valid: boolean;
  values: LoginFormValues;
  errors: LoginFieldErrors;
  firstError: string | null;
}

export interface SignUpFormValues {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface SignUpFieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export interface SignUpValidationResult {
  valid: boolean;
  values: SignUpFormValues;
  errors: SignUpFieldErrors;
  firstError: string | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD_LENGTH = 6;
const MAX_FULL_NAME_LENGTH = 80;

function normalizeEmail(rawEmail: string, errors: { email?: string }): string {
  const email = rawEmail.trim().toLowerCase();

  if (!email) {
    errors.email = 'Enter your email address.';
  } else if (!EMAIL_PATTERN.test(email)) {
    errors.email = 'Enter a valid email address, like you@example.com.';
  }

  return email;
}

function validatePassword(
  password: string,
  errors: { password?: string },
  emptyMessage: string,
): void {
  if (!password) {
    errors.password = emptyMessage;
  } else if (password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
}

export function validateLoginForm(input: LoginFormValues): LoginValidationResult {
  const errors: LoginFieldErrors = {};

  const values: LoginFormValues = {
    email: normalizeEmail(input.email, errors),
    password: input.password,
  };

  validatePassword(values.password, errors, 'Enter your password.');

  const firstError = errors.email ?? errors.password ?? null;

  return {
    valid: firstError === null,
    values,
    errors,
    firstError,
  };
}

export function validateSignUpForm(input: SignUpFormValues): SignUpValidationResult {
  const errors: SignUpFieldErrors = {};

  const values: SignUpFormValues = {
    fullName: input.fullName.trim(),
    email: normalizeEmail(input.email, errors),
    password: input.password,
    confirmPassword: input.confirmPassword,
  };

  if (values.fullName.length > MAX_FULL_NAME_LENGTH) {
    errors.fullName = `Keep your name under ${MAX_FULL_NAME_LENGTH} characters.`;
  }

  validatePassword(values.password, errors, 'Create a password.');

  if (!values.confirmPassword) {
    errors.confirmPassword = 'Re-enter your password to confirm it.';
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  const firstError =
    errors.fullName ?? errors.email ?? errors.password ?? errors.confirmPassword ?? null;

  return {
    valid: firstError === null,
    values,
    errors,
    firstError,
  };
}

interface AuthErrorLike {
  message?: string;
  code?: string;
  status?: number;
  name?: string;
}

/**
 * Reads the protected destination stored by RequireAuth. Only same-app paths
 * are allowed, so crafted location state cannot redirect off-site.
 */
export function getPostLoginPath(state: unknown): string {
  if (state && typeof state === 'object' && 'from' in state) {
    const from = (state as { from?: unknown }).from;
    if (
      typeof from === 'string' &&
      from.startsWith('/') &&
      !from.startsWith('//') &&
      from !== '/login' &&
      !from.startsWith('/login?') &&
      !from.startsWith('/login#')
    ) {
      return from;
    }
  }
  return '/';
}

/**
 * Converts Supabase Auth errors into copy a person can act on, without leaking
 * implementation details such as raw API responses.
 */
export function mapAuthError(error: unknown, mode: AuthMode = 'signin'): string {
  const candidate = (error ?? {}) as AuthErrorLike;
  const raw = typeof candidate.message === 'string' ? candidate.message : '';
  const message = raw.toLowerCase();
  const code = typeof candidate.code === 'string' ? candidate.code.toLowerCase() : '';
  const status = typeof candidate.status === 'number' ? candidate.status : 0;
  const isSignUp = mode === 'signup';

  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    message.includes('already registered') ||
    message.includes('already been registered')
  ) {
    return 'An account with this email already exists. Sign in instead.';
  }

  if (
    code === 'signup_disabled' ||
    message.includes('signups not allowed') ||
    message.includes('signup is disabled') ||
    message.includes('signups are disabled')
  ) {
    return 'New sign-ups are turned off for this project. Ask the project owner to enable email sign-ups.';
  }

  if (
    code === 'weak_password' ||
    message.includes('password should be at least') ||
    message.includes('password is too weak') ||
    message.includes('weak password')
  ) {
    return `Use a stronger password with at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  if (
    code === 'invalid_credentials' ||
    message.includes('invalid login credentials') ||
    message.includes('invalid_grant')
  ) {
    return 'That email and password combination does not match our records.';
  }

  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'Confirm your email address, then sign in again.';
  }

  if (
    code === 'email_address_invalid' ||
    message.includes('unable to validate email address')
  ) {
    return 'Enter a valid email address, like you@example.com.';
  }

  if (
    code === 'over_email_send_rate_limit' ||
    message.includes('email rate limit') ||
    message.includes('email sending rate limit')
  ) {
    return 'Too many emails requested. Wait a minute and try again.';
  }

  if (
    code.startsWith('over_') ||
    status === 429 ||
    message.includes('rate limit') ||
    message.includes('too many')
  ) {
    return isSignUp
      ? 'Too many attempts. Wait a minute and try again.'
      : 'Too many sign-in attempts. Wait a minute and try again.';
  }

  if (
    candidate.name === 'AuthRetryableFetchError' ||
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('fetch failed')
  ) {
    return 'Cannot reach the authentication service. Check your connection and try again.';
  }

  if (message.includes('supabase auth is not configured')) {
    return 'Authentication is not configured for this build. Add the Supabase URL and anon key, then restart.';
  }

  return isSignUp
    ? 'We could not create your account. Check your details and try again.'
    : 'We could not sign you in. Check your details and try again.';
}
