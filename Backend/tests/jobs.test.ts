import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createJobSchema, toAgentJobPayload } from '../src/modules/jobs/job.schemas';
import { JobService, JobServiceError, SupabaseLikeClient } from '../src/modules/jobs/job.service';

function createMockDb(options: {
  device?: { id: string; user_id: string; revoked_at: string | null } | null;
  queuedJobs?: any[];
}): SupabaseLikeClient {
  const jobs = [...(options.queuedJobs ?? [])];

  return {
    from(table: string) {
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: options.device ?? null, error: null }),
            }),
          }),
        };
      }

      if (table === 'scan_jobs') {
        return {
          insert: (row: any) => ({
            select: () => ({
              single: async () => ({
                data: {
                  id: 'job-1',
                  ...row,
                  progress: 0,
                  files_scanned: 0,
                  bytes_scanned: 0,
                  lease_until: null,
                  created_at: new Date().toISOString(),
                  started_at: null,
                  completed_at: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    },
    async rpc(fn: string, params: Record<string, unknown>) {
      if (fn !== 'claim_next_scan_job') {
        throw new Error(`Unexpected rpc: ${fn}`);
      }
      const idx = jobs.findIndex(
        (j) => j.device_id === params.p_device_id && j.status === 'queued'
      );
      if (idx === -1) {
        return { data: [], error: null };
      }
      jobs[idx] = { ...jobs[idx], status: 'claimed' };
      return { data: [jobs[idx]], error: null };
    },
  };
}

describe('Job Schemas & Service (Developer 3)', () => {
  it('rejects invalid scan modes', () => {
    const parsed = createJobSchema.safeParse({
      deviceId: '11111111-1111-4111-8111-111111111111',
      scanMode: 'invalid_mode',
      targetPath: 'C:\\Users',
    });
    assert.equal(parsed.success, false);
  });

  it('requires fullScanApproved=true when scanMode is full', () => {
    const withoutApproval = createJobSchema.safeParse({
      deviceId: '11111111-1111-4111-8111-111111111111',
      scanMode: 'full',
      targetPath: 'C:\\',
      fullScanApproved: false,
    });
    assert.equal(withoutApproval.success, false);

    const withApproval = createJobSchema.safeParse({
      deviceId: '11111111-1111-4111-8111-111111111111',
      scanMode: 'full',
      targetPath: 'C:\\',
      fullScanApproved: true,
    });
    assert.equal(withApproval.success, true);
  });

  it('rejects job creation when device belongs to another user', async () => {
    const db = createMockDb({
      device: { id: 'dev-1', user_id: 'other-user', revoked_at: null },
    });
    const service = new JobService(db);

    await assert.rejects(
      () =>
        service.createJob('user-1', {
          deviceId: 'dev-1',
          scanMode: 'quick',
          targetPath: 'C:\\Users',
          fullScanApproved: false,
        }),
      (err: unknown) => err instanceof JobServiceError && err.statusCode === 403
    );
  });

  it('returns null when no queued job is available', async () => {
    const db = createMockDb({ queuedJobs: [] });
    const service = new JobService(db);
    const claimed = await service.claimNextJob('dev-1');
    assert.equal(claimed, null);
  });

  it('claims a queued job only once under concurrent calls and maps to Agent contract', async () => {
    const db = createMockDb({
      queuedJobs: [
        {
          id: 'job-123',
          user_id: 'user-1',
          device_id: 'dev-1',
          scan_mode: 'quick',
          target_path: 'C:\\Users\\test',
          full_scan_approved: false,
          status: 'queued',
          progress: 0,
          files_scanned: 0,
          bytes_scanned: 0,
          lease_until: null,
          created_at: new Date().toISOString(),
          started_at: null,
          completed_at: null,
        },
      ],
    });
    const service = new JobService(db);

    const [first, second] = await Promise.all([
      service.claimNextJob('dev-1'),
      service.claimNextJob('dev-1'),
    ]);

    const claimed = [first, second].filter(Boolean);
    assert.equal(claimed.length, 1);
    assert.deepEqual(claimed[0], {
      jobId: 'job-123',
      command: 'start_scan',
      path: 'C:\\Users\\test',
      scanMode: 'quick',
      userPermission: false,
    });
  });

  it('formats AgentJobPayload correctly', () => {
    const payload = toAgentJobPayload({
      id: 'job-99',
      user_id: 'user-1',
      device_id: 'dev-1',
      scan_mode: 'full',
      target_path: 'D:\\',
      full_scan_approved: true,
      status: 'claimed',
      progress: 0,
      files_scanned: 0,
      bytes_scanned: 0,
      lease_until: null,
      created_at: '',
      started_at: null,
      completed_at: null,
    });
    assert.deepEqual(payload, {
      jobId: 'job-99',
      command: 'start_scan',
      path: 'D:\\',
      scanMode: 'full',
      userPermission: true,
    });
  });
});
