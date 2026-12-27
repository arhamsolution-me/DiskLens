import { z } from 'zod';

export const MAX_RESULTS_BATCH_SIZE = 5000;
export const MAX_EVENT_TYPE_LENGTH = 64;
export const MAX_ERROR_MESSAGE_LENGTH = 1000;
export const MAX_PAGE_SIZE = 1000;

export const DISALLOWED_METADATA_KEYS = new Set([
  'content',
  'filecontent',
  'rawbytes',
  'raw_bytes',
  'bytes',
  'body',
  'data',
  'filedata',
  'file_data',
  'token',
  'accesstoken',
  'access_token',
  'refreshtoken',
  'refresh_token',
  'enrollmenttoken',
  'enrollment_token',
  'credential',
  'credentials',
  'password',
  'passwd',
  'secret',
  'apikey',
  'api_key',
  'authorization',
  'authheader',
  'auth_header',
  'privatekey',
  'private_key',
]);

export const JOB_STATUSES = [
  'queued',
  'claimed',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const AGENT_REPORT_STATUSES = [
  'started',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;
export type AgentReportStatus = (typeof AGENT_REPORT_STATUSES)[number];

export const FATAL_ERROR_TYPES = new Set([
  'fatal',
  'agent_fatal',
  'scanner_fatal',
]);

const SHA256_REGEX = /^[0-9a-f]{64}$/;

export const jobIdParamSchema = z.object({
  jobId: z.string().uuid('jobId must be a valid UUID'),
});

const normalizedAgentStatusSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
  z.enum(AGENT_REPORT_STATUSES),
);

export const progressReportSchema = z
  .object({
    jobId: z.string().uuid('jobId must be a valid UUID').optional(),
    status: normalizedAgentStatusSchema.optional(),
    progress: z.number().int('progress must be an integer').min(-1).max(100).optional(),
    upload: z.object({
      confirmed: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
      rate: z.number().nonnegative(),
      retrying: z.boolean(),
    }).strict().refine(v => v.confirmed <= v.total).optional(),
    percent: z.number().int('percent must be an integer').min(-1).max(100).optional(),
    filesScanned: z.number().int('filesScanned must be an integer').nonnegative().optional(),
    bytesScanned: z.number().int('bytesScanned must be an integer').nonnegative().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasProgress = data.progress !== undefined;
    const hasPercent = data.percent !== undefined;
    const hasStatus = data.status !== undefined;

    if (!hasProgress && !hasPercent && !hasStatus && !data.upload) {
      ctx.addIssue({
        code: 'custom',
        message: 'At least one of status, progress, or percent is required',
      });
      return;
    }

    if (hasProgress && hasPercent && data.progress !== data.percent) {
      ctx.addIssue({
        code: 'custom',
        path: ['progress'],
        message: 'progress and percent must match when both are provided',
      });
    }

    const reported = data.percent ?? data.progress;
    const isFailureOrCancel = data.status === 'failed' || data.status === 'cancelled';

    if (reported === -1 && !isFailureOrCancel) {
      ctx.addIssue({
        code: 'custom',
        path: [hasPercent ? 'percent' : 'progress'],
        message: 'Sentinel progress value -1 is only allowed for failed or cancelled status',
      });
    }
  });

export type ProgressReportInput = z.infer<typeof progressReportSchema>;

function hasDisallowedKey(value: unknown): string | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (DISALLOWED_METADATA_KEYS.has(key.toLowerCase())) {
      return key;
    }
  }

  return null;
}

const allowedFileMetadataSchema = z
  .object({
    name: z.string().trim().min(1, 'name is required').max(512, 'name is too long'),
    path: z.string().min(1, 'path is required').max(4096, 'path is too long').refine(v => !!v.trim()),
    extension: z.string().trim().optional().default('').transform((v) => v.slice(0, 64)),
    size: z.number().int('size must be an integer').nonnegative('size must be non-negative'),
    lastModified: z
      .number()
      .int('lastModified must be an integer')
      .nonnegative('lastModified must be non-negative')
      .nullable()
      .optional()
      .default(null),
    hash: z
      .preprocess(
        (value) => {
          if (value === '' || value === undefined || value === null) return null;
          return typeof value === 'string' ? value.trim().toLowerCase() : value;
        },
        z.string().regex(SHA256_REGEX, 'hash must be a 64-character lowercase SHA-256 hex digest').nullable(),
      )
      .default(null),
    isDuplicate: z.boolean().optional().default(false),
    duplicateGroup: z
      .preprocess(
        (value) => {
          if (value === '' || value === undefined || value === null) return null;
          return typeof value === 'string' ? value.trim() : value;
        },
        z.string().max(128, 'duplicateGroup is too long').nullable(),
      )
      .default(null),
    duplicateCount: z.number().int('duplicateCount must be an integer').min(1).optional().default(1),
  })
  .strict();

export const resultFileItemSchema = z.unknown().superRefine((value, ctx) => {
  const disallowed = hasDisallowedKey(value);
  if (disallowed) {
    ctx.addIssue({
      code: 'custom',
      path: [disallowed],
      message: `Disallowed content or credential field "${disallowed}" is not permitted`,
    });
  }
}).pipe(allowedFileMetadataSchema);

export type ResultFileItemInput = z.infer<typeof resultFileItemSchema>;

export const resultsReportSchema = z
  .object({
    jobId: z.string().uuid('jobId must be a valid UUID').optional(),
    files: z
      .array(resultFileItemSchema)
      .max(MAX_RESULTS_BATCH_SIZE, `files batch must not exceed ${MAX_RESULTS_BATCH_SIZE} items`),
  })
  .strict();

export type ResultsReportInput = z.infer<typeof resultsReportSchema>;

export const errorReportSchema = z
  .object({
    type: z
      .string()
      .trim()
      .min(1, 'type is required')
      .max(MAX_EVENT_TYPE_LENGTH, `type must not exceed ${MAX_EVENT_TYPE_LENGTH} characters`),
    message: z
      .string()
      .trim()
      .min(1, 'message is required')
      .max(2000, 'message must not exceed 2000 characters'),
  })
  .strict();

export type ErrorReportInput = z.infer<typeof errorReportSchema>;

export const getJobResultsQuerySchema = z.object({
  dashboard: z.literal('true').optional(),
  cursor: z.string().uuid().optional(),
  recordsOnly: z.literal('true').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(50),
  duplicatesOnly: z
    .preprocess((value) => {
      if (value === undefined || value === '') return false;
      if (typeof value === 'boolean') return value;
      if (typeof value === 'string') {
        const lower = value.trim().toLowerCase();
        if (lower === 'true' || lower === '1') return true;
        if (lower === 'false' || lower === '0') return false;
      }
      return value;
    }, z.boolean())
    .default(false),
});

export type GetJobResultsQuery = z.infer<typeof getJobResultsQuerySchema>;

export const scanJobForReportSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  device_id: z.string().uuid(),
  scan_mode: z.string(),
  target_path: z.string(),
  status: z.enum(JOB_STATUSES),
  progress: z.number().int().min(0).max(100),
  files_scanned: z.number().int().nonnegative(),
  bytes_scanned: z.number().int().nonnegative(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
});

export type ScanJobForReport = z.infer<typeof scanJobForReportSchema>;

export const scanResultRecordSchema = z.object({
  id: z.string().uuid(),
  job_id: z.string().uuid(),
  name: z.string(),
  path: z.string(),
  extension: z.string(),
  size_bytes: z.number().int().nonnegative(),
  last_modified_epoch: z.number().int().nonnegative().nullable(),
  sha256: z.string().regex(SHA256_REGEX).nullable(),
  is_duplicate: z.boolean(),
  duplicate_group: z.string().nullable(),
  duplicate_count: z.number().int().min(1),
  created_at: z.string(),
});

export type ScanResultRecord = z.infer<typeof scanResultRecordSchema>;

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
