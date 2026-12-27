export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const value = n / Math.pow(1024, i);
  return `${i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

export function formatCount(count) {
  return (Number(count) || 0).toLocaleString();
}

export function formatDuration(startedAt, completedAt) {
  if (!startedAt || !completedAt) return '-';
  const secs = Math.max(0, Math.round((new Date(completedAt) - new Date(startedAt)) / 1000));
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}m ${s}s`;
}

export function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
}

export function formatDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const date = d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  return `${date}, ${time}`;
}

export function formatEpochDate(epoch) {
  if (!epoch) return '-';
  const ms = epoch > 1e12 ? epoch : epoch * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
}

export function formatRelativeTime(iso) {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} min ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} hr ago`;
  return formatDate(iso);
}

export function getExtension(file) {
  const raw = (file.extension || '').replace(/^\./, '').trim();
  if (raw) return raw.slice(0, 5).toUpperCase();
  const name = file.name || file.path || '';
  const idx = name.lastIndexOf('.');
  if (idx > -1 && idx < name.length - 1) {
    return name.slice(idx + 1, idx + 6).toUpperCase();
  }
  return 'FILE';
}

export function getFileSize(file) {
  return Number(file.sizeBytes ?? file.size_bytes ?? file.size ?? 0) || 0;
}

export function getFolderName(filePath) {
  if (!filePath) return '-';
  const parts = filePath.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length <= 1) return '/';
  // Return parent folder (or meaningful top folder like Videos/Projects/Downloads)
  const known = ['Videos', 'Projects', 'Downloads', 'Pictures', 'Documents', 'Desktop', 'Music'];
  for (const part of parts) {
    if (known.includes(part)) return part;
  }
  return parts[parts.length - 2] || parts[0];
}

export const FILE_TYPE_CATEGORIES = [
  'Video',
  'Archives and disk images',
  'Code and project files',
  'Images',
  'Documents',
  'Other',
];

const VIDEO_EXTS = new Set(['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'flv', 'm4v']);
const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'iso', 'rar', '7z', 'dmg', 'qcow2', 'img']);
const CODE_EXTS = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'cpp', 'cc', 'c', 'h', 'hpp', 'java', 'go', 'rs', 'json', 'yaml', 'yml', 'toml', 'sql', 'css', 'html', 'sh']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'tiff', 'ico', 'heic']);
const DOC_EXTS = new Set(['pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'xlsx', 'xls', 'csv', 'ppt', 'pptx', 'odt']);

export function classifyFileType(file) {
  const ext = getExtension(file).toLowerCase();
  if (VIDEO_EXTS.has(ext)) return 'Video';
  if (ARCHIVE_EXTS.has(ext)) return 'Archives and disk images';
  if (CODE_EXTS.has(ext)) return 'Code and project files';
  if (IMAGE_EXTS.has(ext)) return 'Images';
  if (DOC_EXTS.has(ext)) return 'Documents';
  return 'Other';
}

export function computeFileTypeBreakdown(files) {
  const totals = new Map(FILE_TYPE_CATEGORIES.map((c) => [c, 0]));
  let grandTotal = 0;
  for (const f of files) {
    const size = getFileSize(f);
    const cat = classifyFileType(f);
    totals.set(cat, (totals.get(cat) || 0) + size);
    grandTotal += size;
  }
  return FILE_TYPE_CATEGORIES.map((name) => {
    const bytes = totals.get(name) || 0;
    const pct = grandTotal > 0 ? Math.round((bytes / grandTotal) * 1000) / 10 : 0;
    return { name, bytes, pct };
  });
}

const FOLDER_PALETTE = ['var(--dl-folder-0)', '#EA580C', 'var(--dl-folder-2)', '#FB923C', '#94A3B8', '#F97316'];

export function computeFolderBreakdown(files) {
  const buckets = new Map();
  let total = 0;
  for (const f of files) {
    const folder = getFolderName(f.path);
    const size = getFileSize(f);
    buckets.set(folder, (buckets.get(folder) || 0) + size);
    total += size;
  }
  const sorted = Array.from(buckets.entries()).sort((a, b) => b[1] - a[1]);
  if (sorted.length === 0) {
    return [];
  }
  const top5 = sorted.slice(0, 5);
  const restBytes = sorted.slice(5).reduce((s, [, b]) => s + b, 0);
  const rows = top5.map(([name, bytes], i) => ({
    name,
    bytes,
    pct: total > 0 ? (bytes / total) * 100 : 0,
    color: FOLDER_PALETTE[i],
  }));
  if (restBytes > 0) {
    rows.push({
      name: 'Other',
      bytes: restBytes,
      pct: total > 0 ? (restBytes / total) * 100 : 0,
      color: FOLDER_PALETTE[5],
    });
  }
  return rows;
}

export function normalizeDuplicateGroups(backendGroups, files) {
  if (Array.isArray(backendGroups) && backendGroups.length > 0) {
    return backendGroups.map((g) => {
      const paths = Array.isArray(g.paths) ? g.paths : Array.isArray(g.files) ? g.files.map((x) => x.path || x) : [];
      const firstPath = paths[0] || '';
      const name = firstPath.split(/[/\\]/).pop() || g.groupId || 'Duplicate file';
      const fileSize = Number(g.sizeBytes ?? g.size_bytes ?? g.eachSizeBytes ?? 0) || 0;
      const copies = Number(g.count ?? g.copies ?? paths.length) || paths.length;
      const reclaimable = Number(g.reclaimableBytes ?? fileSize * Math.max(0, copies - 1)) || 0;
      return {
        id: g.groupId || g.sha256 || name,
        name,
        ext: getExtension({ name, path: firstPath }),
        sizeBytes: fileSize,
        copies,
        reclaimableBytes: reclaimable,
        paths,
      };
    });
  }

  const byHash = new Map();
  for (const f of files) {
    const hash = f.sha256 || f.hash;
    if (!hash) continue;
    const key = getFileSize(f) + ":" + hash;
    const arr = byHash.get(key) || [];
    arr.push(f);
    byHash.set(key, arr);
  }
  return Array.from(byHash.entries())
    .filter(([, arr]) => arr.length > 1)
    .map(([, arr]) => {
      const hash = arr[0].sha256 || arr[0].hash;
      const sizeBytes = getFileSize(arr[0]);
      const name = arr[0].name || arr[0].path || 'Duplicate file';
      return {
        id: hash,
        name,
        ext: getExtension(arr[0]),
        sizeBytes,
        copies: arr.length,
        reclaimableBytes: sizeBytes * (arr.length - 1),
        paths: arr.map((x) => x.path).filter(Boolean),
      };
    })
    .sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);
}
