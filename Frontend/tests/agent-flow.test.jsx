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

it('groups failed trash moves under one plain-English explanation', async () => {
  vi.useFakeTimers();
  try {
    api.getTrashRequests.mockReset()
      .mockResolvedValueOnce({ requests: [{ id: 'r', status: 'pending' }] })
      .mockResolvedValue({
        requests: [{
          id: 'r',
          status: 'failed',
          moved_paths: [],
          failed_items: [
            { path: 'C:\\old\\a.dll', reason: 'Path is unsafe or outside allowed roots' },
            { path: 'C:\\old\\b.dll', reason: 'Path is unsafe or outside allowed roots' },
          ],
        }],
      });
    const groups = [{ id: 'g', name: 'copy', paths: ['C:\\old\\a.dll', 'C:\\old\\b.dll'], sizeBytes: 10, copies: 2, reclaimableBytes: 10 }];
    await act(async () => { render(<DuplicatesPage jobId="job" duplicateGroups={groups} reclaimableBytes={10} onRefresh={vi.fn()} />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/No files were moved\. 2 files could not be removed\./);
    expect(alert.textContent).toContain('DiskLens could not access this file\'s folder.');
    expect(alert.textContent).toContain('C:\\old\\a.dll');
    expect(alert.textContent).toContain('C:\\old\\b.dll');
    expect(alert.textContent).not.toMatch(/outside allowed roots|Path is unsafe/i);
  } finally {
    vi.useRealTimers();
  }
});
