import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCreateScanPayload,
  buildFolderTree,
  formatBytes,
  validateScanPath,
} from '../src/lib/folder-tree.ts';

test('validateScanPath accepts valid Unix and Windows absolute paths', () => {
  assert.equal(validateScanPath('/home/user/Videos').valid, true);
  assert.equal(validateScanPath('C:\\Users\\Arham\\Downloads').valid, true);
});

test('validateScanPath rejects empty, relative, and traversal paths', () => {
  assert.equal(validateScanPath('').valid, false);
  assert.equal(validateScanPath('relative/path').valid, false);
  assert.equal(validateScanPath('/home/user/../etc').valid, false);
});

test('buildCreateScanPayload shapes full_scan and custom_scan payloads', () => {
  const full = buildCreateScanPayload({
    deviceId: 'dev-1',
    scanMode: 'full_scan',
    customPath: '/ignored',
    includeHidden: true,
    hashDuplicates: false,
  });
  assert.deepEqual(full, {
    deviceId: 'dev-1',
    scanMode: 'full_scan',
    targetPath: '/',
    fullScanApproved: true,
    includeHidden: true,
    hashDuplicates: false,
  });

  const custom = buildCreateScanPayload({
    deviceId: 'dev-2',
    scanMode: 'custom_scan',
    customPath: '  /home/user/Projects  ',
    includeHidden: false,
    hashDuplicates: true,
  });
  assert.deepEqual(custom, {
    deviceId: 'dev-2',
    scanMode: 'custom_scan',
    targetPath: '/home/user/Projects',
    fullScanApproved: false,
    includeHidden: false,
    hashDuplicates: true,
  });
});

test('buildFolderTree aggregates sizes, counts, largest item, and percentages', () => {
  const summary = buildFolderTree([
    { path: '/home/user/Videos/movie.mp4', size_bytes: 700 },
    { path: '/home/user/Videos/clip.mp4', size_bytes: 300 },
    { path: '/home/user/Docs/report.pdf', size_bytes: 1000 },
  ]);

  assert.equal(summary.totalBytes, 2000);
  assert.equal(summary.totalFiles, 3);
  assert.equal(summary.roots.length, 1);
  assert.equal(summary.roots[0].fullPath, '/home');
  assert.equal(summary.roots[0].percentage, 100);

  const userNode = summary.roots[0].children[0];
  assert.equal(userNode.children.length, 2);
  assert.equal(userNode.children[0].name, 'Videos');
  assert.equal(userNode.children[0].sizeBytes, 1000);
  assert.equal(userNode.children[0].largestItemName, 'movie.mp4');
  assert.equal(userNode.children[0].percentage, 50);
});

test('formatBytes formats byte sizes cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1024 * 1024 * 15), '15 MB');
});
