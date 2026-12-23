import { z } from 'zod';

export const SUPPORTED_SCAN_MODES = [
  'quick_scan',
  'custom_scan',
  'full_scan',
  'scheduled_scan',
] as const;
export type ScanMode = (typeof SUPPORTED_SCAN_MODES)[number];

export const scanOptionsSchema = z
  .object({
    includeHidden: z.boolean().optional().default(true),
    hashDuplicates: z.boolean().optional().default(true),
    ignorePackages: z.boolean().optional().default(true),
  })
  .optional()
  .default({ includeHidden: true, hashDuplicates: true, ignorePackages: true });

export type ScanOptions = z.infer<typeof scanOptionsSchema>;

export const createJobSchema = z
  .object({
    deviceId: z.string().uuid('deviceId must be a valid UUID'),
    scanMode: z.enum(SUPPORTED_SCAN_MODES),
    targetPath: z.string().trim().max(1024, 'targetPath is too long').default(''),
    fullScanApproved: z.boolean().optional().default(false),
    options: scanOptionsSchema,
  })
  .refine(
    (data) =>
      data.scanMode === 'quick_scan' ||
      data.scanMode === 'full_scan' ||
      data.targetPath.length > 0,
    {
      message: 'targetPath is required for this scan mode',
      path: ['targetPath'],
    },
  )
  .refine((data) => data.scanMode !== 'full_scan' || data.fullScanApproved, {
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
  command: 'scan';
  path: string;
  scanMode: ScanMode;
  userPermission: boolean;
  options: {
    includeHidden: boolean;
    hashDuplicates: boolean;
    ignorePackages: boolean;
  };
}

export const scanJobRecordSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  device_id: z.string().uuid(),
  scan_mode: z.enum(SUPPORTED_SCAN_MODES),
  target_path: z.string(),
  full_scan_approved: z.boolean(),
  options: z
    .object({
      includeHidden: z.boolean().default(true),
      hashDuplicates: z.boolean().default(true),
      ignorePackages: z.boolean().default(true),
    })
    .optional()
    .default({ includeHidden: true, hashDuplicates: true, ignorePackages: true }),
  status: z.enum([
    'queued',
    'claimed',
    'running',
    'completed',
    'failed',
    'cancelled',
  ]),
  progress: z.number().int().min(0).max(100),
  files_scanned: z.number().int().nonnegative(),
  bytes_scanned: z.number().int().nonnegative(),
  lease_until: z.string().nullable(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
});

export type ScanJobRecord = z.infer<typeof scanJobRecordSchema>;

export function toAgentJobPayload(job: ScanJobRecord): AgentJobPayload {
  return {
    jobId: job.id,
    command: 'scan',
    path: job.target_path,
    scanMode: job.scan_mode,
    userPermission: job.full_scan_approved,
    options: job.options ?? {
      includeHidden: true,
      hashDuplicates: true,
      ignorePackages: true,
    },
  };
}
