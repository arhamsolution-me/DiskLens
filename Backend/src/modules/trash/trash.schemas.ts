import { z } from 'zod';

const SHA256_REGEX = /^[0-9a-f]{64}$/;

export const trashRequestIdParamSchema = z.object({
  requestId: z.string().uuid('requestId must be a valid UUID'),
});

export const createTrashRequestSchema = z
  .object({
    jobId: z.string().uuid('jobId must be a valid UUID'),
    paths: z
      .array(z.string().trim().min(1, 'path is required').max(4096, 'path is too long'))
      .min(1, 'Select at least one duplicate file to move to Trash')
      .max(200, 'Cannot request more than 200 files at once'),
  })
  .strict();

export type CreateTrashRequestInput = z.infer<typeof createTrashRequestSchema>;

export const listTrashQuerySchema = z.object({
  jobId: z.string().uuid('jobId must be a valid UUID').optional(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export type ListTrashQuery = z.infer<typeof listTrashQuerySchema>;

export const agentTrashResultSchema = z
  .object({
    status: z.enum(['completed', 'partial', 'rejected', 'failed']),
    movedPaths: z.array(z.string().max(4096)).max(200).optional().default([]),
    failedItems: z
      .array(
        z.object({
          path: z.string().max(4096),
          reason: z.string().max(500),
        }),
      )
      .max(200)
      .optional()
      .default([]),
  })
  .strict();

export type AgentTrashResultInput = z.infer<typeof agentTrashResultSchema>;

export const trashItemSchema = z.object({
  path: z.string().min(1).max(4096),
  name: z.string().min(1).max(512),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().regex(SHA256_REGEX),
  duplicateGroup: z.string().min(1).max(128),
});

export type TrashItem = z.infer<typeof trashItemSchema>;

export interface TrashRequestRecord {
  id: string;
  user_id: string;
  device_id: string;
  job_id: string;
  items: TrashItem[];
  status: 'pending' | 'awaiting_approval' | 'completed' | 'partial' | 'rejected' | 'failed';
  moved_paths: string[];
  failed_items: Array<{ path: string; reason: string }>;
  created_at: string;
  claimed_at: string | null;
  completed_at: string | null;
}
