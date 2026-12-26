import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import LocalAgentPage from '../src/pages/LocalAgentPage';
import ScansPage from '../src/pages/ScansPage';
import DuplicatesPage from '../src/pages/DuplicatesPage';
import { api } from '../src/lib/api';

vi.mock('../src/lib/supabase', () => ({ supabase: {} }));
vi.mock('../src/lib/api', () => ({ api: {
  createPairingCode: vi.fn(), getAgents: vi.fn(), createJob: vi.fn(),
  getTrashRequests: vi.fn(), invalidateJobResultsCache: vi.fn(),
} }));

it('starts a five-minute countdown even with a five-hour server clock offset', async () => {
  api.createPairingCode.mockResolvedValue({ code: 'ABC123', expiresAt: new Date(Date.now() + 305 * 60000).toISOString() });
  render(<LocalAgentPage agents={[]} activeDevices={[]} onRefresh={vi.fn()} />);
  fireEvent.click(screen.getByText(/Already installed/));
  expect(await screen.findByText(/Expires in (05:00|04:59)/)).toBeTruthy();
});

it.each(['online', 'offline'])('checks the current %s state before queuing a scan', async status => {
  api.createJob.mockClear().mockResolvedValue({ job: { id: 'job' } });
  api.getAgents.mockResolvedValue({ devices: [{ id: 'pc', status }] });
  render(<ScansPage jobs={[]} activeDevices={[{ id: 'pc', status: 'registered' }]} onRefresh={vi.fn()} />);
  fireEvent.click(screen.getByText('Start scan'));
  if (status === 'offline') {
    expect(await screen.findByText(/Agent is offline/)).toBeTruthy();
    expect(api.createJob).not.toHaveBeenCalled();
  } else {
    await waitFor(() => expect(api.createJob).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 'pc' })));
  }
});

it('keeps duplicate paths disabled until refreshed results arrive', async () => {
  vi.useFakeTimers();
  try {
    const refresh = Promise.withResolvers();
    api.getTrashRequests.mockResolvedValueOnce({ requests: [{ id: 'r', status: 'pending' }] })
      .mockResolvedValue({ requests: [{ id: 'r', status: 'completed', moved_paths: ['copy'] }] });
    const groups = [{ id: 'g', name: 'copy', paths: ['copy', 'original'], sizeBytes: 10, copies: 2, reclaimableBytes: 10 }];
    await act(async () => { render(<DuplicatesPage jobId="job" duplicateGroups={groups} reclaimableBytes={10} onRefresh={() => refresh.promise} />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(api.invalidateJobResultsCache).toHaveBeenCalledWith('job');
    expect(screen.getAllByRole('checkbox').every(box => box.disabled)).toBe(true);
    await act(async () => { refresh.resolve(); });
    expect(screen.getByText(/moved to Recycle Bin/)).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});
