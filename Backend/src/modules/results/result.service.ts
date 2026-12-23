import type { SupabaseClient } from '@supabase/supabase-js';
import {
  FATAL_ERROR_TYPES,
  MAX_ERROR_MESSAGE_LENGTH,
  MAX_EVENT_TYPE_LENGTH,
  scanJobForReportSchema,
  scanResultRecordSchema,
} from './result.schemas.ts';
import type {
  DuplicateGroup,
  ErrorReportInput,
  GetJobResultsQuery,
  JobResultsSummary,
  JobStatus,
  ProgressReportInput,
  ResultsReportInput,
  ScanJobForReport,
  ScanResultRecord,
} from './result.schemas.ts';

export class ResultServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'ResultServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface SupabaseQueryResult {
  data: unknown;
  error: unknown;
  count?: number | null;
}

export interface ResultsSupabaseQueryBuilder extends PromiseLike<SupabaseQueryResult> {
  select(
    columns: string,
    options?: { count?: 'exact' },
  ): ResultsSupabaseQueryBuilder;
  eq(column: string, value: unknown): ResultsSupabaseQueryBuilder;
  in(column: string, values: unknown[]): ResultsSupabaseQueryBuilder;
  not(column: string, operator: string, value: unknown): ResultsSupabaseQueryBuilder;
  order(
    column: string,
    options: { ascending: boolean },
  ): ResultsSupabaseQueryBuilder;
  range(from: number, to: number): PromiseLike<SupabaseQueryResult>;
  maybeSingle(): PromiseLike<SupabaseQueryResult>;
  single(): PromiseLike<SupabaseQueryResult>;
}

export interface ResultsSupabaseTableBuilder {
  select(
    columns: string,
    options?: { count?: 'exact' },
  ): ResultsSupabaseQueryBuilder;
  insert(values: Record<string, unknown> | Record<string, unknown>[]): ResultsSupabaseQueryBuilder;
  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    options?: { onConflict?: string },
  ): ResultsSupabaseQueryBuilder;
  update(values: Record<string, unknown>): ResultsSupabaseQueryBuilder;
}

export interface ResultsSupabaseClient {
  from(table: string): ResultsSupabaseTableBuilder;
}

export function createSupabaseResultsClient(
  client: SupabaseClient,
): ResultsSupabaseClient {
  return {
    from(table: string): ResultsSupabaseTableBuilder {
      return client.from(table) as unknown as ResultsSupabaseTableBuilder;
    },
  };
}

const ALLOWED_STATUS_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  queued: [],
  claimed: ['running', 'completed', 'failed', 'cancelled'],
  running: ['running', 'completed', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};

const TERMINAL_STATUSES = new Set<JobStatus>(['completed', 'failed', 'cancelled']);

function isControlChar(code: number): boolean {
  return (code >= 0x00 && code <= 0x1f) || code === 0x7f;
}

function stripControlChars(value: string): string {
  let result = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (isControlChar(code)) {
      result += ' ';
    } else {
      result += value[i];
    }
  }
  return result;
}

export function sanitizeText(raw: string, maxLength: number): string {
  let sanitized = stripControlChars(raw)
    .replace(/\s+/g, ' ')
    .trim();

  sanitized = sanitized
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_TOKEN]')
    .replace(
      /\b(token|access_?token|refresh_?token|enrollment_?token|credential|credentials|password|passwd|secret|api_?key|authorization)\s*([:=])\s*([^\s,;]+)/gi,
      '$1$2[REDACTED]',
    );

  if (sanitized.length > maxLength) {
    sanitized = sanitized.slice(0, maxLength);
  }

  return sanitized;
}

export interface DuplicateSourceRow {
  path: string;
  size_bytes: number;
  sha256: string | null;
}

export function deriveDuplicateGroups(rows: DuplicateSourceRow[]): {
  groups: DuplicateGroup[];
  membershipByKey: Map<string, { isDuplicate: boolean; duplicateGroup: string | null; duplicateCount: number }>;
  summary: Omit<JobResultsSummary, 'totalFiles'>;
} {
  const buckets = new Map<string, { hash: string; sizeBytes: number; paths: string[] }>();

  for (const row of rows) {
    if (!row.sha256) continue;
    const key = `${row.size_bytes}:${row.sha256}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.paths.push(row.path);
    } else {
      buckets.set(key, {
        hash: row.sha256,
        sizeBytes: row.size_bytes,
        paths: [row.path],
      });
    }
  }

  const groups: DuplicateGroup[] = [];
  const membershipByKey = new Map<
    string,
    { isDuplicate: boolean; duplicateGroup: string | null; duplicateCount: number }
  >();
  let totalDuplicateFiles = 0;
  let reclaimableBytes = 0;

  for (const [key, bucket] of buckets.entries()) {
    const count = bucket.paths.length;
    if (count > 1) {
      const sortedPaths = [...bucket.paths].sort();
      groups.push({
        groupId: bucket.hash,
        hash: bucket.hash,
        sizeBytes: bucket.sizeBytes,
        count,
        paths: sortedPaths,
      });
      membershipByKey.set(key, {
        isDuplicate: true,
        duplicateGroup: bucket.hash,
        duplicateCount: count,
      });
      totalDuplicateFiles += count;
      reclaimableBytes += (count - 1) * bucket.sizeBytes;
    } else {
      membershipByKey.set(key, {
        isDuplicate: false,
        duplicateGroup: null,
        duplicateCount: 1,
      });
    }
  }

  groups.sort((a, b) => {
    const reclaimDiff = (b.count - 1) * b.sizeBytes - (a.count - 1) * a.sizeBytes;
    if (reclaimDiff !== 0) return reclaimDiff;
    return a.hash.localeCompare(b.hash);
  });

  return {
    groups,
    membershipByKey,
    summary: {
      totalDuplicateGroups: groups.length,
      totalDuplicateFiles,
      reclaimableBytes,
    },
  };
}

function mapAgentStatusToJobStatus(status?: ProgressReportInput['status']): JobStatus | undefined {
  if (!status) return undefined;
  if (status === 'started') return 'running';
  return status;
}

export class ResultService {
  private readonly db: ResultsSupabaseClient;

  constructor(db: ResultsSupabaseClient) {
    this.db = db;
  }

  private async fetchJob(jobId: string): Promise<ScanJobForReport> {
    const result = await this.db
      .from('scan_jobs')
      .select('id, user_id, device_id, scan_mode, target_path, status, progress, files_scanned, bytes_scanned, created_at, started_at, completed_at')
      .eq('id', jobId)
      .maybeSingle();

    if (result.error) {
      throw new ResultServiceError(500, 'DATABASE_ERROR', 'Failed to load scan job');
    }

    if (result.data === null) {
      throw new ResultServiceError(404, 'JOB_NOT_FOUND', 'Scan job not found');
    }

    const parsed = scanJobForReportSchema.safeParse(result.data);
    if (!parsed.success) {
      throw new ResultServiceError(500, 'DATABASE_ERROR', 'Scan job record is invalid');
    }

    return parsed.data;
  }

  private assertJobIdMatch(paramJobId: string, bodyJobId?: string): void {
    if (bodyJobId !== undefined && bodyJobId !== paramJobId) {
      throw new ResultServiceError(400, 'JOB_ID_MISMATCH', 'Body jobId does not match route jobId');
    }
  }

  private async recordJobEvent(
    jobId: string,
    eventType: string,
    message: string,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    const result = await this.db
      .from('job_events')
      .insert({
        job_id: jobId,
        event_type: sanitizeText(eventType, MAX_EVENT_TYPE_LENGTH) || 'event',
        message: sanitizeText(message, MAX_ERROR_MESSAGE_LENGTH),
        metadata,
      });

    if (result.error) {
      throw new ResultServiceError(500, 'DATABASE_ERROR', 'Failed to record job event');
    }
  }

  async reportProgress(
    deviceId: string,
    jobId: string,
    input: ProgressReportInput,
  ): Promise<{
    jobId: string;
    status: JobStatus;
    progress: number;
    filesScanned: number;
    bytesScanned: number;
    completedAt: string | null;
  }> {
    this.assertJobIdMatch(jobId, input.jobId);

    const job = await this.fetchJob(jobId);
    if (job.device_id !== deviceId) {
      throw new ResultServiceError(403, 'FORBIDDEN', 'Agent does not own this scan job');
    }

    if (job.status === 'queued') {
      throw new ResultServiceError(409, 'JOB_NOT_CLAIMED', 'Cannot report progress for an unclaimed job');
    }

    const requestedStatus = mapAgentStatusToJobStatus(input.status);
    const nextStatus: JobStatus = requestedStatus ?? (job.status === 'claimed' ? 'running' : job.status);

    // Idempotent retry of the same terminal state, or graceful cancel acknowledgement while agent uploads partial results
    if (TERMINAL_STATUSES.has(job.status)) {
      if (job.status === 'cancelled') {
        const mergedFiles = Math.max(job.files_scanned, input.filesScanned ?? 0);
        const mergedBytes = Math.max(job.bytes_scanned, input.bytesScanned ?? 0);
        if (mergedFiles !== job.files_scanned || mergedBytes !== job.bytes_scanned) {
          await this.db
            .from('scan_jobs')
            .update({
              files_scanned: mergedFiles,
              bytes_scanned: mergedBytes,
            })
            .eq('id', jobId)
            .eq('device_id', deviceId);
        }
        return {
          jobId: job.id,
          status: 'cancelled',
          progress: job.progress,
          filesScanned: mergedFiles,
          bytesScanned: mergedBytes,
          completedAt: job.completed_at,
        };
      }
      if (requestedStatus === job.status) {
        return {
          jobId: job.id,
          status: job.status,
          progress: job.progress,
          filesScanned: job.files_scanned,
          bytesScanned: job.bytes_scanned,
          completedAt: job.completed_at,
        };
      }
      throw new ResultServiceError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot transition job from ${job.status} to ${nextStatus}`,
      );
    }

    if (!ALLOWED_STATUS_TRANSITIONS[job.status].includes(nextStatus)) {
      throw new ResultServiceError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot transition job from ${job.status} to ${nextStatus}`,
      );
    }

    const reportedProgress = input.percent ?? input.progress;
    let nextProgress = job.progress;

    if (nextStatus === 'completed') {
      nextProgress = 100;
    } else if (reportedProgress !== undefined && reportedProgress >= 0 && reportedProgress <= 100) {
      nextProgress = reportedProgress;
    }
    // Note: sentinel -1 for failed/cancelled is intentionally NOT persisted; keep last valid progress.

    const nextFilesScanned = input.filesScanned ?? job.files_scanned;
    const nextBytesScanned = input.bytesScanned ?? job.bytes_scanned;
    const nowIso = new Date().toISOString();
    const isTerminal = TERMINAL_STATUSES.has(nextStatus);

    const updatePayload: Record<string, unknown> = {
      status: nextStatus,
      progress: nextProgress,
      files_scanned: nextFilesScanned,
      bytes_scanned: nextBytesScanned,
      started_at: job.started_at ?? nowIso,
      completed_at: isTerminal ? nowIso : null,
    };

    if (isTerminal) {
      updatePayload.lease_until = null;
    }

    const updateResult = await this.db
      .from('scan_jobs')
      .update(updatePayload)
      .eq('id', jobId)
      .eq('device_id', deviceId)
      .select('id, user_id, device_id, scan_mode, target_path, status, progress, files_scanned, bytes_scanned, created_at, started_at, completed_at')
      .single();

    if (updateResult.error || updateResult.data === null) {
      throw new ResultServiceError(500, 'DATABASE_ERROR', 'Failed to update scan job progress');
    }

    const updated = scanJobForReportSchema.safeParse(updateResult.data);
    if (!updated.success) {
      throw new ResultServiceError(500, 'DATABASE_ERROR', 'Updated scan job record is invalid');
    }

    if (job.status !== nextStatus || isTerminal) {
      const eventType = isTerminal ? `job_${nextStatus}` : 'progress_status';
      const eventMessage =
        reportedProgress === -1
          ? `Job transitioned to ${nextStatus}`
          : `Job transitioned to ${nextStatus} (${nextProgress}%)`;

      await this.recordJobEvent(jobId, eventType, eventMessage, {
        previousStatus: job.status,
        status: nextStatus,
        progress: nextProgress,
        filesScanned: nextFilesScanned,
        bytesScanned: nextBytesScanned,
      });
    }

    return {
      jobId: updated.data.id,
      status: updated.data.status,
      progress: updated.data.progress,
      filesScanned: updated.data.files_scanned,
      bytesScanned: updated.data.bytes_scanned,
      completedAt: updated.data.completed_at,
    };
  }

  async reportResults(
    deviceId: string,
    jobId: string,
    input: ResultsReportInput,
  ): Promise<{
    jobId: string;
    accepted: number;
    duplicateGroupsFound: number;
  }> {
    this.assertJobIdMatch(jobId, input.jobId);

    const job = await this.fetchJob(jobId);
    if (job.device_id !== deviceId) {
      throw new ResultServiceError(403, 'FORBIDDEN', 'Agent does not own this scan job');
    }

    if (job.status !== 'claimed' && job.status !== 'running' && job.status !== 'cancelled') {
      throw new ResultServiceError(
        409,
        'JOB_NOT_ACCEPTING_RESULTS',
        `Cannot report results when job status is ${job.status}`,
      );
    }

    if (input.files.length === 0) {
      return {
        jobId: job.id,
        accepted: 0,
        duplicateGroupsFound: 0,
      };
    }

    // Deduplicate paths within the same batch (last write wins) for clean upsert
    const dedupedByPath = new Map<string, (typeof input.files)[number]>();
    for (const file of input.files) {
      dedupedByPath.set(file.path, file);
    }
    const batchFiles = [...dedupedByPath.values()];

    // Collect distinct hashes in this batch to also match duplicates across previously uploaded batches
    const batchHashes = [
      ...new Set(batchFiles.map((file) => file.hash).filter((h): h is string => h !== null)),
    ];

    const existingRowsByPath = new Map<string, DuplicateSourceRow>();
    if (batchHashes.length > 0) {
      const existingResult = await this.db
        .from('scan_results')
        .select('path, size_bytes, sha256')
        .eq('job_id', jobId)
        .in('sha256', batchHashes);

      if (existingResult.error) {
        throw new ResultServiceError(500, 'DATABASE_ERROR', 'Failed to check existing result hashes');
      }

      const existingRows = Array.isArray(existingResult.data)
        ? (existingResult.data as DuplicateSourceRow[])
        : [];
      for (const row of existingRows) {
        existingRowsByPath.set(row.path, row);
      }
    }

    // Merge existing rows with incoming batch so duplicate grouping is accurate across batches
    const combinedByPath = new Map<string, DuplicateSourceRow>(existingRowsByPath);
    for (const file of batchFiles) {
      combinedByPath.set(file.path, {
        path: file.path,
        size_bytes: file.size,
        sha256: file.hash,
      });
    }

    const { groups, membershipByKey } = deriveDuplicateGroups([...combinedByPath.values()]);

    const rowsToUpsert = batchFiles.map((file) => {
      const key = file.hash ? `${file.size}:${file.hash}` : null;
      const dupInfo = key ? membershipByKey.get(key) : undefined;
      return {
        job_id: jobId,
        name: file.name,
        path: file.path,
        extension: file.extension.toLowerCase(),
        size_bytes: file.size,
        last_modified_epoch: file.lastModified,
        sha256: file.hash,
        is_duplicate: dupInfo?.isDuplicate ?? false,
        duplicate_group: dupInfo?.duplicateGroup ?? null,
        duplicate_count: dupInfo?.duplicateCount ?? 1,
      };
    });

    const upsertResult = await this.db
      .from('scan_results')
      .upsert(rowsToUpsert, { onConflict: 'job_id,path' });

    if (upsertResult.error) {
      throw new ResultServiceError(500, 'DATABASE_ERROR', 'Failed to save scan results');
    }

    // Update earlier rows in the same duplicate groups if a new batch introduced matching duplicates
    const incomingPathSet = new Set(batchFiles.map((file) => file.path));
    for (const group of groups) {
      const earlierPaths = group.paths.filter((path) => !incomingPathSet.has(path));
      if (earlierPaths.length === 0) continue;

      const patchResult = await this.db
        .from('scan_results')
        .update({
          is_duplicate: true,
          duplicate_group: group.groupId,
          duplicate_count: group.count,
        })
        .eq('job_id', jobId)
        .in('path', earlierPaths);

      if (patchResult.error) {
        throw new ResultServiceError(500, 'DATABASE_ERROR', 'Failed to update duplicate groups');
      }
    }

    return {
      jobId: job.id,
      accepted: rowsToUpsert.length,
      duplicateGroupsFound: groups.length,
    };
  }

  async reportError(
    deviceId: string,
    jobId: string,
    input: ErrorReportInput,
  ): Promise<{
    jobId: string;
    recorded: boolean;
    jobStatus: JobStatus;
    markedFailed: boolean;
  }> {
    const job = await this.fetchJob(jobId);
    if (job.device_id !== deviceId) {
      throw new ResultServiceError(403, 'FORBIDDEN', 'Agent does not own this scan job');
    }

    const sanitizedType = sanitizeText(input.type, MAX_EVENT_TYPE_LENGTH).toLowerCase() || 'agent';
    const sanitizedMessage = sanitizeText(input.message, MAX_ERROR_MESSAGE_LENGTH) || 'Unspecified error';

    const shouldMarkFailed =
      FATAL_ERROR_TYPES.has(sanitizedType) &&
      (job.status === 'claimed' || job.status === 'running');

    let finalStatus: JobStatus = job.status;
    if (shouldMarkFailed) {
      const nowIso = new Date().toISOString();
      const updateResult = await this.db
        .from('scan_jobs')
        .update({
          status: 'failed',
          lease_until: null,
          completed_at: nowIso,
        })
        .eq('id', jobId)
        .eq('device_id', deviceId);

      if (updateResult.error) {
        throw new ResultServiceError(500, 'DATABASE_ERROR', 'Failed to update job failure state');
      }

      finalStatus = 'failed';
    }

    await this.recordJobEvent(jobId, 'error', sanitizedMessage, {
      errorType: sanitizedType,
      markedFailed: shouldMarkFailed,
    });

    return {
      jobId: job.id,
      recorded: true,
      jobStatus: finalStatus,
      markedFailed: shouldMarkFailed,
    };
  }

  async getJobResults(
    userId: string,
    jobId: string,
    query: GetJobResultsQuery,
  ): Promise<{
    job: {
      id: string;
      status: JobStatus;
      progress: number;
      filesScanned: number;
      bytesScanned: number;
      scanMode: string;
      targetPath: string;
      createdAt: string;
      startedAt: string | null;
      completedAt: string | null;
    };
    results: Array<{
      id: string;
      name: string;
      path: string;
      extension: string;
      sizeBytes: number;
      lastModifiedEpoch: number | null;
      sha256: string | null;
      isDuplicate: boolean;
      duplicateGroup: string | null;
      duplicateCount: number;
      createdAt: string;
    }>;
    duplicateGroups: DuplicateGroup[];
    summary: JobResultsSummary;
    page: number;
    limit: number;
    total: number;
  }> {
    const job = await this.fetchJob(jobId);
    if (job.user_id !== userId) {
      throw new ResultServiceError(403, 'FORBIDDEN', 'You do not own this scan job');
    }

    const from = (query.page - 1) * query.limit;
    const to = from + query.limit - 1;

    let resultsQuery = this.db
      .from('scan_results')
      .select('*', { count: 'exact' })
      .eq('job_id', jobId);

    if (query.duplicatesOnly) {
      resultsQuery = resultsQuery.eq('is_duplicate', true);
    }

    const { data, error, count } = await resultsQuery
      .order('size_bytes', { ascending: false })
      .order('path', { ascending: true })
      .range(from, to);

    if (error) {
      throw new ResultServiceError(500, 'DATABASE_ERROR', 'Failed to load scan results');
    }

    const parsedRecords = scanResultRecordSchema.array().safeParse(data ?? []);
    if (!parsedRecords.success) {
      throw new ResultServiceError(500, 'DATABASE_ERROR', 'Scan result records are invalid');
    }

    // Fetch hashed rows for accurate duplicate group derivation across the entire job
    const hashedResult = await this.db
      .from('scan_results')
      .select('path, size_bytes, sha256')
      .eq('job_id', jobId)
      .not('sha256', 'is', null);

    if (hashedResult.error) {
      throw new ResultServiceError(500, 'DATABASE_ERROR', 'Failed to compute duplicate groups');
    }

    const hashedRows = Array.isArray(hashedResult.data)
      ? (hashedResult.data as DuplicateSourceRow[])
      : [];
    const { groups, summary } = deriveDuplicateGroups(hashedRows);

    const totalCount = count ?? parsedRecords.data.length;
    const totalFiles = query.duplicatesOnly ? job.files_scanned || totalCount : totalCount;

    return {
      job: {
        id: job.id,
        status: job.status,
        progress: job.progress,
        filesScanned: job.files_scanned,
        bytesScanned: job.bytes_scanned,
        scanMode: job.scan_mode,
        targetPath: job.target_path,
        createdAt: job.created_at,
        startedAt: job.started_at,
        completedAt: job.completed_at,
      },
      results: parsedRecords.data.map((row: ScanResultRecord) => ({
        id: row.id,
        name: row.name,
        path: row.path,
        extension: row.extension,
        sizeBytes: row.size_bytes,
        lastModifiedEpoch: row.last_modified_epoch,
        sha256: row.sha256,
        isDuplicate: row.is_duplicate,
        duplicateGroup: row.duplicate_group,
        duplicateCount: row.duplicate_count,
        createdAt: row.created_at,
      })),
      duplicateGroups: groups,
      summary: {
        totalFiles,
        ...summary,
      },
      page: query.page,
      limit: query.limit,
      total: totalCount,
    };
  }
}
