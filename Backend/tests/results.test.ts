import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../src/middleware/error-handler.ts';
import { ResultController } from '../src/modules/results/result.controller.ts';
import { createResultRouter } from '../src/modules/results/result.routes.ts';
import {
  MAX_RESULTS_BATCH_SIZE,
  errorReportSchema,
  progressReportSchema,
  resultsReportSchema,
} from '../src/modules/results/result.schemas.ts';
import {
  ResultService,
  ResultServiceError,
  deriveDuplicateGroups,
  sanitizeText,
} from '../src/modules/results/result.service.ts';
import type {
  ResultsSupabaseClient,
  ResultsSupabaseQueryBuilder,
  SupabaseQueryResult,
} from '../src/modules/results/result.service.ts';
import type {
  ScanJobForReport,
  ScanResultRecord,
} from '../src/modules/results/result.schemas.ts';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const DEVICE_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_DEVICE_ID = '44444444-4444-4444-8444-444444444444';
const JOB_ID = '55555555-5555-4555-8555-555555555555';
const MISSING_JOB_ID = '66666666-6666-4666-8666-666666666666';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);

interface StoredJobEvent {
  id: string;
  job_id: string;
  event_type: string;
  message: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

class InMemoryDatabase {
  jobs = new Map<string, ScanJobForReport & { lease_until?: string | null }>();
  results: ScanResultRecord[] = [];
  events: StoredJobEvent[] = [];
  upsertSizes: number[] = [];
  upsertError: ((rowCount: number) => unknown) | null = null;

  seedJob(overrides: Partial<ScanJobForReport> = {}): ScanJobForReport {
    const job: ScanJobForReport = {
      id: JOB_ID,
      user_id: USER_ID,
      device_id: DEVICE_ID,
      scan_mode: 'custom_scan',
      target_path: '/Users/demo/Documents',
      status: 'claimed',
      progress: 0,
      files_scanned: 0,
      bytes_scanned: 0,
      created_at: new Date().toISOString(),
      started_at: new Date().toISOString(),
      completed_at: null,
      ...overrides,
    };
    this.jobs.set(job.id, { ...job });
    return job;
  }

  asClient(): ResultsSupabaseClient {
    return {
      from: (table: string) => new InMemoryQueryBuilder(this, table),
    };
  }
}

type Row = Record<string, unknown>;

class InMemoryQueryBuilder implements ResultsSupabaseQueryBuilder {
  private readonly db: InMemoryDatabase;
  private readonly table: string;
  private op: 'select' | 'insert' | 'upsert' | 'update' = 'select';
  private payload: Row | Row[] | null = null;
  private onConflict: string | undefined;
  private wantCount = false;
  private eqFilters: Array<[string, unknown]> = [];
  private inFilters: Array<[string, unknown[]]> = [];
  private notNullFilters: string[] = [];
  private orderBys: Array<{ column: string; ascending: boolean }> = [];
  private sliceRange: [number, number] | null = null;

  constructor(db: InMemoryDatabase, table: string) {
    this.db = db;
    this.table = table;
  }

  select(_columns: string, options?: { count?: 'exact' }): this {
    if (options?.count === 'exact') {
      this.wantCount = true;
    }
    return this;
  }

  insert(values: Row | Row[]): this {
    this.op = 'insert';
    this.payload = values;
    return this;
  }

  upsert(values: Row | Row[], options?: { onConflict?: string }): this {
    this.op = 'upsert';
    this.payload = values;
    this.onConflict = options?.onConflict;
    return this;
  }

  update(values: Row): this {
    this.op = 'update';
    this.payload = values;
    return this;
  }

  eq(column: string, value: unknown): this {
    this.eqFilters.push([column, value]);
    return this;
  }

  in(column: string, values: unknown[]): this {
    this.inFilters.push([column, values]);
    return this;
  }

  not(column: string, operator: string, value: unknown): this {
    if (operator === 'is' && value === null) {
      this.notNullFilters.push(column);
    }
    return this;
  }

  order(column: string, options: { ascending: boolean }): this {
    this.orderBys.push({ column, ascending: options.ascending });
    return this;
  }

  range(from: number, to: number): PromiseLike<SupabaseQueryResult> {
    this.sliceRange = [from, to];
    return Promise.resolve(this.execute());
  }

  maybeSingle(): PromiseLike<SupabaseQueryResult> {
    const res = this.execute();
    const rows = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
    return Promise.resolve({ data: rows[0] ?? null, error: res.error });
  }

  single(): PromiseLike<SupabaseQueryResult> {
    const res = this.execute();
    const rows = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
    if (rows.length === 0) {
      return Promise.resolve({ data: null, error: { message: 'No rows returned' } });
    }
    return Promise.resolve({ data: rows[0], error: res.error });
  }

  then: PromiseLike<SupabaseQueryResult>['then'] = (onfulfilled, onrejected) =>
    Promise.resolve(this.execute()).then(onfulfilled, onrejected);

  private matchesFilters(row: Row): boolean {
    for (const [col, val] of this.eqFilters) {
      if (row[col] !== val) return false;
    }
    for (const [col, vals] of this.inFilters) {
      if (!vals.includes(row[col])) return false;
    }
    for (const col of this.notNullFilters) {
      if (row[col] === null || row[col] === undefined) return false;
    }
    return true;
  }

  private sortRows(rows: Row[]): Row[] {
    if (this.orderBys.length === 0) return rows;
    return [...rows].sort((a, b) => {
      for (const { column, ascending } of this.orderBys) {
        const av = a[column];
        const bv = b[column];
        if (av === bv) continue;
        if (typeof av === 'number' && typeof bv === 'number') {
          return ascending ? av - bv : bv - av;
        }
        const cmp = String(av ?? '').localeCompare(String(bv ?? ''));
        if (cmp !== 0) return ascending ? cmp : -cmp;
      }
      return 0;
    });
  }

  private tableRows(): Row[] {
    if (this.table === 'scan_jobs') {
      return [...this.db.jobs.values()] as unknown as Row[];
    }
    if (this.table === 'scan_results') {
      return this.db.results as unknown as Row[];
    }
    if (this.table === 'job_events') {
      return this.db.events as unknown as Row[];
    }
    throw new Error(`Unexpected table: ${this.table}`);
  }

  private execute(): SupabaseQueryResult {
    if (this.op === 'select') {
      const filtered = this.sortRows(this.tableRows().filter((row) => this.matchesFilters(row)));
      const total = filtered.length;
      const sliced = this.sliceRange
        ? filtered.slice(this.sliceRange[0], this.sliceRange[1] + 1)
        : filtered;
      return {
        data: sliced.map((row) => ({ ...row })),
        error: null,
        count: this.wantCount ? total : undefined,
      };
    }

    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : this.payload ? [this.payload] : [];
      if (this.table === 'job_events') {
        const inserted = items.map((item) => {
          const event: StoredJobEvent = {
            id: crypto.randomUUID(),
            job_id: String(item.job_id),
            event_type: String(item.event_type),
            message: String(item.message),
            metadata: (item.metadata as Record<string, unknown>) ?? {},
            created_at: new Date().toISOString(),
          };
          this.db.events.push(event);
          return event;
        });
        return { data: inserted, error: null };
      }
      throw new Error(`Insert not mocked for ${this.table}`);
    }

    if (this.op === 'upsert') {
      if (this.table !== 'scan_results' || this.onConflict !== 'job_id,path') {
        throw new Error(`Upsert not mocked for ${this.table}`);
      }
      const items = Array.isArray(this.payload) ? this.payload : this.payload ? [this.payload] : [];
      this.db.upsertSizes.push(items.length);
      const injectedError = this.db.upsertError?.(items.length);
      if (injectedError) {
        return { data: null, error: injectedError };
      }
      const saved: ScanResultRecord[] = [];
      for (const item of items) {
        const existingIndex = this.db.results.findIndex(
          (row) => row.job_id === item.job_id && row.path === item.path,
        );
        if (existingIndex >= 0) {
          const updated: ScanResultRecord = {
            ...this.db.results[existingIndex],
            ...(item as unknown as Partial<ScanResultRecord>),
          };
          this.db.results[existingIndex] = updated;
          saved.push(updated);
        } else {
          const created: ScanResultRecord = {
            id: crypto.randomUUID(),
            job_id: String(item.job_id),
            name: String(item.name),
            path: String(item.path),
            extension: String(item.extension ?? ''),
            size_bytes: Number(item.size_bytes),
            last_modified_epoch:
              item.last_modified_epoch === null || item.last_modified_epoch === undefined
                ? null
                : Number(item.last_modified_epoch),
            sha256: item.sha256 === null || item.sha256 === undefined ? null : String(item.sha256),
            is_duplicate: Boolean(item.is_duplicate),
            duplicate_group:
              item.duplicate_group === null || item.duplicate_group === undefined
                ? null
                : String(item.duplicate_group),
            duplicate_count: Number(item.duplicate_count ?? 1),
            created_at: new Date().toISOString(),
          };
          this.db.results.push(created);
          saved.push(created);
        }
      }
      return { data: saved, error: null };
    }

    // update
    const patch = (this.payload as Row) ?? {};
    if (this.table === 'scan_jobs') {
      const updated: Row[] = [];
      for (const [id, job] of this.db.jobs.entries()) {
        if (this.matchesFilters(job as unknown as Row)) {
          const next = { ...job, ...patch } as ScanJobForReport & { lease_until?: string | null };
          this.db.jobs.set(id, next);
          updated.push({ ...next } as unknown as Row);
        }
      }
      return { data: updated, error: null };
    }

    if (this.table === 'scan_results') {
      const updated: Row[] = [];
      this.db.results = this.db.results.map((row) => {
        if (this.matchesFilters(row as unknown as Row)) {
          const next = { ...row, ...(patch as Partial<ScanResultRecord>) };
          updated.push({ ...next } as unknown as Row);
          return next;
        }
        return row;
      });
      return { data: updated, error: null };
    }

    throw new Error(`Update not mocked for ${this.table}`);
  }
}

function createTestApp(db: InMemoryDatabase) {
  const service = new ResultService(db.asClient());
  const controller = new ResultController(service);
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const router = createResultRouter(controller, {
    requireAgentAuth: (req, res, next) => {
      const deviceId = req.header('x-test-device-id');
      if (!deviceId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Agent auth required' } });
        return;
      }
      req.agent = { deviceId };
      next();
    },
    requireUserAuth: (req, res, next) => {
      const userId = req.header('x-test-user-id');
      if (!userId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User auth required' } });
        return;
      }
      req.auth = { userId, accessToken: 'test-token' };
      next();
    },
  });

  app.use('/api', router);
  app.use(errorHandler);
  return app;
}

describe('result.schemas validation', () => {
  it('accepts periodic Agent progress payload', () => {
    const parsed = progressReportSchema.parse({
      filesScanned: 120,
      bytesScanned: 409600,
      percent: 45,
    });
    assert.equal(parsed.percent, 45);
    assert.equal(parsed.filesScanned, 120);
  });

  it('accepts start/completed and failed/cancelled -1 sentinel payloads', () => {
    const started = progressReportSchema.parse({
      jobId: JOB_ID,
      status: 'started',
      progress: 0,
    });
    assert.equal(started.status, 'started');

    const completed = progressReportSchema.parse({
      jobId: JOB_ID,
      status: 'completed',
      progress: 100,
    });
    assert.equal(completed.progress, 100);

    const failed = progressReportSchema.parse({
      jobId: JOB_ID,
      status: 'failed',
      progress: -1,
    });
    assert.equal(failed.progress, -1);
  });

  it('rejects inflated upload counters and accepts exact retry snapshots', () => {
    const upload = { confirmed: 5000, total: 5001, rate: 3200, retrying: true };
    assert.deepEqual(progressReportSchema.parse({upload}).upload, upload);
    assert.throws(() => progressReportSchema.parse({upload: {...upload, total: 4999}}));
    assert.throws(() => progressReportSchema.parse({upload: {...upload, rate: -1}}));
  });

  it('preserves distinct path keys across retries', () => {
    const input = resultsReportSchema.parse({ files: ['/a', '/a '].map(path => ({name: 'a', size: 1, path})) });
    assert.notEqual(input.files[0].path, input.files[1].path);
  });

  it('rejects -1 sentinel for non-failure/cancel states and rejects out-of-range progress', () => {
    assert.throws(() =>
      progressReportSchema.parse({ status: 'running', progress: -1 }),
    );
    assert.throws(() =>
      progressReportSchema.parse({ percent: 101, filesScanned: 1, bytesScanned: 1 }),
    );
    assert.throws(() =>
      progressReportSchema.parse({ percent: -2, filesScanned: 1, bytesScanned: 1 }),
    );
    assert.throws(() =>
      progressReportSchema.parse({ percent: 50, filesScanned: -1 }),
    );
  });

  it('rejects disallowed content and credential fields case-insensitively', () => {
    for (const badKey of ['content', 'fileContent', 'rawBytes', 'token', 'credential', 'authorization']) {
      const result = resultsReportSchema.safeParse({
        jobId: JOB_ID,
        files: [
          {
            name: 'secret.txt',
            path: '/tmp/secret.txt',
            size: 10,
            [badKey]: 'should-be-blocked',
          },
        ],
      });
      assert.equal(result.success, false, `Expected ${badKey} to be rejected`);
      assert.match(result.error.issues[0]?.message ?? '', /Disallowed/i);
    }
  });

  it('rejects unknown extra fields and enforces batch size limit', () => {
    assert.equal(
      resultsReportSchema.safeParse({
        jobId: JOB_ID,
        files: [{ name: 'a.txt', path: '/a.txt', size: 1, unexpectedField: 123 }],
      }).success,
      false,
    );

    const oversized = Array.from({ length: MAX_RESULTS_BATCH_SIZE + 1 }, (_, i) => ({
      name: `file-${i}.txt`,
      path: `/scan/file-${i}.txt`,
      size: i,
    }));
    const result = resultsReportSchema.safeParse({ jobId: JOB_ID, files: oversized });
    assert.equal(result.success, false);
  });

  it('validates SHA-256 hashes and normalizes empty hash to null', () => {
    const parsed = resultsReportSchema.parse({
      jobId: JOB_ID,
      files: [
        { name: 'a.txt', path: '/a.txt', size: 10, hash: '' },
        { name: 'b.txt', path: '/b.txt', size: 10, hash: HASH_A.toUpperCase() },
      ],
    });
    assert.equal(parsed.files[0].hash, null);
    assert.equal(parsed.files[1].hash, HASH_A);

    assert.equal(
      resultsReportSchema.safeParse({
        jobId: JOB_ID,
        files: [{ name: 'c.txt', path: '/c.txt', size: 10, hash: 'not-a-sha256' }],
      }).success,
      false,
    );
  });

  it('rejects invalid error report payloads', () => {
    assert.equal(errorReportSchema.safeParse({ type: '', message: 'boom' }).success, false);
    assert.equal(errorReportSchema.safeParse({ type: 'scanner', message: '' }).success, false);
    assert.equal(
      errorReportSchema.safeParse({ type: 'scanner', message: 'boom', token: 'leak' }).success,
      false,
    );
  });
});

describe('sanitizeText and deriveDuplicateGroups helpers', () => {
  it('strips control characters and redacts tokens/credentials in error messages', () => {
    const raw =
      'Auth failed\r\nwith Bearer super.secret.token and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig password=myPassword123';
    const clean = sanitizeText(raw, 500);
    assert.ok(!clean.includes('super.secret.token'));
    assert.ok(!clean.includes('myPassword123'));
    assert.ok(!clean.includes('\r'));
    assert.ok(!clean.includes('\n'));
    assert.ok(clean.includes('[REDACTED]'));
  });

  it('groups duplicates strictly by (size_bytes, sha256)', () => {
    const { groups, summary } = deriveDuplicateGroups([
      { path: '/a/1.bin', size_bytes: 100, sha256: HASH_A },
      { path: '/b/1.bin', size_bytes: 100, sha256: HASH_A },
      { path: '/c/different-size.bin', size_bytes: 200, sha256: HASH_A },
      { path: '/d/unique.bin', size_bytes: 50, sha256: HASH_B },
      { path: '/e/no-hash.bin', size_bytes: 50, sha256: null },
    ]);

    assert.equal(groups.length, 1);
    assert.equal(groups[0].hash, HASH_A);
    assert.equal(groups[0].sizeBytes, 100);
    assert.equal(groups[0].count, 2);
    assert.deepEqual(groups[0].paths, ['/a/1.bin', '/b/1.bin']);
    assert.equal(summary.totalDuplicateGroups, 1);
    assert.equal(summary.totalDuplicateFiles, 2);
    assert.equal(summary.reclaimableBytes, 100);
  });
});

describe('ResultService lifecycle, authorization, and persistence', () => {
  it('transitions claimed -> running -> completed and preserves counters on final report', async () => {
    const db = new InMemoryDatabase();
    db.seedJob({ status: 'claimed', progress: 0 });
    const service = new ResultService(db.asClient());

    const started = await service.reportProgress(DEVICE_ID, JOB_ID, {
      jobId: JOB_ID,
      status: 'started',
      progress: 0,
    });
    assert.equal(started.status, 'running');

    const mid = await service.reportProgress(DEVICE_ID, JOB_ID, {
      filesScanned: 250,
      bytesScanned: 90000,
      percent: 62,
    });
    assert.equal(mid.progress, 62);
    assert.equal(mid.filesScanned, 250);
    assert.equal(mid.bytesScanned, 90000);

    const done = await service.reportProgress(DEVICE_ID, JOB_ID, {
      jobId: JOB_ID,
      status: 'completed',
      progress: 100,
    });
    assert.equal(done.status, 'completed');
    assert.equal(done.progress, 100);
    assert.equal(done.filesScanned, 250);
    assert.equal(done.bytesScanned, 90000);
    assert.ok(done.completedAt !== null);

    // Idempotent retry of same terminal status succeeds
    const retry = await service.reportProgress(DEVICE_ID, JOB_ID, {
      jobId: JOB_ID,
      status: 'completed',
      progress: 100,
    });
    assert.equal(retry.status, 'completed');
  });

  it('normalizes failed/cancelled -1 sentinel and never stores -1', async () => {
    const db = new InMemoryDatabase();
    db.seedJob({ status: 'running', progress: 42 });
    const service = new ResultService(db.asClient());

    const failed = await service.reportProgress(DEVICE_ID, JOB_ID, {
      jobId: JOB_ID,
      status: 'failed',
      progress: -1,
    });
    assert.equal(failed.status, 'failed');
    assert.equal(failed.progress, 42);
    assert.equal(db.jobs.get(JOB_ID)?.progress, 42);

    const db2 = new InMemoryDatabase();
    db2.seedJob({ status: 'running', progress: 15 });
    const service2 = new ResultService(db2.asClient());

    const cancelled = await service2.reportProgress(DEVICE_ID, JOB_ID, {
      jobId: JOB_ID,
      status: 'cancelled',
      progress: -1,
    });
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.progress, 15);
    assert.equal(db2.jobs.get(JOB_ID)?.progress, 15);
  });

  it('rejects progress on queued job and rejects reverting terminal job', async () => {
    const db = new InMemoryDatabase();
    db.seedJob({ status: 'queued', progress: 0 });
    const service = new ResultService(db.asClient());

    await assert.rejects(
      () => service.reportProgress(DEVICE_ID, JOB_ID, { status: 'started', progress: 0 }),
      (err: unknown) => err instanceof ResultServiceError && err.statusCode === 409,
    );

    db.seedJob({ status: 'completed', progress: 100, completed_at: new Date().toISOString() });
    await assert.rejects(
      () => service.reportProgress(DEVICE_ID, JOB_ID, { status: 'running', progress: 50 }),
      (err: unknown) => err instanceof ResultServiceError && err.statusCode === 409,
    );
  });

  it('saves 5000 records through the bulk function or the compatible fallback', async () => {
    const db = new InMemoryDatabase();
    db.seedJob({ status: 'running', progress: 50 });
    const client = db.asClient();
    const input = resultsReportSchema.parse({
      files: Array.from({ length: 5000 }, (_, i) => ({
        name: 'token', path: '/content=' + i, size: i, hash: i.toString(16).padStart(64, '0'),
      })),
    });
    const service = new ResultService(client);
    let calls = 0;
    client.saveBatch = async (id, files) => {
      assert.equal(id, JOB_ID);
      assert.equal(files.length, 5000);
      calls++;
      return 0;
    };
    assert.equal((await service.reportResults(DEVICE_ID, JOB_ID, input)).accepted, 5000);
    assert.equal(calls, 1);
    client.saveBatch = async () => null;
    assert.equal((await service.reportResults(DEVICE_ID, JOB_ID, input)).accepted, 5000);
  });

  it('splits REST fallback upserts on statement timeout and keeps other errors fatal', async () => {
    const db = new InMemoryDatabase();
    db.seedJob({ status: 'running', progress: 50 });
    db.upsertError = (rowCount) => (rowCount > 250 ? { code: '57014' } : null);
    const service = new ResultService(db.asClient());
    const input = resultsReportSchema.parse({
      files: Array.from({ length: 1200 }, (_, i) => ({
        name: `file-${i}.txt`,
        path: `/split/file-${i}.txt`,
        extension: '.txt',
        size: 100 + i,
        lastModified: 1700000000 + i,
      })),
    });

    const saved = await service.reportResults(DEVICE_ID, JOB_ID, input);
    assert.equal(saved.accepted, 1200);
    assert.equal(saved.duplicateGroupsFound, 0);
    assert.equal(db.results.length, 1200);
    // 1000-row chunk times out, splits to 500 (times out), then to 250 + 250; trailing 200 fits directly.
    assert.deepEqual(db.upsertSizes, [1000, 500, 250, 250, 500, 250, 250, 200]);

    db.upsertError = () => ({ code: '53400' });
    db.upsertSizes.length = 0;
    await assert.rejects(
      () => service.reportResults(DEVICE_ID, JOB_ID, resultsReportSchema.parse({
        files: [{ name: 'extra.txt', path: '/split/extra.txt', size: 1 }],
      })),
      (err: unknown) => err instanceof ResultServiceError && err.statusCode === 500,
    );
    assert.deepEqual(db.upsertSizes, [1]);
  });

  it('detects duplicates across multiple batches and is idempotent on retry', async () => {
    const db = new InMemoryDatabase();
    db.seedJob({ status: 'running', progress: 50 });
    const service = new ResultService(db.asClient());

    const batch1 = await service.reportResults(DEVICE_ID, JOB_ID, {
      jobId: JOB_ID,
      files: [
        {
          name: 'copy1.pdf',
          path: '/docs/copy1.pdf',
          extension: '.PDF',
          size: 1024,
          lastModified: 1700000000,
          hash: HASH_A,
          isDuplicate: false,
          duplicateGroup: null,
          duplicateCount: 1,
        },
        {
          name: 'unique.txt',
          path: '/docs/unique.txt',
          extension: '.txt',
          size: 512,
          lastModified: 1700000001,
          hash: HASH_C,
          isDuplicate: true, // spoofed flag should be corrected by backend
          duplicateGroup: 'spoof',
          duplicateCount: 99,
        },
      ],
    });
    assert.equal(batch1.accepted, 2);
    assert.equal(batch1.duplicateGroupsFound, 0);

    // Second batch adds matching hash+size for copy1.pdf
    const batch2 = await service.reportResults(DEVICE_ID, JOB_ID, {
      jobId: JOB_ID,
      files: [
        {
          name: 'copy2.pdf',
          path: '/backup/copy2.pdf',
          extension: '.pdf',
          size: 1024,
          lastModified: 1700000002,
          hash: HASH_A,
          isDuplicate: false,
          duplicateGroup: null,
          duplicateCount: 1,
        },
      ],
    });
    assert.equal(batch2.accepted, 1);
    assert.equal(batch2.duplicateGroupsFound, 1);

    // Retry batch2 -> no extra rows created
    await service.reportResults(DEVICE_ID, JOB_ID, {
      jobId: JOB_ID,
      files: [
        {
          name: 'copy2.pdf',
          path: '/backup/copy2.pdf',
          extension: '.pdf',
          size: 1024,
          lastModified: 1700000002,
          hash: HASH_A,
          isDuplicate: false,
          duplicateGroup: null,
          duplicateCount: 1,
        },
      ],
    });
    assert.equal(db.results.length, 3);

    const copy1 = db.results.find((row) => row.path === '/docs/copy1.pdf');
    const copy2 = db.results.find((row) => row.path === '/backup/copy2.pdf');
    const unique = db.results.find((row) => row.path === '/docs/unique.txt');
    assert.equal(copy1?.is_duplicate, true);
    assert.equal(copy1?.duplicate_count, 2);
    assert.equal(copy1?.extension, '.pdf');
    assert.equal(copy2?.is_duplicate, true);
    assert.equal(copy2?.duplicate_count, 2);
    assert.equal(unique?.is_duplicate, false);
    assert.equal(unique?.duplicate_count, 1);
  });

  it('sanitizes error reports and marks job failed only for fatal errors on active jobs', async () => {
    const db = new InMemoryDatabase();
    db.seedJob({ status: 'running', progress: 30 });
    const service = new ResultService(db.asClient());

    const nonFatal = await service.reportError(DEVICE_ID, JOB_ID, {
      type: 'scanner',
      message: 'Permission denied reading file; token=abc123secret',
    });
    assert.equal(nonFatal.recorded, true);
    assert.equal(nonFatal.markedFailed, false);
    assert.equal(nonFatal.jobStatus, 'running');
    assert.ok(!db.events[0].message.includes('abc123secret'));

    const fatal = await service.reportError(DEVICE_ID, JOB_ID, {
      type: 'scanner_fatal',
      message: 'Worker crashed unexpectedly',
    });
    assert.equal(fatal.markedFailed, true);
    assert.equal(fatal.jobStatus, 'failed');
    assert.equal(db.jobs.get(JOB_ID)?.progress, 30);
  });

  it('enforces cross-device and cross-user isolation', async () => {
    const db = new InMemoryDatabase();
    db.seedJob({ status: 'running', progress: 20 });
    const service = new ResultService(db.asClient());

    await assert.rejects(
      () => service.reportProgress(OTHER_DEVICE_ID, JOB_ID, { percent: 50 }),
      (err: unknown) => err instanceof ResultServiceError && err.statusCode === 403,
    );
    await assert.rejects(
      () => service.reportResults(OTHER_DEVICE_ID, JOB_ID, { jobId: JOB_ID, files: [] }),
      (err: unknown) => err instanceof ResultServiceError && err.statusCode === 403,
    );
    await assert.rejects(
      () => service.reportError(OTHER_DEVICE_ID, JOB_ID, { type: 'agent', message: 'oops' }),
      (err: unknown) => err instanceof ResultServiceError && err.statusCode === 403,
    );
    await assert.rejects(
      () => service.getJobResults(OTHER_USER_ID, JOB_ID, { page: 1, limit: 10, duplicatesOnly: false }),
      (err: unknown) => err instanceof ResultServiceError && err.statusCode === 403,
    );
    await assert.rejects(
      () => service.getJobResults(USER_ID, MISSING_JOB_ID, { page: 1, limit: 10, duplicatesOnly: false }),
      (err: unknown) => err instanceof ResultServiceError && err.statusCode === 404,
    );
    await assert.rejects(
      () => service.reportProgress(DEVICE_ID, JOB_ID, { jobId: MISSING_JOB_ID, percent: 10 }),
      (err: unknown) => err instanceof ResultServiceError && err.statusCode === 400,
    );
  });
});

describe('HTTP routes (/api/jobs/:jobId/...)', () => {
  it('supports end-to-end reporting and owner retrieval while rejecting unauthorized access', async () => {
    const db = new InMemoryDatabase();
    db.seedJob({ status: 'claimed', progress: 0 });
    const app = createTestApp(db);

    const unauth = await request(app).get(`/api/jobs/${JOB_ID}/results`);
    assert.equal(unauth.status, 401);

    const unauthAgent = await request(app)
      .post(`/api/jobs/${JOB_ID}/progress`)
      .send({ percent: 10 });
    assert.equal(unauthAgent.status, 401);

    const blockedContent = await request(app)
      .post(`/api/jobs/${JOB_ID}/results`)
      .set('x-test-device-id', DEVICE_ID)
      .send({
        jobId: JOB_ID,
        files: [{ name: 'a.txt', path: '/a.txt', size: 1, fileContent: 'nope' }],
      });
    assert.equal(blockedContent.status, 400);

    const started = await request(app)
      .post(`/api/jobs/${JOB_ID}/progress`)
      .set('x-test-device-id', DEVICE_ID)
      .send({ jobId: JOB_ID, status: 'started', progress: 0 });
    assert.equal(started.status, 200);
    assert.equal(started.body.status, 'running');

    const save = await request(app)
      .post(`/api/jobs/${JOB_ID}/results`)
      .set('x-test-device-id', DEVICE_ID)
      .send({
        jobId: JOB_ID,
        files: [
          { name: 'dup1.jpg', path: '/pics/dup1.jpg', extension: '.jpg', size: 2048, lastModified: 1700000100, hash: HASH_B },
          { name: 'dup2.jpg', path: '/bak/dup2.jpg', extension: '.jpg', size: 2048, lastModified: 1700000101, hash: HASH_B },
        ],
      });
    assert.equal(save.status, 200);
    assert.equal(save.body.accepted, 2);
    assert.equal(save.body.duplicateGroupsFound, 1);

    const errRes = await request(app)
      .post(`/api/jobs/${JOB_ID}/error`)
      .set('x-test-device-id', DEVICE_ID)
      .send({ type: 'scanner', message: 'Skipped symlink' });
    assert.equal(errRes.status, 200);
    assert.equal(errRes.body.recorded, true);

    const finish = await request(app)
      .post(`/api/jobs/${JOB_ID}/progress`)
      .set('x-test-device-id', DEVICE_ID)
      .send({ jobId: JOB_ID, status: 'completed', progress: 100 });
    assert.equal(finish.status, 200);
    assert.equal(finish.body.status, 'completed');

    const otherUser = await request(app)
      .get(`/api/jobs/${JOB_ID}/results`)
      .set('x-test-user-id', OTHER_USER_ID);
    assert.equal(otherUser.status, 403);

    const owner = await request(app)
      .get(`/api/jobs/${JOB_ID}/results?duplicatesOnly=true`)
      .set('x-test-user-id', USER_ID);
    assert.equal(owner.status, 200);
    assert.equal(owner.body.results.length, 2);
    assert.equal(owner.body.duplicateGroups.length, 1);
    assert.equal(owner.body.summary.reclaimableBytes, 2048);
  });
});
