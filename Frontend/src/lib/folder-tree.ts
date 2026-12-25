export type ScanMode = 'full_scan' | 'custom_scan';

export type JobStatus =
  | 'queued'
  | 'claimed'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface ScanResultRow {
  path: string;
  name?: string;
  extension?: string | null;
  size_bytes: number;
  modified_at?: string | null;
  sha256?: string | null;
  is_duplicate?: boolean;
  duplicate_group?: string | null;
  duplicate_count?: number | null;
}

export interface FolderTreeNode {
  id: string;
  name: string;
  fullPath: string;
  sizeBytes: number;
  fileCount: number;
  largestItemName: string;
  largestItemBytes: number;
  percentage: number;
  depth: number;
  children: FolderTreeNode[];
}

export interface FolderTreeSummary {
  totalBytes: number;
  totalFiles: number;
  totalFolders: number;
  roots: FolderTreeNode[];
}

export interface CreateScanJobPayload {
  deviceId: string;
  scanMode: ScanMode;
  targetPath: string;
  fullScanApproved: boolean;
  includeHidden?: boolean;
  hashDuplicates?: boolean;
}

const UNIX_PATH_RE = /^\/([^\0\r\n]*)$/;
const WIN_PATH_RE = /^[A-Za-z]:\\([^\0\r\n<>:"|?*]*)$/;

/**
 * Validates a custom scan path (Unix `/...` or Windows `C:\...`).
 */
export function validateScanPath(rawPath: string): { valid: boolean; error?: string; normalized: string } {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a folder path to scan.', normalized: '' };
  }
  if (trimmed.includes('..')) {
    return { valid: false, error: 'Path cannot contain ".." traversal segments.', normalized: trimmed };
  }
  if (UNIX_PATH_RE.test(trimmed) || WIN_PATH_RE.test(trimmed)) {
    return { valid: true, normalized: trimmed };
  }
  return {
    valid: false,
    error: 'Enter an absolute path (e.g. /home/user/Videos or C:\\Users\\Name).',
    normalized: trimmed,
  };
}

/**
 * Shapes the POST /api/jobs request payload from UI state.
 */
export function buildCreateScanPayload(params: {
  deviceId: string;
  scanMode: ScanMode;
  customPath: string;
  includeHidden: boolean;
  hashDuplicates: boolean;
}): CreateScanJobPayload {
  const isFull = params.scanMode === 'full_scan';
  return {
    deviceId: params.deviceId,
    scanMode: params.scanMode,
    targetPath: isFull ? '/' : params.customPath.trim(),
    fullScanApproved: isFull,
    includeHidden: params.includeHidden,
    hashDuplicates: params.hashDuplicates,
  };
}

/**
 * Formats byte counts into human-readable units (B, KB, MB, GB, TB).
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

/**
 * Normalizes a file path into forward-slash segments.
 */
function splitPathSegments(filePath: string): { rootPrefix: string; folders: string[]; fileName: string } {
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+/g, '/');
  const isWinDrive = /^[A-Za-z]:\//.test(normalized);
  let rootPrefix = '/';
  let rest = normalized;

  if (isWinDrive) {
    rootPrefix = normalized.slice(0, 3);
    rest = normalized.slice(3);
  } else if (normalized.startsWith('/')) {
    rootPrefix = '/';
    rest = normalized.slice(1);
  } else {
    rootPrefix = '';
  }

  const parts = rest.split('/').filter(Boolean);
  if (parts.length === 0) {
    return { rootPrefix, folders: [], fileName: rootPrefix || '/' };
  }
  const fileName = parts[parts.length - 1];
  const folders = parts.slice(0, -1);
  return { rootPrefix, folders, fileName };
}

/**
 * Converts flat scan_results rows into a hierarchical folder tree with percentages.
 */
export function buildFolderTree(rows: ScanResultRow[]): FolderTreeSummary {
  if (!rows || rows.length === 0) {
    return { totalBytes: 0, totalFiles: 0, totalFolders: 0, roots: [] };
  }

  interface MutableNode {
    id: string;
    name: string;
    fullPath: string;
    sizeBytes: number;
    fileCount: number;
    largestItemName: string;
    largestItemBytes: number;
    depth: number;
    childrenMap: Map<string, MutableNode>;
  }

  const rootMap = new Map<string, MutableNode>();
  let totalBytes = 0;
  let folderCount = 0;

  for (const row of rows) {
    const size = Math.max(0, Number(row.size_bytes) || 0);
    totalBytes += size;

    const { rootPrefix, folders, fileName } = splitPathSegments(row.path);
    const displayFileName = row.name || fileName;

    // If file is directly at root with no subfolders, group under rootPrefix
    const folderChain = folders.length > 0 ? folders : [rootPrefix || '/'];
    let currentMap = rootMap;
    let currentPath = rootPrefix === '/' ? '' : rootPrefix.replace(/\/$/, '');

    for (let i = 0; i < folderChain.length; i++) {
      const seg = folderChain[i];
      if (seg === '/') {
        currentPath = '/';
      } else if (currentPath === '' || currentPath === '/') {
        currentPath = `${currentPath}/${seg}`.replace(/\/+/g, '/');
      } else {
        currentPath = `${currentPath}/${seg}`;
      }

      let node = currentMap.get(seg);
      if (!node) {
        node = {
          id: currentPath,
          name: seg,
          fullPath: currentPath,
          sizeBytes: 0,
          fileCount: 0,
          largestItemName: displayFileName,
          largestItemBytes: 0,
          depth: i,
          childrenMap: new Map(),
        };
        currentMap.set(seg, node);
        folderCount++;
      }

      node.sizeBytes += size;
      node.fileCount += 1;
      if (size >= node.largestItemBytes) {
        node.largestItemBytes = size;
        node.largestItemName = displayFileName;
      }

      currentMap = node.childrenMap;
    }
  }

  const finalize = (map: Map<string, MutableNode>, parentTotal: number): FolderTreeNode[] => {
    const list: FolderTreeNode[] = [];
    for (const m of map.values()) {
      const pct = parentTotal > 0 ? Math.min(100, Math.round((m.sizeBytes / parentTotal) * 1000) / 10) : 0;
      list.push({
        id: m.id,
        name: m.name,
        fullPath: m.fullPath,
        sizeBytes: m.sizeBytes,
        fileCount: m.fileCount,
        largestItemName: m.largestItemName,
        largestItemBytes: m.largestItemBytes,
        percentage: pct,
        depth: m.depth,
        children: finalize(m.childrenMap, m.sizeBytes),
      });
    }
    return list.sort((a, b) => b.sizeBytes - a.sizeBytes);
  };

  return {
    totalBytes,
    totalFiles: rows.length,
    totalFolders: folderCount,
    roots: finalize(rootMap, totalBytes),
  };
}
