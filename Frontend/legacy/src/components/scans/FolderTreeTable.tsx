import React, { useState } from 'react';
import { formatBytes } from '../../lib/folder-tree';
import type { FolderTreeNode, FolderTreeSummary } from '../../lib/folder-tree';

export interface FolderTreeTableProps {
  summary: FolderTreeSummary;
  searchQuery?: string;
}

export const FolderTreeTable: React.FC<FolderTreeTableProps> = ({ summary, searchQuery = '' }) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const toggleNode = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesSearch = (node: FolderTreeNode): boolean => {
    if (!normalizedQuery) return true;
    if (
      node.fullPath.toLowerCase().includes(normalizedQuery) ||
      node.largestItemName.toLowerCase().includes(normalizedQuery)
    ) {
      return true;
    }
    return node.children.some(matchesSearch);
  };

  const renderRows = (nodes: FolderTreeNode[]): React.ReactNode[] => {
    const rows: React.ReactNode[] = [];
    for (const node of nodes) {
      if (!matchesSearch(node)) continue;
      const hasChildren = node.children.length > 0;
      const isOpen = Boolean(expanded[node.id]) || Boolean(normalizedQuery);

      rows.push(
        <tr key={node.id}>
          <td style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingLeft: `${node.depth * 18}px` }}>
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleNode(node.id)}
                  aria-expanded={isOpen}
                  aria-label={`Toggle ${node.fullPath}`}
                  className="dl-scan-toggle-btn"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    width="14"
                    height="14"
                    style={{ transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform 150ms' }}
                    fill="currentColor"
                  >
                    <path d="M6 3.5L11 8l-5 4.5V3.5z" />
                  </svg>
                </button>
              ) : (
                <span style={{ display: 'inline-block', width: 28, textAlign: 'center', opacity: 0.5 }}>•</span>
              )}
              <span>{node.fullPath}</span>
            </div>
          </td>
          <td style={{ color: 'var(--muted, #94a3b8)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }}>
            {node.largestItemName} ({formatBytes(node.largestItemBytes)})
          </td>
          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {node.fileCount.toLocaleString()}
          </td>
          <td style={{ textAlign: 'right', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
            {formatBytes(node.sizeBytes)}
          </td>
          <td>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div className="dl-scan-bar-track">
                <div className="dl-scan-bar-fill" style={{ width: `${Math.min(100, node.percentage)}%` }} />
              </div>
              <span style={{ width: 42, textAlign: 'right', fontSize: 12, color: 'var(--muted, #94a3b8)' }}>
                {node.percentage}%
              </span>
            </div>
          </td>
        </tr>
      );

      if (hasChildren && isOpen) {
        rows.push(...renderRows(node.children));
      }
    }
    return rows;
  };

  if (summary.roots.length === 0) {
    return (
      <div className="dl-scan-empty">
        No scan results yet. Start a scan above to inspect folder sizes.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="dl-scan-metrics">
        <div className="dl-scan-metric-card">
          <div className="dl-scan-metric-label">Total Scanned</div>
          <div className="dl-scan-metric-value">{formatBytes(summary.totalBytes)}</div>
        </div>
        <div className="dl-scan-metric-card">
          <div className="dl-scan-metric-label">Files Indexed</div>
          <div className="dl-scan-metric-value">{summary.totalFiles.toLocaleString()}</div>
        </div>
        <div className="dl-scan-metric-card">
          <div className="dl-scan-metric-label">Folders</div>
          <div className="dl-scan-metric-value">{summary.totalFolders.toLocaleString()}</div>
        </div>
      </div>

      <div className="dl-scan-table-wrap">
        <table className="dl-scan-table">
          <thead>
            <tr>
              <th>Folder</th>
              <th>Largest Item</th>
              <th style={{ textAlign: 'right' }}>Files</th>
              <th style={{ textAlign: 'right' }}>Size</th>
              <th>Share</th>
            </tr>
          </thead>
          <tbody>{renderRows(summary.roots)}</tbody>
        </table>
      </div>
    </div>
  );
};
