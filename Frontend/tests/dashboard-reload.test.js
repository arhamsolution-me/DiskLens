import { expect, test, vi } from 'vitest';
import { api } from '../src/lib/api';
import { normalizeDuplicateGroups } from '../src/lib/diskStats';

vi.mock('../src/lib/supabase', () => ({ supabase: {} }));

test('reload shares reads and retries only the interrupted chunk', async () => {
  const file = { sizeBytes: 4, sha256: 'abc', path: 'a' };
  const read = vi.spyOn(api, 'getJobResults')
    .mockResolvedValueOnce({ results: [file], nextCursor: 'next' })
    .mockRejectedValueOnce(new TypeError('network'))
    .mockResolvedValueOnce({ results: [{ ...file, path: 'b' }, { path: 'c', sizeBytes: 9 }], nextCursor: null });
  try {
    const [a, b] = await Promise.all([api.getAllJobResults('job'), api.getAllJobResults('job')]);
    expect(a).toBe(b);
    expect(a.results.map(f => f.path)).toEqual(['c', 'a', 'b']);
    expect(normalizeDuplicateGroups([], a.results)[0].paths).toEqual(['a', 'b']);
    expect(read).toHaveBeenCalledTimes(3);
    expect(read.mock.calls[2][1].cursor).toBe('next');
  } finally {
    read.mockRestore();
    api.invalidateJobResultsCache();
  }
});
