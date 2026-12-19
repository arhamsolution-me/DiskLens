import { z } from 'zod';

export const SUPPORTED_SCAN_MODES = ['quick', 'full', 'custom', 'duplicates'] as const;
export type ScanMode = (typeof SUPPORTED_SCAN_MODES)[number];

export const createJobSchema = z
  .object({
    deviceId: z.string().uuid('deviceId must be a valid UUID'),
    scanMode: z.enum(SUPPORTED_SCAN_MODES, {
      errorMap: () => ({ message: `scanMode must be one of: ${SUPPORTED_SCAN_MODES.join(', ')}` }),
    }),
    targetPath: z.string().trim().min(1, 'targetPath is required').max(1024, 'targetPath is too long'),
    fullScanApproved: z.boolean().optional().default(false),
  })
  .refine((data) => data.scanMode !== 'full' || data.fullScanApproved === true, {
    message: 'fullScanApproved must be true when scanMode is full',
    path: ['fullScanApproved'],
  });

export type CreateJobInput = z.infer<typeof createJobSchema>;

export const listJobsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['queued', 'claimed', 'running', 'completed', 'failed', 'cancelled']).optional(),
});

export type ListJobsQuery = z.infer<typeof listJobsQuerySchema>;

export interface AgentJobPayload {
  jobId: string;
  command: 'start_scan';
  path: string;
  scanMode: ScanMode;
  userPermission: boolean;
}

export interface ScanJobRecord {
  id: string;
  user_id: string;
  device_id: string;
  scan_mode: ScanMode;
  target_path: string;
  full_scan_approved: boolean;
  status: 'queued' | 'claimed' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  files_scanned: number;
  bytes_scanned: number;
  lease_until: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export function toAgentJobPayload(job: ScanJobRecord): AgentJobPayload {
  return {
    jobId: job.id,
    command: 'start_scan',
    path: job.target_path,
    scanMode: job.scan_mode,
    userPermission: job.full_scan_approved,
  };
}
