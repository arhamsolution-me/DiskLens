import type { SupabaseClient } from '@supabase/supabase-js';
import { logSecurityEvent } from '../../middleware/security-logger.ts';
import type {
  AgentTrashResultInput,
  CreateTrashRequestInput,
  ListTrashQuery,
  TrashItem,
  TrashRequestRecord,
} from './trash.schemas.ts';
import { humanizeFailedItems } from './trash.messages.ts';

export class TrashServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'TrashServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface ScanJobRow {
  id: string;
  user_id: string;
  device_id: string;
  status: string;
}

interface DeviceRow {
  id: string;
  user_id: string;
  revoked_at: string | null;
}

interface ScanResultRow {
  id: string;
  path: string;
  name: string;
  size_bytes: number;
  sha256: string | null;
  is_duplicate: boolean;
  duplicate_group: string | null;
  duplicate_count: number;
}

function hasUnsafePathTraversal(filePath: string): boolean {
  if (filePath.includes('\0')) return true;
  const parts = filePath.replace(/\\/g, '/').split('/');
  return parts.some((p) => p === '..');
}

export class TrashService {
  private readonly db: SupabaseClient;

  constructor(db: SupabaseClient) {
    this.db = db;
  }

  async createTrashRequest(
    userId: string,
    input: CreateTrashRequestInput,
  ): Promise<TrashRequestRecord> {
    const uniquePaths = [...new Set(input.paths)];
    for (const p of uniquePaths) {
      if (hasUnsafePathTraversal(p)) {
        throw new TrashServiceError(400, 'INVALID_PATH', 'Unsafe file path rejected');
      }
    }

    const jobRes = await this.db
      .from('scan_jobs')
      .select('id, user_id, device_id, status')
      .eq('id', input.jobId)
      .maybeSingle();

    if (jobRes.error) {
      throw new TrashServiceError(500, 'DATABASE_ERROR', 'Failed to load scan job');
    }
    const job = jobRes.data as ScanJobRow | null;
    if (!job) {
      throw new TrashServiceError(404, 'JOB_NOT_FOUND', 'Scan job not found');
    }
    if (job.user_id !== userId) {
      throw new TrashServiceError(403, 'FORBIDDEN', 'You do not own this scan job');
    }
    if (job.status !== 'completed') {
      throw new TrashServiceError(409, 'JOB_NOT_COMPLETED', 'Scan must be completed before removing duplicates');
    }

    const deviceRes = await this.db
      .from('devices')
      .select('id, user_id, revoked_at')
      .eq('id', job.device_id)
      .maybeSingle();

    if (deviceRes.error) {
      throw new TrashServiceError(500, 'DATABASE_ERROR', 'Failed to verify paired device');
    }
    const device = deviceRes.data as DeviceRow | null;
    if (!device || device.user_id !== userId) {
      throw new TrashServiceError(403, 'FORBIDDEN', 'You do not own the paired device');
    }
    if (device.revoked_at !== null) {
      throw new TrashServiceError(409, 'DEVICE_REVOKED', 'Paired device is revoked');
    }

    // Load all hashed results for this job so duplicate groups & "keep at least 1 copy" are enforced server-side
    const resultsRes = await this.db
      .from('scan_results')
      .select('id, path, name, size_bytes, sha256, is_duplicate, duplicate_group, duplicate_count')
      .eq('job_id', input.jobId)
      .not('sha256', 'is', null);

    if (resultsRes.error) {
      throw new TrashServiceError(500, 'DATABASE_ERROR', 'Failed to load duplicate records');
    }
    const allHashed = (resultsRes.data ?? []) as ScanResultRow[];

    const byPath = new Map<string, ScanResultRow>();
    const groupCounts = new Map<string, ScanResultRow[]>();
    for (const row of allHashed) {
      byPath.set(row.path, row);
      if (!row.sha256) continue;
      const gKey = `${row.size_bytes}:${row.sha256}`;
      const list = groupCounts.get(gKey) ?? [];
      list.push(row);
      groupCounts.set(gKey, list);
    }

    const verifiedItems: TrashItem[] = [];
    const selectedByGroup = new Map<string, number>();

    for (const reqPath of uniquePaths) {
      const row = byPath.get(reqPath);
      if (!row || !row.sha256) {
        throw new TrashServiceError(
          400,
          'INVALID_DUPLICATE_PATH',
          'One or more selected files were not found as hashed duplicates in this scan',
        );
      }
      const gKey = `${row.size_bytes}:${row.sha256}`;
      const groupRows = groupCounts.get(gKey) ?? [];
      if (groupRows.length < 2) {
        throw new TrashServiceError(
          409,
          'NOT_A_DUPLICATE',
          'Only files with at least two identical copies can be moved to Trash',
        );
      }
      const countInGroup = (selectedByGroup.get(gKey) ?? 0) + 1;
      if (countInGroup >= groupRows.length) {
        throw new TrashServiceError(
          409,
          'MUST_KEEP_ONE_COPY',
          'At least one copy of every duplicate group must be kept',
        );
      }
      selectedByGroup.set(gKey, countInGroup);

      verifiedItems.push({
        path: row.path,
        name: row.name,
        sizeBytes: Number(row.size_bytes) || 0,
        sha256: row.sha256,
        duplicateGroup: row.duplicate_group || row.sha256,
      });
    }

    const insertRes = await this.db
      .from('trash_requests')
      .insert({
        user_id: userId,
        device_id: job.device_id,
        job_id: job.id,
        items: verifiedItems,
        status: 'pending',
      })
      .select('*')
      .single();

    if (insertRes.error || !insertRes.data) {
      throw new TrashServiceError(500, 'DATABASE_ERROR', 'Failed to create trash request');
    }

    const created = insertRes.data as TrashRequestRecord;

    await this.db.from('job_events').insert({
      job_id: job.id,
      event_type: 'trash_requested',
      message: `Trash request queued for ${verifiedItems.length} duplicate file(s) awaiting local approval`,
      metadata: {
        requestId: created.id,
        fileCount: verifiedItems.length,
      },
    });

    logSecurityEvent({
      eventType: 'trash_request_created',
      userOrDeviceRef: `${userId}:${job.device_id}`,
      result: 'success',
      detail: `queued:${verifiedItems.length}`,
    });

    return created;
  }

  async listTrashRequests(
    userId: string,
    query: ListTrashQuery,
  ): Promise<{ requests: TrashRequestRecord[] }> {
    let req = this.db
      .from('trash_requests')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(query.limit);

    if (query.jobId) {
      req = req.eq('job_id', query.jobId);
    }

    const { data, error } = await req;
    if (error) {
      throw new TrashServiceError(500, 'DATABASE_ERROR', 'Failed to load trash requests');
    }
    const requests = ((data ?? []) as TrashRequestRecord[]).map((request) => ({
      ...request,
      failed_items: humanizeFailedItems(request.failed_items),
    }));
    return { requests };
  }

  async claimNextTrashRequest(deviceId: string): Promise<{
    requestId: string;
    jobId: string;
    items: TrashItem[];
  } | null> {
    const { data, error } = await this.db.rpc('claim_next_trash_request', {
      p_device_id: deviceId,
    });
    if (error) {
      throw new TrashServiceError(500, 'DATABASE_ERROR', 'Failed to claim next trash request');
    }
    const rows = Array.isArray(data) ? data : data ? [data] : [];
    if (rows.length === 0) return null;

    const record = rows[0] as TrashRequestRecord;
    return {
      requestId: record.id,
      jobId: record.job_id,
      items: Array.isArray(record.items) ? record.items : [],
    };
  }

  async reportTrashResult(
    deviceId: string,
    requestId: string,
    input: AgentTrashResultInput,
  ): Promise<TrashRequestRecord> {
    const existingRes = await this.db
      .from('trash_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (existingRes.error) {
      throw new TrashServiceError(500, 'DATABASE_ERROR', 'Failed to load trash request');
    }
    const existing = existingRes.data as TrashRequestRecord | null;
    if (!existing) {
      throw new TrashServiceError(404, 'REQUEST_NOT_FOUND', 'Trash request not found');
    }
    if (existing.device_id !== deviceId) {
      throw new TrashServiceError(403, 'FORBIDDEN', 'Agent does not own this trash request');
    }
    if (existing.status !== 'awaiting_approval' && existing.status !== 'pending') {
      if (existing.status === input.status) {
        return existing;
      }
      throw new TrashServiceError(409, 'REQUEST_ALREADY_RESOLVED', 'Trash request is already resolved');
    }

    const allowedPaths = new Set((existing.items ?? []).map((it) => it.path));
    const movedPaths = [...new Set(input.movedPaths.filter((p) => allowedPaths.has(p)))];
    const failedItems = humanizeFailedItems(
      input.failedItems.filter((fi) => allowedPaths.has(fi.path)),
    );

    // Delete moved rows one by one with .eq('path', ...) to avoid both PostgREST 1000-row cap and .in() escaping bugs
    if (movedPaths.length > 0) {
      for (const movedPath of movedPaths) {
        const delRes = await this.db
          .from('scan_results')
          .delete()
          .eq('job_id', existing.job_id)
          .eq('path', movedPath);

        if (delRes.error) {
          throw new TrashServiceError(500, 'DATABASE_ERROR', 'Failed to update scan results after trash');
        }
      }

      const affectedHashes = [
        ...new Set(
          (existing.items ?? [])
            .filter((it) => movedPaths.includes(it.path))
            .map((it) => it.sha256),
        ),
      ];

      if (affectedHashes.length > 0) {
        const remRes = await this.db
          .from('scan_results')
          .select('id, path, size_bytes, sha256')
          .eq('job_id', existing.job_id)
          .in('sha256', affectedHashes);

        if (!remRes.error && Array.isArray(remRes.data)) {
          const buckets = new Map<string, string[]>();
          for (const row of remRes.data as Array<{ id: string; size_bytes: number; sha256: string | null }>) {
            if (!row.sha256) continue;
            const key = `${row.size_bytes}:${row.sha256}`;
            const ids = buckets.get(key) ?? [];
            ids.push(row.id);
            buckets.set(key, ids);
          }

          for (const [key, ids] of buckets.entries()) {
            const hash = key.split(':')[1] ?? null;
            if (ids.length <= 1) {
              await this.db
                .from('scan_results')
                .update({
                  is_duplicate: false,
                  duplicate_group: null,
                  duplicate_count: 1,
                })
                .in('id', ids);
            } else {
              await this.db
                .from('scan_results')
                .update({
                  is_duplicate: true,
                  duplicate_group: hash,
                  duplicate_count: ids.length,
                })
                .in('id', ids);
            }
          }
        }
      }
    }

    const updateRes = await this.db
      .from('trash_requests')
      .update({
        status: input.status,
        moved_paths: movedPaths,
        failed_items: failedItems,
        completed_at: new Date().toISOString(),
      })
      .eq('id', requestId)
      .eq('device_id', deviceId)
      .select('*')
      .single();

    if (updateRes.error || !updateRes.data) {
      throw new TrashServiceError(500, 'DATABASE_ERROR', 'Failed to save trash request outcome');
    }

    const updated = updateRes.data as TrashRequestRecord;

    await this.db.from('job_events').insert({
      job_id: existing.job_id,
      event_type: `trash_${input.status}`,
      message: `Trash request ${input.status}: ${movedPaths.length} moved, ${failedItems.length} failed`,
      metadata: {
        requestId,
        movedCount: movedPaths.length,
        failedCount: failedItems.length,
      },
    });

    logSecurityEvent({
      eventType: 'trash_request_resolved',
      userOrDeviceRef: `${existing.user_id}:${deviceId}`,
      result: input.status === 'rejected' ? 'refused' : input.status === 'failed' ? 'failure' : 'success',
      detail: `${input.status}:moved=${movedPaths.length}:failed=${failedItems.length}`,
    });

    return updated;
  }
}
