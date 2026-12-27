import { expect, it } from 'vitest';
import { groupTrashFailures, humanizeTrashReason, TRASH_MESSAGES } from '../src/lib/trashMessages';

it('turns legacy trash failure reasons into plain English', () => {
  const reason = humanizeTrashReason('Path is unsafe or outside allowed roots');
  expect(reason).toBe(TRASH_MESSAGES.legacyBlocked);
  expect(reason).not.toMatch(/allowed roots|unsafe|traversal/i);
  expect(humanizeTrashReason('File changed since last scan (SHA-256 mismatch)')).toBe(
    TRASH_MESSAGES.fileChanged,
  );
  expect(humanizeTrashReason('')).toBe(TRASH_MESSAGES.generic);
});

it('groups failed paths that share the same readable reason', () => {
  const groups = groupTrashFailures([
    { path: 'C:\\old\\a.dll', reason: 'Path is unsafe or outside allowed roots' },
    { path: 'C:\\old\\b.dll', reason: TRASH_MESSAGES.folderMissing },
    { path: 'C:\\old\\c.dll', reason: 'Path is unsafe or outside allowed roots' },
  ]);
  expect(groups).toEqual([
    {
      reason: TRASH_MESSAGES.legacyBlocked,
      paths: ['C:\\old\\a.dll', 'C:\\old\\c.dll'],
    },
    {
      reason: TRASH_MESSAGES.folderMissing,
      paths: ['C:\\old\\b.dll'],
    },
  ]);
});
