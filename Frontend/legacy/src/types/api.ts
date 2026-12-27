/**
 * Wire types for the DiskLens Express API (Backend/src/modules).
 *
 * These mirror the real response contracts on DiskLens-dev / fb46c8e:
 * - Jobs endpoints use page/limit pagination (there is no offset parameter).
 * - scan_jobs and trash_requests rows are returned in snake_case because the
 *   Backend selects table rows directly.
 * - Result items, duplicate groups, devices and summaries are mapped to
 *   camelCase by the Backend services.
 */

export interface HealthResponse {
  status: 'ok';
}

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  };
}

/* -------------------------------------------------------------------------- */
/* Shared unions                                                              */
/* -------------------------------------------------------------------------- */

export type JobStatus =
  | 'queued'
  | 'claimed'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type ScanMode = 'quick_scan' | 'custom_scan' | 'full_scan' | 'scheduled_scan';

export type DeviceStatus = 'registered' | 'paired' | 'online' | 'offline' | 'revoked';

export type TrashRequestStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'completed'
  | 'partial'
  | 'rejected'
  | 'failed';

/* -------------------------------------------------------------------------- */
/* Agents & pairing                                                           */
/* -------------------------------------------------------------------------- */

export interface AgentDevice {
  id: string;
  userId: string;
  installationId: string;
  deviceName: string;
  osName: string;
  agentVersion: string;
  status: DeviceStatus;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export interface ListAgentsResponse {
  devices: AgentDevice[];
}

/** Response from POST /api/pairing-codes (5 minute TTL). */
export interface PairingCode {
  code: string;
  expiresAt: string;
}

/* -------------------------------------------------------------------------- */
/* Scan jobs                                                                  */
/* -------------------------------------------------------------------------- */

export interface ScanOptions {
  includeHidden: boolean;
  hashDuplicates: boolean;
  ignorePackages: boolean;
}

export interface CreateJobRequest {
  deviceId: string;
  scanMode: ScanMode;
  targetPath?: string;
  fullScanApproved?: boolean;
  options?: Partial<ScanOptions>;
}

/**
 * Row shape returned by POST /api/jobs, GET /api/jobs and DELETE /api/jobs/:jobId.
 * Keys follow the scan_jobs table columns (snake_case).
 */
export interface ScanJobRecord {
  id: string;
  user_id: string;
  device_id: string;
  scan_mode: ScanMode;
  target_path: string;
  full_scan_approved: boolean;
  options?: ScanOptions;
  status: JobStatus;
  progress: number;
  files_scanned: number;
  bytes_scanned: number;
  lease_until: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface CreateJobResponse {
  job: ScanJobRecord;
}

export interface ListJobsParams {
  page?: number;
  limit?: number;
  status?: JobStatus;
}

export interface ListJobsResponse {
  jobs: ScanJobRecord[];
  page: number;
  limit: number;
  total: number;
}

export interface CancelJobResponse {
  job: ScanJobRecord;
}

/* -------------------------------------------------------------------------- */
/* Results                                                                    */
/* -------------------------------------------------------------------------- */

export interface ResultJob {
  id: string;
  status: JobStatus;
  progress: number;
  filesScanned: number;
  bytesScanned: number;
  scanMode: ScanMode;
  targetPath: string;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface ScanResultItem {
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
}

export interface DuplicateGroup {
  groupId: string;
  hash: string;
  sizeBytes: number;
  count: number;
  paths: string[];
}

export interface JobResultsSummary {
  totalFiles: number;
  totalDuplicateGroups: number;
  totalDuplicateFiles: number;
  reclaimableBytes: number;
}

export interface GetJobResultsParams {
  page?: number;
  limit?: number;
  duplicatesOnly?: boolean;
}

export interface GetJobResultsResponse {
  job: ResultJob;
  results: ScanResultItem[];
  duplicateGroups: DuplicateGroup[];
  summary: JobResultsSummary;
  page: number;
  limit: number;
  total: number;
}

/* -------------------------------------------------------------------------- */
/* Trash requests                                                             */
/* -------------------------------------------------------------------------- */

export interface TrashRequestItem {
  path: string;
  name: string;
  sizeBytes: number;
  sha256: string;
  duplicateGroup: string;
}

export interface TrashFailedItem {
  path: string;
  reason: string;
}

/** Row shape returned by the trash endpoints (snake_case table columns). */
export interface TrashRequestRecord {
  id: string;
  user_id: string;
  device_id: string;
  job_id: string;
  items: TrashRequestItem[];
  status: TrashRequestStatus;
  moved_paths: string[];
  failed_items: TrashFailedItem[];
  created_at: string;
  claimed_at: string | null;
  completed_at: string | null;
}

/** Body for POST /api/duplicates/trash (1–200 paths). */
export interface CreateTrashRequest {
  jobId: string;
  paths: string[];
}

export interface CreateTrashResponse {
  request: TrashRequestRecord;
}

export interface ListTrashParams {
  jobId?: string;
  limit?: number;
}

export interface ListTrashResponse {
  requests: TrashRequestRecord[];
}
