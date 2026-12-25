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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD_LENGTH = 6;

export function validateLoginForm(input: LoginFormValues): LoginValidationResult {
  const values: LoginFormValues = {
    email: input.email.trim().toLowerCase(),
    password: input.password,
  };
  const errors: LoginFieldErrors = {};

  if (!values.email) {
    errors.email = 'Enter your email address.';
  } else if (!EMAIL_PATTERN.test(values.email)) {
    errors.email = 'Enter a valid email address, like you@example.com.';
  }

  if (!values.password) {
    errors.password = 'Enter your password.';
  } else if (values.password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  const firstError = errors.email ?? errors.password ?? null;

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
export function mapAuthError(error: unknown): string {
  const candidate = (error ?? {}) as AuthErrorLike;
  const raw = typeof candidate.message === 'string' ? candidate.message : '';
  const message = raw.toLowerCase();
  const code = typeof candidate.code === 'string' ? candidate.code.toLowerCase() : '';
  const status = typeof candidate.status === 'number' ? candidate.status : 0;

  if (
    code === 'invalid_credentials' ||
    message.includes('invalid login credentials') ||
    message.includes('invalid_grant')
  ) {
    return 'That email and password combination does not match our records.';
  }

  if (message.includes('email not confirmed')) {
    return 'Confirm your email address, then sign in again.';
  }

  if (
    code.startsWith('over_') ||
    status === 429 ||
    message.includes('rate limit') ||
    message.includes('too many')
  ) {
    return 'Too many sign-in attempts. Wait a minute and try again.';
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

  return 'We could not sign you in. Check your details and try again.';
}
