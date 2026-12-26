import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App.jsx';
import { api } from '../src/lib/api';
import { supabase } from '../src/lib/supabase';
import { normalizeDuplicateGroups } from '../src/lib/diskStats';

vi.mock('../src/lib/supabase', () => ({
  supabase: { auth: {
    getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    signOut: vi.fn(),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    signInWithPassword: vi.fn(),
  } },
}));
vi.mock('../src/lib/api', () => ({ api: {
  health: async () => ({ status: 'ok' }),
  getJobs: vi.fn().mockResolvedValue({ jobs: [] }),
  getAgents: vi.fn().mockResolvedValue({ devices: [] }),
} }));

describe('DiskLens JSX app', () => {
  it('loads the dashboard after a successful sign-in', async () => {
    const email = 'test@example.com';
    const password = 'example-only';
    supabase.auth.signInWithPassword.mockResolvedValue({ data: { user: { id: 'test-id', email } } });
    supabase.auth.getSession.mockResolvedValueOnce({ data: { session: null } });
    window.history.replaceState(null, '', '/duplicates/old-session');
    render(<App />);
    fireEvent.change(await screen.findByPlaceholderText('you@example.com'), { target: { value: email } });
    const field = screen.getByPlaceholderText('Enter your password');
    fireEvent.change(field, { target: { value: password } });
    fireEvent.submit(field.form);
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({ email, password });
    await waitFor(() => expect(api.getJobs).toHaveBeenCalledWith({ limit: 50 }), { timeout: 4500 });
    expect(api.getAgents).toHaveBeenCalled();
    expect(window.location.pathname).toMatch(/^\/dashboard\//);
    expect(screen.getByText('Compare scans')).toBeTruthy();
  }, 6500);

  it('preserves Scans on refresh but opens Dashboard after sign-out and sign-in', async () => {
    const user = { id: 'test-id', email: 'test@example.com' };
    supabase.auth.getSession.mockResolvedValueOnce({ data: { session: { user } } });
    supabase.auth.signInWithPassword.mockResolvedValue({ data: { user } });
    window.history.replaceState(null, '', '/scans/testid');
    render(<App />);
    await screen.findByRole('heading', { name: 'Scans' });
    expect(window.location.pathname).toBe('/scans/testid');
    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    const email = await screen.findByPlaceholderText('you@example.com', {}, { timeout: 3000 });
    expect(window.location.pathname).toBe('/');
    fireEvent.change(email, { target: { value: user.email } });
    const password = screen.getByPlaceholderText('Enter your password');
    fireEvent.change(password, { target: { value: 'example-only' } });
    fireEvent.submit(password.form);
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard/testid'), { timeout: 3500 });
    expect(screen.queryByRole('heading', { name: 'Scans' })).toBeNull();
  }, 8000);

  it('counts only extra copies as reclaimable disk space', () => {
    const files = ['a', 'b', 'c'].map(path => ({ path, sizeBytes: 6144, sha256: 'same' }));
    files.push({ path: 'other', sizeBytes: 10, sha256: 'other' });
    expect(normalizeDuplicateGroups([], files)).toMatchObject([
      { copies: 3, reclaimableBytes: 12288, paths: ['a', 'b', 'c'] },
    ]);
  });
});
