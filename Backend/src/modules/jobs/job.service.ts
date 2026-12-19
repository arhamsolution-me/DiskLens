import { z } from 'zod';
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
}

export interface SupabaseLikeClient {
  from(table: string): SupabaseQueryBuilder;
  rpc(
    functionName: string,
    params: Record<string, unknown>,
  ): PromiseLike<SupabaseQueryResult>;
}

export function createSupabaseJobsClient(client: SupabaseClient): SupabaseLikeClient {
  return {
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
}
