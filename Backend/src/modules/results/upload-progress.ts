import type { ProgressReportInput } from './result.schemas.ts';

type Snapshot = NonNullable<ProgressReportInput['upload']> & { updatedAt: number };
const active = new Map<string, Snapshot>();

export function trackUpload(id: string, input: ProgressReportInput) {
  if (input.status && ['failed','completed','cancelled'].includes(input.status)) {
    active.delete(id);
  } else if (input.upload) {
    const now = Date.now();
    for (const [key, state] of active) if (now - state.updatedAt > 3600000) active.delete(key);
    active.set(id, { ...input.upload, updatedAt: now });
  }
}

export function uploadFor(id: string) {
  return active.get(id);
}
