import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { authStorage, setPersistence } from '../src/lib/sessionStorage';
import LoginPage, { PasswordUpdate } from '../src/components/LoginPage';
import FolderTreeTable from '../src/components/FolderTreeTable';
import DuplicatesPage from '../src/pages/DuplicatesPage';
import { supabase } from '../src/lib/supabase';
import { api } from '../src/lib/api';

vi.mock('../src/lib/supabase', () => ({ supabase: { auth: {
  resetPasswordForEmail: vi.fn(), updateUser: vi.fn(),
} } }));
vi.mock('../src/lib/api', () => ({ api: {
  getTrashRequests: async () => ({ requests: [] }), createTrashRequest: vi.fn(),
} }));

beforeEach(() => {
  sessionStorage.clear();
  // jsdom does not implement native dialog methods.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

it('keeps a temporary session and token refresh in the tab only', () => {
  setPersistence(false);
  authStorage.setItem('session', 'initial');
  authStorage.setItem('session', 'refreshed');
  expect(authStorage.getItem('session')).toBe('refreshed');
  expect(localStorage.getItem('session')).toBeNull();
  setPersistence(true);
  authStorage.setItem('session', 'remembered');
  expect(sessionStorage.getItem('session')).toBeNull();
  expect(localStorage.getItem('session')).toBe('remembered');
  authStorage.removeItem('session');
  expect(authStorage.getItem('session')).toBeNull();
});

it('requests reset through Supabase without disclosing account existence', async () => {
  supabase.auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  render(<LoginPage />);
  fireEvent.click(screen.getByText('Forgot password?'));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Account email'), { target: { value: 'user@example.com' } });
  fireEvent.click(dialog.getByText('Send reset link'));
  expect(await screen.findByText(/If this account exists/)).toBeTruthy();
  expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', { redirectTo: location.origin + '/' });
});

it('rejects mismatched reset passwords and submits a matching pair', async () => {
  supabase.auth.updateUser.mockResolvedValue({ error: null });
  render(<PasswordUpdate close={vi.fn()} />);
  const password = 'example-Only-293!';
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: password } });
  const repeat = screen.getByLabelText('Confirm password');
  fireEvent.change(repeat, { target: { value: 'different' } });
  fireEvent.click(screen.getByText('Update password'));
  expect(screen.getByRole('alert').textContent).toMatch(/do not match/);
  expect(supabase.auth.updateUser).not.toHaveBeenCalled();
  fireEvent.change(repeat, { target: { value: password } });
  fireEvent.click(screen.getByText('Update password'));
  expect(await screen.findByText(/Password updated/)).toBeTruthy();
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password });
});

it('cancels a duplicate review without sending a request', () => {
  const groups = [{ id: 'a', name: 'copy', copies: 2, paths: ['/a/copy', '/a/original'], sizeBytes: 10, reclaimableBytes: 10 }];
  render(<DuplicatesPage jobId="job" duplicateGroups={groups} reclaimableBytes={10} />);
  fireEvent.click(screen.getByRole('checkbox', { name: /copy/ }));
  expect(screen.getByRole('checkbox', { name: /original/ }).disabled).toBe(true);
  fireEvent.click(screen.getByText('Review'));
  const review = within(screen.getByRole('dialog'));
  expect(review.getByText('/a/original')).toBeTruthy();
  fireEvent.click(review.getByText('Cancel'));
  expect(api.createTrashRequest).not.toHaveBeenCalled();
});

it('renders a large folder incrementally without hiding the last file', () => {
  const results = Array.from({ length: 105 }, (_, i) => ({ name: i + '.txt', path: '/data/' + i + '.txt', sizeBytes: 200 - i }));
  render(<FolderTreeTable results={results} totalResults={105} job={{ id: 'j', target_path: '/data' }} />);
  expect(screen.queryByText('104.txt')).toBeNull();
  fireEvent.click(screen.getByText(/Show 5 more/));
  expect(screen.getByText('104.txt')).toBeTruthy();
});
