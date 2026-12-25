import { createElement } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../src/components/AppShell';
import { ThemeToggle } from '../src/components/ThemeToggle';
import { App } from '../src/App';
import { summarizeAgentDevices } from '../src/lib/agent-status';
import {
  ApiError,
  buildRequestUrl,
  createApiClient,
  isApiError,
  type ApiClientOptions,
} from '../src/lib/api-client';
import { ThemeProvider } from '../src/lib/ThemeProvider';
import {
  getPostLoginPath,
  mapAuthError,
  validateLoginForm,
  validateSignUpForm,
} from '../src/lib/login';
import type { SignUpResult } from '../src/lib/auth-context';
import { isNavItemActive, NAV_ITEMS } from '../src/lib/navigation';
import {
  applyTheme,
  LIGHT_THEME_CLASS,
  parseStoredTheme,
  persistTheme,
  readStoredTheme,
  resolveInitialTheme,
  THEME_STORAGE_KEY,
  toggleThemeValue,
} from '../src/lib/theme';
import { getDisplayUser } from '../src/lib/user';
import { api } from '../src/lib/api-client';
import { LoginPage } from '../src/pages/LoginPage';
import type { AgentDevice, ListAgentsResponse } from '../src/types/api';

/* -------------------------------------------------------------------------- */
/* Test harness helpers                                                       */
/* -------------------------------------------------------------------------- */

const authMock = vi.hoisted(() => ({
  value: {
    status: 'unauthenticated' as string,
    session: null as unknown,
    user: null as unknown,
    configured: true,
    notice: null as string | null,
    signIn: vi.fn<(email: string, password: string) => Promise<void>>(),
    signUp: vi.fn<
      (email: string, password: string, fullName?: string) => Promise<SignUpResult>
    >(),
    signOut: vi.fn<() => Promise<void>>(),
    clearNotice: vi.fn<() => void>(),
  },
}));

vi.mock('../src/lib/auth-context', () => ({
  useAuth: () => authMock.value,
}));

type FetchHandler = (url: string, init: RequestInit) => Promise<Response> | Response;

function makeFetch(handler: FetchHandler) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init ?? {}),
  );
}

function clientWith(fetchHandler: FetchHandler, options: Partial<ApiClientOptions> = {}) {
  const fetchMock = makeFetch(fetchHandler);
  const client = createApiClient({
    baseUrl: 'https://api.disklens.test',
    getAccessToken: async () => 'jwt-test-token',
    fetchImpl: fetchMock as unknown as typeof fetch,
    ...options,
  });
  return { client, fetchMock };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeDevice(overrides: Partial<AgentDevice> = {}): AgentDevice {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    installationId: 'install-abc',
    deviceName: 'Studio PC',
    osName: 'Windows 11',
    agentVersion: '1.0.0',
    status: 'online',
    lastSeenAt: '2026-12-25T10:00:00.000Z',
    revokedAt: null,
    ...overrides,
  };
}

function renderLogin(initialEntry = '/login') {
  const view = render(
    createElement(
      ThemeProvider,
      null,
      createElement(
        MemoryRouter,
        { initialEntries: [initialEntry] },
        createElement(
          Routes,
          null,
          createElement(Route, { path: '/login', element: createElement(LoginPage) }),
          createElement(Route, {
            path: '/',
            element: createElement('div', null, 'Dashboard reached'),
          }),
          createElement(Route, {
            path: '/scans',
            element: createElement('div', null, 'Scans reached'),
          }),
        ),
      ),
    ),
  );

  return view;
}

function resetAuthMock() {
  authMock.value.status = 'unauthenticated';
  authMock.value.session = null;
  authMock.value.user = null;
  authMock.value.configured = true;
  authMock.value.notice = null;
  authMock.value.signIn = vi.fn(async () => undefined);
  authMock.value.signUp = vi.fn(async (): Promise<SignUpResult> => ({ status: 'signed-in' }));
  authMock.value.signOut = vi.fn(async () => undefined);
  authMock.value.clearNotice = vi.fn();
}

beforeEach(() => {
  resetAuthMock();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-test-key');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/* -------------------------------------------------------------------------- */
/* API client                                                                 */
/* -------------------------------------------------------------------------- */

describe('api-client', () => {
  it('attaches the Supabase JWT as a Bearer token and parses JSON', async () => {
    const { client, fetchMock } = clientWith(() => jsonResponse({ devices: [] }));

    const result = await client.agents.list();

    expect(result).toEqual({ devices: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Headers;
    expect(url).toBe('https://api.disklens.test/api/agents');
    expect(init.method).toBe('GET');
    expect(headers.get('Authorization')).toBe('Bearer jwt-test-token');
    expect(headers.get('Accept')).toBe('application/json');
  });

  it('omits Authorization when there is no session or auth is disabled', async () => {
    const tokenReader = vi.fn(async () => null);
    const { client, fetchMock } = clientWith(() => jsonResponse({ status: 'ok' }), {
      getAccessToken: tokenReader,
    });

    await client.health();
    await client.agents.list();

    const healthInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const listInit = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect((healthInit.headers as Headers).get('Authorization')).toBeNull();
    expect((listInit.headers as Headers).get('Authorization')).toBeNull();
    // /api/health is public and must not wait on token retrieval.
    expect(tokenReader).toHaveBeenCalledTimes(1);
  });

  it('builds URLs and query strings using page/limit pagination', async () => {
    const { client, fetchMock } = clientWith((url) =>
      url.includes('/results')
        ? jsonResponse({
            job: { id: 'job-1' },
            results: [],
            duplicateGroups: [],
            summary: {
              totalFiles: 0,
              totalDuplicateGroups: 0,
              totalDuplicateFiles: 0,
              reclaimableBytes: 0,
            },
            page: 2,
            limit: 50,
            total: 0,
          })
        : jsonResponse({ jobs: [], page: 2, limit: 20, total: 0 }),
    );

    await client.jobs.list({ page: 2, limit: 20, status: 'running' });
    await client.results.get('job-1', { page: 2, limit: 50, duplicatesOnly: true });
    await client.results.get('job-1', { duplicatesOnly: false });

    const urls = fetchMock.mock.calls.map((call) => call[0] as string);
    expect(urls[0]).toBe('https://api.disklens.test/api/jobs?page=2&limit=20&status=running');
    expect(urls[1]).toBe(
      'https://api.disklens.test/api/jobs/job-1/results?page=2&limit=50&duplicatesOnly=true',
    );
    expect(urls[2]).toBe('https://api.disklens.test/api/jobs/job-1/results?duplicatesOnly=false');

    expect(buildRequestUrl('', '/api/health')).toBe('/api/health');
    expect(buildRequestUrl('https://api.disklens.test/', '/api/jobs/', { page: 1 })).toBe(
      'https://api.disklens.test/api/jobs/?page=1',
    );
    expect(buildRequestUrl('https://api.disklens.test/api', '/api/jobs', { status: undefined })).toBe(
      'https://api.disklens.test/api/jobs',
    );
  });

  it('serializes request bodies as JSON with Content-Type', async () => {
    const { client, fetchMock } = clientWith(() =>
      jsonResponse({ job: { id: 'job-created' } }, 201),
    );

    await client.jobs.create({
      deviceId: '11111111-1111-4111-8111-111111111111',
      scanMode: 'full_scan',
      fullScanApproved: true,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Headers;
    expect(url).toBe('https://api.disklens.test/api/jobs');
    expect(init.method).toBe('POST');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({
      deviceId: '11111111-1111-4111-8111-111111111111',
      scanMode: 'full_scan',
      fullScanApproved: true,
    });
  });

  it('maps the Backend error envelope into ApiError with details', async () => {
    const { client } = clientWith(() =>
      jsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: [{ path: 'fullScanApproved', message: 'Required for a full scan' }],
          },
        },
        400,
      ),
    );

    let caught: unknown;
    try {
      await client.jobs.create({
        deviceId: '11111111-1111-4111-8111-111111111111',
        scanMode: 'full_scan',
      });
    } catch (error) {
      caught = error;
    }

    expect(isApiError(caught)).toBe(true);
    const apiError = caught as ApiError;
    expect(apiError).toBeInstanceOf(ApiError);
    expect(apiError.status).toBe(400);
    expect(apiError.code).toBe('VALIDATION_ERROR');
    expect(apiError.message).toBe('Request validation failed');
    expect(apiError.details).toEqual([
      { path: 'fullScanApproved', message: 'Required for a full scan' },
    ]);
  });

  it('invokes onUnauthorized only for 401 responses and still rejects', async () => {
    const onUnauthorized = vi.fn();
    const { client } = clientWith(
      () =>
        jsonResponse(
          { error: { code: 'unauthorized', message: 'The access token is invalid or expired' } },
          401,
        ),
      { onUnauthorized },
    );

    await expect(client.agents.list()).rejects.toMatchObject({
      status: 401,
      code: 'unauthorized',
      message: 'The access token is invalid or expired',
    });

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    const passedError = onUnauthorized.mock.calls[0]?.[0] as ApiError;
    expect(passedError).toBeInstanceOf(ApiError);
    expect(passedError.status).toBe(401);
  });

  it('handles non-JSON error responses, 204 responses and network failures', async () => {
    const gateway = clientWith(
      () => new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' }),
    );
    await expect(gateway.client.agents.list()).rejects.toMatchObject({
      status: 502,
      code: 'REQUEST_FAILED',
      message: 'Bad Gateway',
    });

    const empty = clientWith(() => new Response(null, { status: 204 }));
    await expect(empty.client.request('/api/agents/jobs/next')).resolves.toBeUndefined();

    const offline = createApiClient({
      baseUrl: 'https://api.disklens.test',
      getAccessToken: async () => 'jwt-test-token',
      fetchImpl: (async () => {
        throw new TypeError('fetch failed');
      }) as unknown as typeof fetch,
    });
    await expect(offline.agents.list()).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('downloads the protected agent binary with filename metadata', async () => {
    const { client, fetchMock } = clientWith(
      () =>
        new Response('agent-bytes', {
          status: 200,
          headers: {
            'Content-Type': 'application/x-msdos-program',
            'Content-Disposition': 'attachment; filename="disklens-agent.exe"',
          },
        }),
    );

    const download = await client.agents.downloadBinary();

    expect(download.filename).toBe('disklens-agent.exe');
    expect(download.blob.size).toBe(11);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.disklens.test/api/agents/download');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer jwt-test-token');
  });
});

/* -------------------------------------------------------------------------- */
/* Theme persistence                                                          */
/* -------------------------------------------------------------------------- */

describe('theme persistence', () => {
  it('applies dark and light-orange classes on the document root', () => {
    const root = document.documentElement;

    applyTheme('light', root);
    expect(root.classList.contains(LIGHT_THEME_CLASS)).toBe(true);
    expect(root.dataset.theme).toBe('light');
    expect(root.style.colorScheme).toBe('light');

    applyTheme('dark', root);
    expect(root.classList.contains(LIGHT_THEME_CLASS)).toBe(false);
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
  });

  it('persists light mode under disklens.theme and reads it back', () => {
    persistTheme('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(readStoredTheme()).toBe('light');
    expect(resolveInitialTheme()).toBe('light');

    persistTheme('dark');
    expect(resolveInitialTheme()).toBe('dark');
  });

  it('falls back to dark for missing or unknown stored values', () => {
    expect(parseStoredTheme(null)).toBeNull();
    expect(parseStoredTheme('sepia')).toBeNull();
    expect(parseStoredTheme('light-orange')).toBe('light');
    expect(resolveInitialTheme()).toBe('dark');
    expect(toggleThemeValue('dark')).toBe('light');
    expect(toggleThemeValue('light')).toBe('dark');
  });

  it('toggles through ThemeToggle and updates storage', () => {
    render(createElement(ThemeProvider, null, createElement(ThemeToggle)));

    const toggle = screen.getByRole('button', { name: 'Switch to light theme' });
    fireEvent.click(toggle);

    expect(document.documentElement.classList.contains(LIGHT_THEME_CLASS)).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(screen.getByRole('button', { name: 'Switch to dark theme' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.classList.contains(LIGHT_THEME_CLASS)).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });
});

/* -------------------------------------------------------------------------- */
/* Login validation and page behavior                                         */
/* -------------------------------------------------------------------------- */

describe('login validation', () => {
  it('rejects missing fields, malformed email and short passwords', () => {
    const empty = validateLoginForm({ email: '', password: '' });
    expect(empty.valid).toBe(false);
    expect(empty.errors.email).toBe('Enter your email address.');
    expect(empty.errors.password).toBe('Enter your password.');
    expect(empty.firstError).toBe('Enter your email address.');

    const malformed = validateLoginForm({ email: 'not-an-email', password: '123' });
    expect(malformed.valid).toBe(false);
    expect(malformed.errors.email).toContain('valid email');
    expect(malformed.errors.password).toContain('at least 6 characters');
  });

  it('normalizes valid email input and accepts a valid form', () => {
    const result = validateLoginForm({ email: '  Huzaifa@Example.com ', password: 'correct-horse' });
    expect(result.valid).toBe(true);
    expect(result.values.email).toBe('huzaifa@example.com');
    expect(result.errors).toEqual({});
    expect(result.firstError).toBeNull();
  });

  it('validates sign-up fields, optional full name, and password confirmation', () => {
    const empty = validateSignUpForm({
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
    });
    expect(empty.valid).toBe(false);
    expect(empty.errors.email).toBe('Enter your email address.');
    expect(empty.errors.password).toBe('Create a password.');
    expect(empty.errors.confirmPassword).toBe('Re-enter your password to confirm it.');
    expect(empty.errors.fullName).toBeUndefined();

    const mismatch = validateSignUpForm({
      fullName: '  Huzaifa Mushtaq ',
      email: '  Huzaifa@Example.com ',
      password: 'secret1',
      confirmPassword: 'secret2',
    });
    expect(mismatch.valid).toBe(false);
    expect(mismatch.errors.confirmPassword).toBe('Passwords do not match.');
    expect(mismatch.values.fullName).toBe('Huzaifa Mushtaq');
    expect(mismatch.values.email).toBe('huzaifa@example.com');

    const short = validateSignUpForm({
      fullName: '',
      email: 'a@b.co',
      password: '123',
      confirmPassword: '123',
    });
    expect(short.errors.password).toContain('at least 6 characters');

    const tooLong = validateSignUpForm({
      fullName: 'x'.repeat(81),
      email: 'a@b.co',
      password: 'secret1',
      confirmPassword: 'secret1',
    });
    expect(tooLong.errors.fullName).toContain('under 80 characters');

    const ok = validateSignUpForm({
      fullName: '',
      email: 'New.User@Example.com',
      password: 'secret1',
      confirmPassword: 'secret1',
    });
    expect(ok.valid).toBe(true);
    expect(ok.values).toEqual({
      fullName: '',
      email: 'new.user@example.com',
      password: 'secret1',
      confirmPassword: 'secret1',
    });
    expect(ok.firstError).toBeNull();
  });

  it('maps common Supabase auth errors to actionable copy', () => {
    expect(mapAuthError({ message: 'Invalid login credentials' })).toContain(
      'does not match our records',
    );
    expect(mapAuthError({ message: 'Email not confirmed' })).toContain('Confirm your email');
    expect(mapAuthError({ status: 429, message: 'Request rate limit reached' })).toContain(
      'Too many sign-in attempts',
    );
    expect(mapAuthError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' })).toContain(
      'Cannot reach the authentication service',
    );
  });

  it('maps sign-up specific Supabase errors with context', () => {
    expect(
      mapAuthError({ code: 'user_already_exists', message: 'User already registered' }, 'signup'),
    ).toContain('already exists');
    expect(
      mapAuthError(
        { code: 'weak_password', message: 'Password should be at least 6 characters.' },
        'signup',
      ),
    ).toContain('stronger password');
    expect(
      mapAuthError(
        { code: 'signup_disabled', message: 'Signups not allowed for this instance' },
        'signup',
      ),
    ).toContain('turned off');
    expect(
      mapAuthError(
        { code: 'over_email_send_rate_limit', message: 'Email rate limit exceeded' },
        'signup',
      ),
    ).toContain('Too many emails');
    expect(mapAuthError({ status: 429, message: 'rate limit' }, 'signup')).toContain(
      'Too many attempts',
    );
    expect(mapAuthError({ code: 'email_not_confirmed', message: 'Email not confirmed' }, 'signin'))
      .toContain('Confirm your email');
    expect(mapAuthError(new Error('Unexpected failure'), 'signup')).toContain(
      'could not create your account',
    );
  });

  it('only allows internal post-login redirects', () => {
    expect(getPostLoginPath({ from: '/compare?left=a' })).toBe('/compare?left=a');
    expect(getPostLoginPath({ from: '//evil.example/phish' })).toBe('/');
    expect(getPostLoginPath({ from: 'https://evil.example' })).toBe('/');
    expect(getPostLoginPath({ from: '/login' })).toBe('/');
    expect(getPostLoginPath(null)).toBe('/');
  });
});

describe('LoginPage', () => {
  it('shows animated error-dot feedback when submitted empty', () => {
    const { container } = renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Enter your email address.');
    expect(alert.querySelector('.login-banner__dots')).not.toBeNull();
    expect(alert.querySelectorAll('.login-banner__dots i')).toHaveLength(3);
    expect(screen.getByLabelText('Email address').getAttribute('aria-invalid')).toBe('true');
    expect(authMock.value.signIn).not.toHaveBeenCalled();
    expect(container.querySelector('#login-email-error')?.textContent).toContain(
      'Enter your email address.',
    );
  });

  it('toggles password visibility with the Show/Hide control', () => {
    renderLogin();
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    expect(password.type).toBe('password');

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password.type).toBe('text');
    expect(screen.getByRole('button', { name: 'Hide password' }).getAttribute('aria-pressed')).toBe(
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(password.type).toBe('password');
  });

  it('signs in with normalized email and lands on the protected destination', async () => {
    renderLogin({ pathname: '/login', state: { from: '/scans' } } as never);

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: '  Huzaifa@Example.com ' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'strong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(authMock.value.signIn).toHaveBeenCalledWith('huzaifa@example.com', 'strong-pass');
    });
    expect(await screen.findByText('Scans reached')).toBeTruthy();
  });

  it('renders mapped auth failures and clears them when the user edits a field', async () => {
    authMock.value.signIn = vi.fn(async () => {
      throw { message: 'Invalid login credentials' };
    });
    renderLogin();

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'user@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'wrong-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('does not match our records');
    expect(alert.querySelector('.login-banner__dots')).not.toBeNull();

    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'better-password' },
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a setup notice and disables the form when Supabase is not configured', () => {
    authMock.value.configured = false;
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');

    renderLogin();
    expect(screen.getByText('Authentication is not configured for this build.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Sign in' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('switches to account creation with the sign-up fields', () => {
    renderLogin();
    expect(screen.getByRole('heading', { name: 'Sign in to your workspace' })).toBeTruthy();
    expect(screen.queryByLabelText('Confirm password')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));

    expect(screen.getByRole('heading', { name: 'Create your DiskLens account' })).toBeTruthy();
    expect(screen.getByLabelText('Full name')).toBeTruthy();
    expect(screen.getByLabelText('Confirm password')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Full name'));

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'kept@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(screen.getByRole('heading', { name: 'Sign in to your workspace' })).toBeTruthy();
    expect((screen.getByLabelText('Email address') as HTMLInputElement).value).toBe(
      'kept@example.com',
    );
    expect(screen.queryByLabelText('Confirm password')).toBeNull();
  });

  it('validates sign-up fields before creating an account', () => {
    renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'secret1' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'secret2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Passwords do not match.');
    expect(alert.querySelector('.login-banner__dots')).not.toBeNull();
    expect(authMock.value.signUp).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Confirm password').getAttribute('aria-invalid')).toBe('true');
  });

  it('creates an account with normalized details and lands on the protected destination', async () => {
    renderLogin({ pathname: '/login', state: { from: '/scans' } } as never);
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));

    fireEvent.change(screen.getByLabelText('Full name'), {
      target: { value: '  Huzaifa Mushtaq ' },
    });
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: '  New.User@Example.com ' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'strong-pass' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'strong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(authMock.value.signUp).toHaveBeenCalledWith(
        'new.user@example.com',
        'strong-pass',
        'Huzaifa Mushtaq',
      );
    });
    expect(await screen.findByText('Scans reached')).toBeTruthy();
  });

  it('asks the user to confirm their email when sign-up returns no session', async () => {
    authMock.value.signUp = vi.fn(
      async (): Promise<SignUpResult> => ({
        status: 'confirmation-required',
        email: 'new@example.com',
      }),
    );
    renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'strong-pass' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'strong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain(
      'Account created. We sent a confirmation link to new@example.com',
    );
    expect(status.querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Sign in to your workspace' })).toBeTruthy();
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('');
    expect(screen.queryByLabelText('Confirm password')).toBeNull();

    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'strong-pass' },
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('guides already-registered users back to sign in', async () => {
    authMock.value.signUp = vi.fn(
      async (): Promise<SignUpResult> => ({
        status: 'already-registered',
        email: 'taken@example.com',
      }),
    );
    renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'taken@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'strong-pass' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'strong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('already exists');
    expect(screen.getByRole('heading', { name: 'Sign in to your workspace' })).toBeTruthy();
    expect((screen.getByLabelText('Email address') as HTMLInputElement).value).toBe(
      'taken@example.com',
    );
  });

  it('shows mapped sign-up failures and keeps the sign-up form open', async () => {
    authMock.value.signUp = vi.fn(async () => {
      throw { code: 'weak_password', message: 'Password should be at least 6 characters.' };
    });
    renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'strong-pass' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'strong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('stronger password');
    expect(screen.getByRole('heading', { name: 'Create your DiskLens account' })).toBeTruthy();
    expect((screen.getByLabelText('Email address') as HTMLInputElement).value).toBe(
      'new@example.com',
    );
  });
});

/* -------------------------------------------------------------------------- */
/* Shared navigation and helpers                                              */
/* -------------------------------------------------------------------------- */

describe('navigation contract', () => {
  it('exposes the six protected routes with exact active matching rules', () => {
    expect(NAV_ITEMS.map((item) => item.to)).toEqual([
      '/',
      '/scans',
      '/duplicates',
      '/history',
      '/compare',
      '/pairing',
    ]);

    const dashboard = NAV_ITEMS[0];
    const scans = NAV_ITEMS[1];
    expect(dashboard && isNavItemActive('/', dashboard)).toBe(true);
    expect(dashboard && isNavItemActive('/scans', dashboard)).toBe(false);
    expect(scans && isNavItemActive('/scans', scans)).toBe(true);
    expect(scans && isNavItemActive('/scans/active', scans)).toBe(true);
    expect(scans && isNavItemActive('/scansx', scans)).toBe(false);
  });
});

describe('agent status and user helpers', () => {
  it('summarizes online, offline and unpaired agent states', () => {
    expect(summarizeAgentDevices([])).toMatchObject({
      connectivity: 'none',
      label: 'No agent paired',
    });
    expect(summarizeAgentDevices([makeDevice({ status: 'offline' })])).toMatchObject({
      connectivity: 'offline',
      label: 'Agent offline',
    });
    expect(summarizeAgentDevices([makeDevice()])).toMatchObject({
      connectivity: 'online',
      label: 'Agent online',
      onlineCount: 1,
    });
    expect(
      summarizeAgentDevices([
        makeDevice({ id: 'revoked', status: 'online', revokedAt: '2026-12-01T00:00:00.000Z' }),
      ]),
    ).toMatchObject({ connectivity: 'none', deviceCount: 0 });
  });

  it('derives avatar initials from profile metadata or email', () => {
    const named = getDisplayUser({
      email: 'hassan@example.com',
      user_metadata: { full_name: 'Hassan Zahid' },
    });
    expect(named).toEqual({ name: 'Hassan Zahid', email: 'hassan@example.com', initials: 'HZ' });

    const fromEmail = getDisplayUser({ email: 'arham.qayyum@example.com' });
    expect(fromEmail.name).toBe('Arham Qayyum');
    expect(fromEmail.initials).toBe('AQ');
    expect(getDisplayUser({}).initials).toBe('DL');
  });
});

/* -------------------------------------------------------------------------- */
/* App shell                                                                  */
/* -------------------------------------------------------------------------- */

describe('AppShell', () => {
  function renderShell(initialEntry = '/scans') {
    function LocationEcho() {
      const location = useLocation();
      return createElement('span', { 'data-testid': 'path' }, location.pathname);
    }

    return render(
      createElement(
        ThemeProvider,
        null,
        createElement(
          MemoryRouter,
          { initialEntries: [initialEntry] },
          createElement(
            Routes,
            null,
            createElement(
              Route,
              { element: createElement(AppShell) },
              createElement(Route, { path: '*', element: createElement(LocationEcho) }),
            ),
          ),
        ),
      ),
    );
  }

  beforeEach(() => {
    authMock.value.status = 'authenticated';
    authMock.value.user = {
      email: 'hassan@example.com',
      user_metadata: { full_name: 'Hassan Zahid' },
    };
    vi.spyOn(api.agents, 'list').mockResolvedValue({
      devices: [makeDevice({ status: 'online', deviceName: 'Studio PC' })],
    } satisfies ListAgentsResponse);
  });

  it('renders six protected routes and highlights the active page', () => {
    renderShell('/scans');
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    const links = within(nav).getAllByRole('link');

    expect(links).toHaveLength(6);
    const scansLink = within(nav).getByRole('link', { name: 'Scans' });
    expect(scansLink.className).toContain('is-active');
    expect(scansLink.querySelector('.shell-nav__glow')).not.toBeNull();
    expect(within(nav).getByRole('link', { name: 'Dashboard' }).className).not.toContain(
      'is-active',
    );
    expect(screen.getByTestId('path').textContent).toBe('/scans');
  });

  it('collapses the sidebar, updates the search, and remembers the preference', () => {
    const { container } = renderShell('/scans');
    const shell = container.querySelector('.shell');
    const collapseButton = screen.getByRole('button', { name: 'Collapse sidebar' });

    expect(shell?.classList.contains('is-collapsed')).toBe(false);
    fireEvent.click(collapseButton);

    expect(shell?.classList.contains('is-collapsed')).toBe(true);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeTruthy();
    expect(window.localStorage.getItem('disklens.sidebar.collapsed')).toBe('true');

    const search = screen.getByRole('searchbox', {
      name: 'Search scans, folders, and files',
    }) as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'render-final' } });
    expect(search.value).toBe('render-final');

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search.value).toBe('');
  });

  it('shows the live Agent pill from GET /api/agents and toggles the theme', async () => {
    renderShell('/scans');

    const pill = await screen.findByRole('link', { name: /Agent online/ });
    expect(pill.className).toContain('shell-agent-pill--online');
    expect(pill.textContent).toContain('Agent online');
    expect(api.agents.list).toHaveBeenCalledTimes(1);

    const themeButton = screen.getByRole('button', { name: 'Switch to light theme' });
    fireEvent.click(themeButton);
    expect(document.documentElement.classList.contains(LIGHT_THEME_CLASS)).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('shows an unavailable pill when the API cannot be reached', async () => {
    vi.mocked(api.agents.list).mockRejectedValue(
      new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the DiskLens API.'),
    );
    renderShell('/scans');

    const pill = await screen.findByRole('link', { name: /Agent status unavailable/ });
    expect(pill.className).toContain('shell-agent-pill--unknown');
    expect(pill.textContent).toContain('Agent status unavailable');
  });

  it('opens the avatar menu and signs out from the menu item', async () => {
    renderShell('/scans');
    const menuButton = screen.getByRole('button', { name: 'Account menu for Hassan Zahid' });
    fireEvent.click(menuButton);

    const menu = screen.getByRole('menu', { name: 'Account' });
    expect(within(menu).getByText('Hassan Zahid')).toBeTruthy();
    expect(within(menu).getByText('hassan@example.com')).toBeTruthy();

    const localAgentItem = within(menu).getByRole('menuitem', { name: 'Local Agent' });
    const signOutItem = within(menu).getByRole('menuitem', { name: 'Sign out' });
    expect(document.activeElement).toBe(localAgentItem);

    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(signOutItem);
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(localAgentItem);
    fireEvent.keyDown(document, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(signOutItem);

    fireEvent.click(signOutItem);
    expect(authMock.value.signOut).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens the mobile drawer, locks page scroll, and closes it with Escape', () => {
    const { container } = renderShell('/scans');
    const openButton = screen.getByRole('button', { name: 'Open navigation' });
    fireEvent.click(openButton);

    const shell = container.querySelector('.shell');
    expect(shell?.classList.contains('is-mobile-open')).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close navigation' }));
    expect(container.querySelector('.shell__scrim')).not.toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(shell?.classList.contains('is-mobile-open')).toBe(false);
    expect(document.body.style.overflow).toBe('');
    expect(container.querySelector('.shell__scrim')).toBeNull();
    expect(document.activeElement).toBe(openButton);
  });
});

/* -------------------------------------------------------------------------- */
/* Route guard                                                                */
/* -------------------------------------------------------------------------- */

describe('protected routing', () => {
  function renderApp(initialEntry: string) {
    return render(
      createElement(
        ThemeProvider,
        null,
        createElement(
          MemoryRouter,
          { initialEntries: [initialEntry] },
          createElement(App),
        ),
      ),
    );
  }

  it('shows a session loading state before gating protected routes', () => {
    authMock.value.status = 'loading';
    renderApp('/');

    expect(screen.getByRole('status').textContent).toContain('Checking your session...');
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull();
  });

  it('redirects unauthenticated visitors from a protected route to /login', () => {
    authMock.value.status = 'unauthenticated';
    renderApp('/scans?mode=folder');

    expect(screen.getByRole('heading', { name: 'Sign in to your workspace' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Scans' })).toBeNull();
  });

  it('renders any protected module inside the shell when authenticated', async () => {
    authMock.value.status = 'authenticated';
    authMock.value.user = {
      email: 'hassan@example.com',
      user_metadata: { full_name: 'Hassan Zahid' },
    };
    vi.spyOn(api.agents, 'list').mockResolvedValue({ devices: [] });

    renderApp('/compare');

    expect(screen.getByRole('heading', { name: 'Compare scans' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeTruthy();
    expect(
      within(screen.getByRole('navigation', { name: 'Main navigation' }))
        .getByRole('link', { name: 'Compare' })
        .className,
    ).toContain('is-active');
    expect(await screen.findByRole('link', { name: /No agent paired/ })).toBeTruthy();
  });
});
