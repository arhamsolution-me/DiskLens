import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createJobSchema,
  scanJobRecordSchema,
  toAgentJobPayload,
} from '../src/modules/jobs/job.schemas.ts';
import { JobService, JobServiceError } from '../src/modules/jobs/job.service.ts';
import type {
  SupabaseLikeClient,
  SupabaseQueryBuilder,
  SupabaseQueryResult,
} from '../src/modules/jobs/job.service.ts';
import type { ScanJobRecord } from '../src/modules/jobs/job.schemas.ts';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '33333333-3333-4333-8333-333333333333';
const JOB_ID = '44444444-4444-4444-8444-444444444444';

interface MockDevice {
  id: string;
  user_id: string;
  revoked_at: string | null;
}

class MockQueryBuilder implements SupabaseQueryBuilder {
  private readonly filters = new Map<string, unknown>();
  private insertedValues: Record<string, unknown> | null = null;
  private readonly device: MockDevice | null;
  private readonly jobs: ScanJobRecord[];

  constructor(device: MockDevice | null, jobs: ScanJobRecord[]) {
    this.device = device;
    this.jobs = jobs;
  }

  select(): this {
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.set(column, value);
    return this;
  }

  maybeSingle(): PromiseLike<SupabaseQueryResult> {
    const matches =
      this.device !== null &&
      this.device.id === this.filters.get('id');
    return Promise.resolve({
      data: matches ? this.device : null,
      error: null,
    });
  }

  insert(values: Record<string, unknown>): this {
    this.insertedValues = values;
    return this;
  }

  single(): PromiseLike<SupabaseQueryResult> {
    if (this.insertedValues === null) {
      throw new Error('No row was provided for insert');
    }

    const record = scanJobRecordSchema.parse({
      ...this.insertedValues,
      id: JOB_ID,
      progress: 0,
      files_scanned: 0,
      bytes_scanned: 0,
      lease_until: null,
      created_at: new Date().toISOString(),
      started_at: null,
      completed_at: null,
    });
    return Promise.resolve({ data: record, error: null });
  }

  order(): this {
    return this;
  }

  range(from: number, to: number): PromiseLike<SupabaseQueryResult> {
    const rows = this.jobs.filter((job) => {
      const ownerMatches =
        this.filters.get('user_id') === undefined ||
        job.user_id === this.filters.get('user_id');
      const statusMatches =
        this.filters.get('status') === undefined ||
        job.status === this.filters.get('status');
      return ownerMatches && statusMatches;
    });
    return Promise.resolve({
      data: rows.slice(from, to + 1),
      error: null,
      count: rows.length,
    });
  }
}

function createMockDb(options: {
  device?: MockDevice | null;
  queuedJobs?: ScanJobRecord[];
}): SupabaseLikeClient {
  const jobs = [...(options.queuedJobs ?? [])];
  const device = options.device ?? null;

  return {
    from(table: string) {
      if (table !== 'devices' && table !== 'scan_jobs') {
        throw new Error(`Unexpected table: ${table}`);
      }
      return new MockQueryBuilder(device, jobs);
    },
    async rpc(functionName: string, params: Record<string, unknown>) {
      if (functionName !== 'claim_next_scan_job') {
        throw new Error(`Unexpected rpc: ${functionName}`);
      }
      const index = jobs.findIndex(
        (job) =>
          job.device_id === params.p_device_id &&
          (job.status === 'queued' ||
            (job.status === 'claimed' &&
              job.lease_until !== null &&
              new Date(job.lease_until).getTime() < Date.now())),
      );
      if (index === -1) {
        return { data: [], error: null };
      }
      jobs[index] = { ...jobs[index], status: 'claimed' };
      return { data: [jobs[index]], error: null };
    },
  };
}

function makeJob(overrides: Partial<ScanJobRecord> = {}): ScanJobRecord {
  return {
    id: JOB_ID,
    user_id: USER_ID,
    device_id: DEVICE_ID,
    scan_mode: 'quick_scan',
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
    ...overrides,
  };
}

describe('Job schemas and service', () => {
  it('rejects scan modes unsupported by the Agent', () => {
    const parsed = createJobSchema.safeParse({
      deviceId: DEVICE_ID,
      scanMode: 'duplicates',
      targetPath: 'C:\\Users',
    });
    assert.equal(parsed.success, false);
  });

  it('requires a target path except for quick scans', () => {
    const quickScan = createJobSchema.safeParse({
      deviceId: DEVICE_ID,
      scanMode: 'quick_scan',
    });
    const customScan = createJobSchema.safeParse({
      deviceId: DEVICE_ID,
      scanMode: 'custom_scan',
    });

    assert.equal(quickScan.success, true);
    assert.equal(customScan.success, false);
  });

  it('requires explicit approval for full scans', () => {
    const withoutApproval = createJobSchema.safeParse({
      deviceId: DEVICE_ID,
      scanMode: 'full_scan',
      targetPath: 'C:\\',
      fullScanApproved: false,
    });
    const withApproval = createJobSchema.safeParse({
      deviceId: DEVICE_ID,
      scanMode: 'full_scan',
      targetPath: 'C:\\',
      fullScanApproved: true,
    });

    assert.equal(withoutApproval.success, false);
    assert.equal(withApproval.success, true);
  });

  it('rejects job creation when the device belongs to another user', async () => {
    const db = createMockDb({
      device: { id: DEVICE_ID, user_id: OTHER_USER_ID, revoked_at: null },
    });
    const service = new JobService(db);

    await assert.rejects(
      () =>
        service.createJob(USER_ID, {
          deviceId: DEVICE_ID,
          scanMode: 'quick_scan',
          targetPath: '',
          fullScanApproved: false,
        }),
      (error: unknown) =>
        error instanceof JobServiceError && error.statusCode === 403,
    );
  });

  it('creates a quick scan using the Agent-supported command contract', async () => {
    const db = createMockDb({
      device: { id: DEVICE_ID, user_id: USER_ID, revoked_at: null },
    });
    const service = new JobService(db);

    const job = await service.createJob(USER_ID, {
      deviceId: DEVICE_ID,
      scanMode: 'quick_scan',
      targetPath: '',
      fullScanApproved: false,
    });

    assert.deepEqual(toAgentJobPayload(job), {
      jobId: JOB_ID,
      command: 'scan',
      path: '',
      scanMode: 'quick_scan',
      userPermission: false,
      options: {
        includeHidden: true,
        hashDuplicates: true,
        ignorePackages: true,
      },
    });
  });

  it('returns null when no queued job is available', async () => {
    const service = new JobService(createMockDb({ queuedJobs: [] }));
    assert.equal(await service.claimNextJob(DEVICE_ID), null);
  });

  it('claims a queued job only once under concurrent calls', async () => {
    const service = new JobService(
      createMockDb({ queuedJobs: [makeJob()] }),
    );

    const [first, second] = await Promise.all([
      service.claimNextJob(DEVICE_ID),
      service.claimNextJob(DEVICE_ID),
    ]);

    const claimed = [first, second].filter(Boolean);
    assert.equal(claimed.length, 1);
    assert.deepEqual(claimed[0], {
      jobId: JOB_ID,
      command: 'scan',
      path: 'C:\\Users\\test',
      scanMode: 'quick_scan',
      userPermission: false,
      options: {
        includeHidden: true,
        hashDuplicates: true,
        ignorePackages: true,
      },
    });
  });

  it('reclaims a claimed job whose lease has expired', async () => {
    const expiredLease = new Date(Date.now() - 60_000).toISOString();
    const service = new JobService(
      createMockDb({
        queuedJobs: [makeJob({ status: 'claimed', lease_until: expiredLease })],
      }),
    );

    const reclaimed = await service.claimNextJob(DEVICE_ID);
    assert.ok(reclaimed !== null);
    assert.equal(reclaimed.jobId, JOB_ID);
  });

  it('formats a full-scan Agent payload with the approval flag', () => {
    const payload = toAgentJobPayload(
      makeJob({
        scan_mode: 'full_scan',
        target_path: 'D:\\',
        full_scan_approved: true,
        status: 'claimed',
      }),
    );

    assert.deepEqual(payload, {
      jobId: JOB_ID,
      command: 'scan',
      path: 'D:\\',
      scanMode: 'full_scan',
      userPermission: true,
      options: {
        includeHidden: true,
        hashDuplicates: true,
        ignorePackages: true,
      },
    });
  });

  it('uses the direct deletion transaction and preserves authorization errors', async () => {
    let outcome: 'deleted' | 'missing' | 'forbidden' | 'active' = 'deleted';
    const service = new JobService({
      ...createMockDb({}),
      async deleteScanJob(jobId, userId) {
        assert.equal(jobId, JOB_ID);
        assert.equal(userId, USER_ID);
        return outcome;
      },
    });
    assert.deepEqual(await service.deleteJob(USER_ID, JOB_ID), { jobId: JOB_ID, deleted: true });
    for (const [next, expected] of [['missing', 404], ['forbidden', 403], ['active', 409]] as const) {
      outcome = next;
      await assert.rejects(
        service.deleteJob(USER_ID, JOB_ID),
        (error: unknown) => error instanceof JobServiceError && error.statusCode === expected,
      );
    }
  });
});
