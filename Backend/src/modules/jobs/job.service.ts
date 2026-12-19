import {
  AgentJobPayload,
  CreateJobInput,
  ListJobsQuery,
  ScanJobRecord,
  toAgentJobPayload,
} from './job.schemas';

export class JobServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'JobServiceError';
  }
}

export interface SupabaseLikeClient {
  from: (table: string) => any;
  rpc: (fn: string, params: Record<string, unknown>) => Promise<{ data: any; error: any }>;
}

export class JobService {
  constructor(private readonly db: SupabaseLikeClient) {}

  async createJob(userId: string, input: CreateJobInput): Promise<ScanJobRecord> {
    const { data: device, error: deviceError } = await this.db
      .from('devices')
      .select('id, user_id, revoked_at')
      .eq('id', input.deviceId)
      .maybeSingle();

    if (deviceError) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to verify device ownership');
    }

    if (!device) {
      throw new JobServiceError(404, 'DEVICE_NOT_FOUND', 'Device not found');
    }

    if (device.user_id !== userId) {
      throw new JobServiceError(403, 'FORBIDDEN', 'You do not own this device');
    }

    if (device.revoked_at) {
      throw new JobServiceError(409, 'DEVICE_REVOKED', 'Cannot create a job for a revoked device');
    }

    const { data: job, error: insertError } = await this.db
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

    if (insertError || !job) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to create scan job');
    }

    return job as ScanJobRecord;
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
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (query.status) {
      req = req.eq('status', query.status);
    }

    const { data, error, count } = await req;

    if (error) {
      throw new JobServiceError(500, 'DATABASE_ERROR', 'Failed to fetch scan jobs');
    }

    return {
      jobs: (data ?? []) as ScanJobRecord[],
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

    return toAgentJobPayload(rows[0] as ScanJobRecord);
  }
}
