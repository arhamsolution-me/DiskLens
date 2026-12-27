import { useEffect, useMemo, useState } from 'react';
import {
  formatBytes,
  formatCount,
  formatDuration,
  formatEpochDate,
  getFileSize,
} from '../lib/diskStats';

function detectWindowsPath(raw) {
  return /^[A-Za-z]:/.test(raw) || raw.includes('\\');
}

function splitNormalizedPath(raw) {
  if (!raw || typeof raw !== 'string') return { isWin: false, segments: [], sep: '/' };
  const isWin = detectWindowsPath(raw);
  const sep = isWin ? '\\' : '/';
  const cleaned = raw.trim().replace(/\\/g, '/').replace(/\/+/g, '/');
  if (!cleaned) return { isWin, segments: [], sep };

  if (isWin) {
    const parts = cleaned.split('/').filter(Boolean);
    return { isWin: true, segments: parts, sep };
  }
  const parts = cleaned.split('/').filter(Boolean);
  return { isWin: false, segments: parts, sep };
}

function formatNodePath(segments, isWin) {
  if (segments.length === 0) return isWin ? '' : '/';
  if (isWin) {
    if (segments.length === 1 && /^[A-Za-z]:$/.test(segments[0])) {
      return `${segments[0]}\\`;
    }
    return segments.join('\\');
  }
  return `/${segments.join('/')}`;
}

function canonicalKey(segments, isWin) {
  const joined = segments.join('/');
  return isWin ? joined.toLowerCase() : joined;
}

function formatLargestItem(node) {
  const topChild = node.children[0] || null;
  const topFile = node.directFiles[0] || null;
  if (!topChild && !topFile) return '—';
  if (topChild && (!topFile || topChild.totalBytes >= topFile.sizeBytes)) {
    return `/${topChild.name} (${formatBytes(topChild.totalBytes)})`;
  }
  return `${topFile.name} (${formatBytes(topFile.sizeBytes)})`;
}

function buildFolderTree(results, rawTargetPath) {
  if (!Array.isArray(results) || results.length === 0) {
    return { roots: [], totalBytes: 0, totalFiles: 0, defaultOpenIds: [] };
  }

  const samplePath = rawTargetPath || results[0]?.path || '';
  const isWin = detectWindowsPath(samplePath);
  const nodes = new Map();

  function ensureNode(segments) {
    const key = canonicalKey(segments, isWin);
    let node = nodes.get(key);
    if (!node) {
      node = {
        id: key || '__root__',
        segments: [...segments],
        fullPath: formatNodePath(segments, isWin),
        name: segments.length > 0 ? segments[segments.length - 1] : isWin ? '' : '/',
        childMap: new Map(),
        children: [],
        directFiles: [],
        directBytes: 0,
        totalBytes: 0,
        totalFiles: 0,
        isFileRow: false,
      };
      nodes.set(key, node);
    }
    return node;
  }

  ensureNode([]);

  for (const file of results) {
    const filePath = file?.path || file?.name || '';
    if (!filePath) continue;
    const { segments } = splitNormalizedPath(filePath);
    if (segments.length === 0) continue;

    const dirSegments = segments.length > 1 ? segments.slice(0, -1) : segments;
    const fileName = file.name || segments[segments.length - 1];
    const sizeBytes = getFileSize(file);

    for (let i = 0; i <= dirSegments.length; i += 1) {
      const currSegs = dirSegments.slice(0, i);
      const currNode = ensureNode(currSegs);
      currNode.totalBytes += sizeBytes;
      currNode.totalFiles += 1;
      if (i > 0) {
        const parentNode = ensureNode(currSegs.slice(0, i - 1));
        parentNode.childMap.set(currNode.id, currNode);
      }
    }

    const leafDir = ensureNode(dirSegments);
    leafDir.directFiles.push({
      id: `file:${canonicalKey(segments, isWin)}`,
      name: fileName,
      extension: (file.extension || '').replace(/^\./, '').trim().toUpperCase(),
      lastModifiedEpoch: file.lastModifiedEpoch ?? file.last_modified_epoch ?? null,
      isDuplicate: Boolean(file.isDuplicate ?? file.is_duplicate),
      sizeBytes,
    });
    leafDir.directBytes += sizeBytes;
  }

  // Finalize sorted children and directFiles
  for (const node of nodes.values()) {
    node.children = Array.from(node.childMap.values()).sort(
      (a, b) => b.totalBytes - a.totalBytes || a.name.localeCompare(b.name),
    );
    node.directFiles.sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name));
  }

  function toFileRenderNode(f) {
    const ext =
      f.extension ||
      (f.name.includes('.') && f.name.lastIndexOf('.') < f.name.length - 1
        ? f.name.slice(f.name.lastIndexOf('.') + 1).toUpperCase()
        : 'FILE');
    const detail = f.lastModifiedEpoch
      ? `Modified ${formatEpochDate(f.lastModifiedEpoch)}`
      : `${ext} file`;
    return {
      id: f.id,
      name: f.name,
      ext: ext.slice(0, 5),
      isDuplicate: f.isDuplicate,
      largestItem: detail,
      totalFiles: 1,
      totalBytes: f.sizeBytes,
      children: [],
      isFileRow: true,
    };
  }

  function toRenderNode(node, isTopLevel) {
    const childFolderRows = node.children.map((child) => toRenderNode(child, false));
    const displayChildren = [...childFolderRows];

    // Show direct files inside every folder (leaf folders and mixed folders)
    if (node.directFiles.length > 0) {
      if (node.children.length > 0 && node.directFiles.length > 5) {
        const largest = node.directFiles[0];
        displayChildren.push({
          id: `${node.id}::__direct__`,
          name: `${formatCount(node.directFiles.length)} direct files`,
          largestItem: `${largest.name} (${formatBytes(largest.sizeBytes)})`,
          totalFiles: node.directFiles.length,
          totalBytes: node.directBytes,
          children: node.directFiles.map(toFileRenderNode),
          isFileRow: false,
        });
      } else {
        for (const f of node.directFiles) {
          displayChildren.push(toFileRenderNode(f));
        }
      }
    }

    return {
      id: node.id,
      name: isTopLevel ? node.fullPath : node.name,
      largestItem: formatLargestItem(node),
      totalFiles: node.totalFiles,
      totalBytes: node.totalBytes,
      children: displayChildren,
      isFileRow: false,
    };
  }

  // Choose sensible depth-0 starting nodes
  let roots;
  const targetParsed = rawTargetPath ? splitNormalizedPath(rawTargetPath) : { segments: [] };
  const targetKey = targetParsed.segments.length > 0 ? canonicalKey(targetParsed.segments, isWin) : '';
  const isDriveRoot =
    targetParsed.segments.length === 0 ||
    (isWin && targetParsed.segments.length === 1 && /^[A-Za-z]:$/.test(targetParsed.segments[0]));

  if (!isDriveRoot && targetKey && nodes.has(targetKey)) {
    roots = [nodes.get(targetKey)];
  } else {
    // Walk down empty single-child wrappers (e.g. / -> home -> user) like the reference view
    let curr = nodes.get('');
    while (curr && curr.children.length === 1 && curr.directFiles.length === 0) {
      curr = curr.children[0];
    }
    if (!curr) {
      roots = [];
    } else if (curr.children.length > 0 && curr.directFiles.length === 0) {
      roots = curr.children;
    } else {
      roots = [curr];
    }
  }

  const renderRoots = roots
    .sort((a, b) => b.totalBytes - a.totalBytes || a.fullPath.localeCompare(b.fullPath))
    .map((n) => toRenderNode(n, true));

  const totalBytes = renderRoots.reduce((s, r) => s + r.totalBytes, 0);
  const totalFiles = renderRoots.reduce((s, r) => s + r.totalFiles, 0);
  const firstExpandable = renderRoots.find((r) => r.children.length > 0);
  const defaultOpenIds = firstExpandable ? [firstExpandable.id] : [];

  return { roots: renderRoots, totalBytes, totalFiles, defaultOpenIds };
}

function TreeRows({ nodes, depth, parentBytes, openIds, onToggle }) {
  // Bound the DOM work for wide folders while keeping every child accessible.
  const [visible, setVisible] = useState(100);
  const rows = nodes.slice(0, visible).map((node) => {
    const hasKids = node.children.length > 0;
    const isOpen = hasKids && openIds.has(node.id);
    const pad = 16 + Math.min(depth, 6) * 20;
    const depthClass = depth === 0 ? 'depth-0' : depth === 1 ? 'depth-1' : 'depth-2';
    const rawPct = parentBytes > 0 ? (node.totalBytes / parentBytes) * 100 : 0;
    const barPct = node.totalBytes > 0 ? Math.max(1.5, Math.min(100, rawPct)) : 0;

    const guides = [];
    for (let k = 0; k < Math.min(depth, 6); k += 1) {
      const gx = 23 + k * 20;
      guides.push(
        `linear-gradient(90deg, transparent ${gx}px, var(--dl-tree-guide) ${gx}px, var(--dl-tree-guide) ${gx + 1}px, transparent ${gx + 1}px)`,
      );
    }

    const firstCellStyle = {
      paddingLeft: pad,
      backgroundImage: guides.length > 0 ? guides.join(',') : undefined,
    };

    return (
      <TreeRowGroup
        key={node.id}
        node={node}
        depth={depth}
        depthClass={depthClass}
        hasKids={hasKids}
        isOpen={isOpen}
        barPct={barPct}
        rawPct={rawPct}
        firstCellStyle={firstCellStyle}
        openIds={openIds}
        onToggle={onToggle}
      />
    );
  });
  return <>
    {rows}
    {nodes.length > visible && <tr><td colSpan={5}>
      <button type="button" className="dl-b2" onClick={() => setVisible(n => n + 100)}>
        Show {Math.min(100, nodes.length - visible)} more · {formatCount(nodes.length - visible)} remaining
      </button>
    </td></tr>}
  </>;
}

function TreeRowGroup({
  node,
  depth,
  depthClass,
  hasKids,
  isOpen,
  barPct,
  rawPct,
  firstCellStyle,
  openIds,
  onToggle,
}) {
  return (
    <>
      <tr
        className={`dl-tree-row ${depthClass}${depth > 0 ? ' nested' : ''}${hasKids ? ' expandable' : ''}`}
        onClick={
          hasKids
            ? (e) => {
                if (e.target.closest('button')) return;
                onToggle(node.id);
              }
            : undefined
        }
      >
        <td data-label="Folder" className="dl-tree-cell" style={firstCellStyle}>
          {hasKids ? (
            <button
              type="button"
              className="dl-tree-toggle"
              aria-expanded={isOpen}
              onClick={() => onToggle(node.id)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="#F97316"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{
                  flex: 'none',
                  transition: 'transform 0.15s ease',
                  transform: isOpen ? 'rotate(90deg)' : 'rotate(0deg)',
                }}
                aria-hidden="true"
              >
                <path d="M6 4l4 4-4 4" />
              </svg>
              <span>{node.name}</span>
            </button>
          ) : (
            <span className={`dl-tree-leaf${node.isFileRow ? ' file' : ''}`}>
              <span style={{ display: 'inline-block', width: 14, flex: 'none' }} aria-hidden="true" />
              {node.isFileRow && node.ext && (
                <span className="dl-tree-ext">{node.ext}</span>
              )}
              <span>{node.name}</span>
              {node.isDuplicate && (
                <span className="dl-chip" style={{ padding: '2px 7px', fontSize: 10 }}>
                  Duplicate
                </span>
              )}
            </span>
          )}
        </td>
        <td data-label="Largest item" style={{ fontSize: 13 }}>{node.largestItem}</td>
        <td data-label="Files" className="r">{formatCount(node.totalFiles)}</td>
        <td data-label="Size" className="r">
          <strong style={{ color: 'var(--dl-text)' }}>{formatBytes(node.totalBytes)}</strong>
        </td>
        <td data-label="Share">
          <div
            className="dl-bar"
            style={{ height: 8 }}
            role="progressbar"
            aria-valuenow={Math.round(rawPct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${node.name} share ${rawPct.toFixed(1)}%`}
            title={`${rawPct.toFixed(1)}%`}
          >
            <div className="dl-bar-fill" style={{ width: `${barPct}%` }} />
          </div>
        </td>
      </tr>
      {isOpen && (
        <TreeRows
          nodes={node.children}
          depth={depth + 1}
          parentBytes={node.totalBytes}
          openIds={openIds}
          onToggle={onToggle}
        />
      )}
    </>
  );
}

export default function FolderTreeTable({ job, results, totalResults, loading, error }) {
  const targetPath = job?.target_path ?? job?.targetPath ?? '';
  const scanMode = job?.scan_mode ?? job?.scanMode ?? '';
  const bytesScanned = job?.bytes_scanned ?? job?.bytesScanned ?? 0;
  const filesScanned = job?.files_scanned ?? job?.filesScanned ?? 0;
  const startedAt = job?.started_at ?? job?.startedAt ?? null;
  const completedAt = job?.completed_at ?? job?.completedAt ?? null;

  const targetLabel =
    targetPath || (scanMode === 'full_scan' ? '/ (Entire system)' : 'User folders');

  const tree = useMemo(
    () => buildFolderTree(results, scanMode === 'full_scan' ? '' : targetPath),
    [results, scanMode, targetPath],
  );

  const [openIds, setOpenIds] = useState(() => new Set(tree.defaultOpenIds));

  useEffect(() => {
    setOpenIds(new Set(tree.defaultOpenIds));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, results?.length]);

  function handleToggle(id) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  const displaySize = Number(bytesScanned) > 0 ? bytesScanned : tree.totalBytes;
  const displayFiles = Number(filesScanned) > 0 ? filesScanned : tree.totalFiles;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="dl-kpi-strip">
        <div className="dl-kpi-cell">
          <div className="dl-kpi-lbl">Scanned target</div>
          <div
            className="dl-kpi-val"
            style={{ fontSize: 16, wordBreak: 'break-word' }}
            title={targetLabel}
          >
            {targetLabel}
          </div>
        </div>
        <div className="dl-kpi-cell">
          <div className="dl-kpi-lbl">Total size</div>
          <div className="dl-kpi-val">{formatBytes(displaySize)}</div>
        </div>
        <div className="dl-kpi-cell">
          <div className="dl-kpi-lbl">Files scanned</div>
          <div className="dl-kpi-val">{formatCount(displayFiles)}</div>
        </div>
        <div className="dl-kpi-cell">
          <div className="dl-kpi-lbl">Duration</div>
          <div className="dl-kpi-val">{formatDuration(startedAt, completedAt)}</div>
        </div>
      </div>

      {loading ? (
        <div className="dl-card" style={{ padding: '16px 20px', gap: 14 }} aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div className="dl-sk" style={{ height: 14, width: 180 }} />
              <div className="dl-sk" style={{ height: 14, flex: 1, maxWidth: 220 }} />
              <div className="dl-sk" style={{ height: 14, width: 64, marginLeft: 'auto' }} />
              <div className="dl-sk" style={{ height: 8, width: 120, borderRadius: 99 }} />
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          style={{
            padding: '14px 16px',
            borderRadius: 12,
            background: 'rgba(220, 38, 38, 0.08)',
            border: '1px solid rgba(220, 38, 38, 0.25)',
            color: 'var(--danger)',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {error}
        </div>
      ) : tree.roots.length === 0 ? (
        <div className="dl-empty">
          No file metadata was recorded for this scan yet. Run a new scan to inspect the folder breakdown.
        </div>
      ) : (
        <>
          <div className="dl-tbw">
            <table className="dl-tb dl-tree">
              <thead>
                <tr>
                  <th scope="col">Folder</th>
                  <th scope="col">Largest item</th>
                  <th scope="col" className="r">Files</th>
                  <th scope="col" className="r">Size</th>
                  <th scope="col" style={{ width: '22%' }}>Share</th>
                </tr>
              </thead>
              <tbody>
                <TreeRows
                  nodes={tree.roots}
                  depth={0}
                  parentBytes={tree.totalBytes}
                  openIds={openIds}
                  onToggle={handleToggle}
                />
              </tbody>
            </table>
          </div>
          {totalResults > results.length && (
            <p className="dl-tree-note">
              Showing folder breakdown built from the top {formatCount(results.length)} largest files of{' '}
              {formatCount(totalResults)} recorded files.
            </p>
          )}
        </>
      )}
    </div>
  );
}
