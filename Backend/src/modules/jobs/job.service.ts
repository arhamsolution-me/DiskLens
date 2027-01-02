import { z } from 'zod';
import { deleteScanJob, type ScanDeletionOutcome } from '../results/bulk.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AgentJobPayload,
  CreateJobInput,
  ListJobsQuery,
  ScanJobRecord,
} from './job.schemas.ts';
import {
  scanJobRecordSchema,
  toAgentJobPayload,
} from './job.schemas.ts';

export class JobServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(
    statusCode: number,
    code: string,
    message: string
  ) {
    super(message);
    this.name = 'JobServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface SupabaseQueryResult {
  data: unknown;
  error: unknown;
  count?: number | null;
}

export interface SupabaseQueryBuilder {
  select(
    columns: string,
    options?: { count?: 'exact' },
  ): SupabaseQueryBuilder;
  eq(column: string, value: unknown): SupabaseQueryBuilder;
  maybeSingle(): PromiseLike<SupabaseQueryResult>;
  insert(values: Record<string, unknown>): SupabaseQueryBuilder;
  single(): PromiseLike<SupabaseQueryResult>;
  order(
    column: string,
    options: { ascending: boolean },
  ): SupabaseQueryBuilder;
  range(from: number, to: number): PromiseLike<SupabaseQueryResult>;
  update(values: Record<string, unknown>): SupabaseQueryBuilder;
  delete(): SupabaseQueryBuilder;
}

export interface SupabaseLikeClient {
  deleteScanJob?(jobId: string, userId: string): Promise<ScanDeletionOutcome | null>;
  from(table: string): SupabaseQueryBuilder;
  rpc(
    functionName: string,
    params: Record<string, unknown>,
  ): PromiseLike<SupabaseQueryResult>;
}

export function createSupabaseJobsClient(client: SupabaseClient): SupabaseLikeClient {
  return {
    deleteScanJob,
    from(table: string): SupabaseQueryBuilder {
      return client.from(table) as unknown as SupabaseQueryBuilder;
    },
    rpc(functionName: string, params: Record<string, unknown>) {
      return client.rpc(functionName, params as never) as unknown as PromiseLike<SupabaseQueryResult>;
    },
  };
}

const deviceOwnershipSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  revoked_at: z.string().nullable(),
});

export class JobService {
  private readonly db: SupabaseLikeClient;

  constructor(db: SupabaseLikeClient) {
    this.db = db;
  }

  async createJob(userId: string, input: CreateJobInput): Promise<ScanJobRecord> {
    const deviceResult = await this.db
      .from('devices')
      .select('id, user_id, revoked_at')
      .eq('id', input.deviceId)
      .maybeSingle();

    if (deviceResult.error) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to verify device ownership');
    }

    if (deviceResult.data === null) {
      throw new JobServiceError(404, 'DEVICE_NOT_FOUND', 'Device not found');
    }

    const device = deviceOwnershipSchema.safeParse(deviceResult.data);
    if (!device.success) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Device record is invalid');
    }

    if (device.data.user_id !== userId) {
      throw new JobServiceError(403, 'FORBIDDEN', 'You do not own this device');
    }

    if (device.data.revoked_at !== null) {
      throw new JobServiceError(409, 'DEVICE_REVOKED', 'Cannot create a job for a revoked device');
    }

    const jobResult = await this.db
      .from('scan_jobs')
      .insert({
        user_id: userId,
        device_id: input.deviceId,
        scan_mode: input.scanMode,
        target_path: input.targetPath,
        full_scan_approved: input.fullScanApproved,
        options: input.options,
        status: 'queued',
      })
      .select('*')
      .single();

    if (jobResult.error || jobResult.data === null) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to create scan job');
    }

    const job = scanJobRecordSchema.safeParse(jobResult.data);
    if (!job.success) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Scan job record is invalid');
    }

    return job.data;
  }

  async listJobs(
    userId: string,
    query: ListJobsQuery
  ): Promise<{ jobs: ScanJobRecord[]; page: number; limit: number; total: number }> {
    const from = (query.page - 1) * query.limit;
    const to = from + query.limit - 1;

    let req = this.db
      .from('scan_jobs')
      .select('*', { count: 'exact' })
      .eq('user_id', userId);

    if (query.status) {
      req = req.eq('status', query.status);
    }

    const { data, error, count } = await req
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to fetch scan jobs');
    }

    const jobs = scanJobRecordSchema.array().safeParse(data ?? []);
    if (!jobs.success) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Scan job records are invalid');
    }

    return {
      jobs: jobs.data,
      page: query.page,
      limit: query.limit,
      total: count ?? 0,
    };
  }

  async cancelJob(userId: string, jobId: string): Promise<ScanJobRecord> {
    if (!z.string().uuid().safeParse(jobId).success) {
      throw new JobServiceError(400, 'VALIDATION_ERROR', 'jobId must be a valid UUID');
    }

    const existing = await this.db
      .from('scan_jobs')
      .select('*')
      .eq('id', jobId)
      .maybeSingle();

    if (existing.error) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to load scan job');
    }
    if (!existing.data) {
      throw new JobServiceError(404, 'JOB_NOT_FOUND', 'Scan job not found');
    }

    const parsedExisting = scanJobRecordSchema.safeParse(existing.data);
    if (!parsedExisting.success) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Scan job record is invalid');
    }
    if (parsedExisting.data.user_id !== userId) {
      throw new JobServiceError(403, 'FORBIDDEN', 'You do not own this scan job');
    }
    if (parsedExisting.data.status === 'completed' || parsedExisting.data.status === 'cancelled') {
      return parsedExisting.data;
    }

    const updated = await this.db
      .from('scan_jobs')
      .update({
        status: 'cancelled',
        lease_until: null,
        completed_at: new Date().toISOString(),
      })
      .eq('id', jobId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (updated.error || !updated.data) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to cancel scan job');
    }

    const parsedUpdated = scanJobRecordSchema.safeParse(updated.data);
    if (!parsedUpdated.success) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Updated scan job record is invalid');
    }
    return parsedUpdated.data;
  }

  async deleteJob(userId: string, jobId: string): Promise<{ jobId: string; deleted: boolean }> {
    if (!z.string().uuid().safeParse(jobId).success) {
      throw new JobServiceError(400, 'VALIDATION_ERROR', 'jobId must be a valid UUID');
    }

    const direct = await this.db.deleteScanJob?.(jobId, userId);
    if (direct != null) {
      if (direct === 'missing') throw new JobServiceError(404, 'JOB_NOT_FOUND', 'Scan job not found');
      if (direct === 'forbidden') throw new JobServiceError(403, 'FORBIDDEN', 'You do not own this scan job');
      if (direct === 'active') throw new JobServiceError(409, 'JOB_ACTIVE', 'Cancel this scan first, then delete it');
      return { jobId, deleted: true };
    }

    const existing = await this.db
      .from('scan_jobs')
      .select('id, user_id, status')
      .eq('id', jobId)
      .maybeSingle();

    if (existing.error) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to load scan job');
    }
    if (!existing.data) {
      throw new JobServiceError(404, 'JOB_NOT_FOUND', 'Scan job not found');
    }
    const row = existing.data as { id: string; user_id: string; status: string };
    if (row.user_id !== userId) {
      throw new JobServiceError(403, 'FORBIDDEN', 'You do not own this scan job');
    }
    if (row.status === 'running') {
      throw new JobServiceError(
        409,
        'JOB_ACTIVE',
        'Cancel this scan first, then delete it'
      );
    }

    // scan_results, job_events and trash_requests cascade via FK
    const deleted = await this.db
      .from('scan_jobs')
      .delete()
      .eq('id', jobId)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();

    if (deleted.error) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to delete scan job');
    }
    return { jobId, deleted: Boolean(deleted.data) };
  }

  async claimNextJob(deviceId: string, leaseSeconds = 300): Promise<AgentJobPayload | null> {
    const { data, error } = await this.db.rpc('claim_next_scan_job', {
      p_device_id: deviceId,
      p_lease_seconds: leaseSeconds,
    });

    if (error) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to claim next scan job');
    }

    const rows = Array.isArray(data) ? data : data ? [data] : [];
    if (rows.length === 0) {
      return null;
    }

    const job = scanJobRecordSchema.safeParse(rows[0]);
    if (!job.success) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Claimed scan job record is invalid');
    }

    return toAgentJobPayload(job.data);
  }

  async getAgentJobStatus(deviceId: string, jobId: string): Promise<{ jobId: string; status: string }> {
    if (!z.string().uuid().safeParse(jobId).success) {
      throw new JobServiceError(400, 'VALIDATION_ERROR', 'jobId must be a valid UUID');
    }

    const res = await this.db
      .from('scan_jobs')
      .select('id, device_id, status')
      .eq('id', jobId)
      .maybeSingle();

    if (res.error) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to fetch scan job status');
    }
    if (!res.data) {
      throw new JobServiceError(404, 'JOB_NOT_FOUND', 'Scan job not found');
    }
    const row = res.data as { id: string; device_id: string; status: string };
    if (row.device_id !== deviceId) {
      throw new JobServiceError(403, 'FORBIDDEN', 'Agent does not own this scan job');
    }
    return { jobId: row.id, status: row.status };
  }
}
