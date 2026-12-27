import assert from 'node:assert/strict';
import test from 'node:test';
import {
  humanizeFailedItems,
  humanizeTrashReason,
  TRASH_MESSAGES,
} from '../src/modules/trash/trash.messages.ts';

test('maps legacy agent trash failure reasons to plain English', () => {
  const blocked = humanizeTrashReason('Path is unsafe or outside allowed roots');
  assert.equal(blocked, TRASH_MESSAGES.legacyBlocked);
  assert.doesNotMatch(blocked, /allowed roots|unsafe|traversal/i);

  assert.equal(humanizeTrashReason('Path is unsafe or traversal rejected'), TRASH_MESSAGES.unsafePath);
  assert.equal(humanizeTrashReason('Missing path or SHA-256 hash'), TRASH_MESSAGES.invalidEntry);
  assert.equal(humanizeTrashReason('File path must be absolute'), TRASH_MESSAGES.invalidPath);
  assert.equal(
    humanizeTrashReason('File missing, symlink, or not a regular file'),
    TRASH_MESSAGES.legacyMissingOrLink,
  );
  assert.equal(
    humanizeTrashReason('File changed since last scan (SHA-256 mismatch)'),
    TRASH_MESSAGES.fileChanged,
  );
  assert.equal(
    humanizeTrashReason('Failed to move file to Trash: Access is denied'),
    TRASH_MESSAGES.moveFailed,
  );
  assert.equal(
    humanizeTrashReason('Windows Recycle Bin move failed (code 5)'),
    'Windows could not move this file to the Recycle Bin (error code 5). Make sure the file is not open in another app, then try again.',
  );
});

test('keeps plain-English agent reasons readable when humanized again', () => {
  for (const key of [
    'folderMissing',
    'folderUnreadable',
    'fileMissing',
    'outsideAllowed',
    'legacyBlocked',
    'unsafePath',
    'invalidPath',
    'invalidEntry',
    'notRegular',
    'fileChanged',
    'moveFailed',
  ] as const) {
    assert.equal(humanizeTrashReason(TRASH_MESSAGES[key]), TRASH_MESSAGES[key]);
  }

  const windowsMessage =
    'Windows could not move this file to the Recycle Bin (error code 32). Make sure the file is not open in another app, then try again.';
  assert.equal(humanizeTrashReason(windowsMessage), windowsMessage);
});

test('handles missing, unknown, and unmapped failed items', () => {
  assert.equal(humanizeTrashReason(''), TRASH_MESSAGES.generic);
  assert.equal(humanizeTrashReason('A custom agent error'), 'A custom agent error');
  assert.deepEqual(humanizeFailedItems(null), []);
  assert.deepEqual(humanizeFailedItems(undefined), []);
  assert.deepEqual(
    humanizeFailedItems([
      { path: 'C:\\old\\a.dll', reason: 'Path is unsafe or outside allowed roots' },
      { path: 'C:\\old\\b.dll', reason: 'A custom agent error' },
    ]),
    [
      { path: 'C:\\old\\a.dll', reason: TRASH_MESSAGES.legacyBlocked },
      { path: 'C:\\old\\b.dll', reason: 'A custom agent error' },
    ],
  );
});
