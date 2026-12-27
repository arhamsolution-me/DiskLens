// Plain-English messages for files the Local Agent could not move to Trash.
// Older agent builds returned short technical strings; newer builds send the
// friendly wording directly, so both are normalised here for display.

export const TRASH_MESSAGES = {
  folderMissing:
    "This file's folder no longer exists on this device. It may have been moved, renamed, or deleted since the scan. Run a new scan to refresh the list.",
  folderUnreadable:
    "DiskLens could not open this file's folder. Check the folder permissions, then try again.",
  fileMissing:
    'This file no longer exists on this device. It may have been moved, renamed, or deleted since the scan. Run a new scan to refresh the list.',
  outsideAllowed:
    'DiskLens is not allowed to remove files from this folder. Check the allowed folders in your Local Agent settings, or choose files from an allowed folder.',
  legacyBlocked:
    "DiskLens could not access this file's folder. It may have been moved or deleted since the scan, or it is outside the allowed folders. Run a new scan to refresh the list.",
  unsafePath: 'DiskLens blocked this file for safety because its path is not allowed.',
  invalidPath:
    "This file's path is not valid, so DiskLens skipped it. Run a new scan to refresh the list.",
  invalidEntry:
    'This file is missing some details from the scan. Run a new scan and try again.',
  notRegular:
    'This item is not a regular file, so DiskLens cannot move it to the Recycle Bin.',
  legacyMissingOrLink:
    'This file is missing or is not a regular file, so DiskLens could not move it to the Trash. Run a new scan to refresh the list.',
  fileChanged:
    'This file changed after the scan, so DiskLens skipped it. Run a new scan and try again.',
  moveFailed:
    'DiskLens could not move this file to the Recycle Bin. Make sure the file is not open in another app, then try again.',
  generic:
    'DiskLens could not move this file to the Recycle Bin. Run a new scan and try again.',
};

function windowsMoveFailedMessage(code) {
  const suffix = code ? ` (error code ${code})` : '';
  return `Windows could not move this file to the Recycle Bin${suffix}. Make sure the file is not open in another app, then try again.`;
}

export function humanizeTrashReason(reason) {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!text) return TRASH_MESSAGES.generic;
  const lower = text.toLowerCase();

  // Legacy agent wording (still stored on older trash requests).
  if (lower.includes('outside allowed roots')) return TRASH_MESSAGES.legacyBlocked;
  const recycleMatch = text.match(/windows recycle bin move failed(?: \(code (\d+)\))?/i);
  if (recycleMatch) return windowsMoveFailedMessage(recycleMatch[1]);
  if (/unsafe or traversal|unsafe file path|path is unsafe/i.test(lower)) {
    return TRASH_MESSAGES.unsafePath;
  }
  if (/missing path or sha-?256 hash/i.test(lower)) return TRASH_MESSAGES.invalidEntry;
  if (/file path must be absolute/i.test(lower)) return TRASH_MESSAGES.invalidPath;
  if (/file missing, symlink, or not a regular file/i.test(lower)) {
    return TRASH_MESSAGES.legacyMissingOrLink;
  }
  if (
    /trash directory could not|failed to prepare trash|failed to write trash|failed to move file to trash/i.test(
      lower,
    )
  ) {
    return TRASH_MESSAGES.moveFailed;
  }

  // Friendly wording from newer agent builds (and already-normalised rows).
  if (/blocked this file for safety/i.test(lower)) return TRASH_MESSAGES.unsafePath;
  if (/missing some details from the scan/i.test(lower)) return TRASH_MESSAGES.invalidEntry;
  if (/path is not valid/i.test(lower)) return TRASH_MESSAGES.invalidPath;
  if (/not a regular file/i.test(lower)) return TRASH_MESSAGES.notRegular;
  if (/folder no longer exists/i.test(lower)) return TRASH_MESSAGES.folderMissing;
  if (/could not open this file's folder/i.test(lower)) return TRASH_MESSAGES.folderUnreadable;
  if (/file no longer exists/i.test(lower)) return TRASH_MESSAGES.fileMissing;
  if (/is not allowed to remove files from this folder/i.test(lower)) {
    return TRASH_MESSAGES.outsideAllowed;
  }
  if (/changed after the scan|changed since (the|last) scan|sha-?256 mismatch/i.test(lower)) {
    return TRASH_MESSAGES.fileChanged;
  }
  if (/windows could not move this file to the recycle bin/i.test(lower)) return text;
  if (/could not move this file to the (recycle bin|trash)/i.test(lower)) {
    return TRASH_MESSAGES.moveFailed;
  }

  // Unknown wording: still show the agent's message instead of hiding it.
  return text;
}

export function groupTrashFailures(items) {
  const groups = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    const reason = humanizeTrashReason(item?.reason);
    const entry = groups.get(reason) ?? { reason, paths: [] };
    if (typeof item?.path === 'string' && item.path) entry.paths.push(item.path);
    groups.set(reason, entry);
  }
  return [...groups.values()];
}
