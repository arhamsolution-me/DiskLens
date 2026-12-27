import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import UploadProgress from '../src/components/UploadProgress';

it('shows acknowledged files, ETA, interrupted and finalizing states', () => {
  const upload = { total: 1000, confirmed: 250, rate: 50, updatedAt: Date.now() };
  const { rerender } = render(<UploadProgress upload={upload} />);
  expect(screen.getByRole('progressbar').value).toBe(250);
  expect(screen.getByText('25%')).toBeTruthy();
  expect(screen.getByText(/15 sec left/)).toBeTruthy();
  rerender(<UploadProgress upload={{ ...upload, retrying: true }} />);
  expect(screen.getByText(/retrying/)).toBeTruthy();
  expect(screen.queryByText(/sec left/)).toBeNull();
  rerender(<UploadProgress upload={{ ...upload, confirmed: 1000 }} />);
  expect(screen.getByText('Finalizing results')).toBeTruthy();
});
