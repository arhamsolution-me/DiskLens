import React, { useState } from 'react';
import { FolderTreeNode, FolderTreeSummary, formatBytes } from '../../lib/folder-tree';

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
        <tr
          key={node.id}
          className="border-t border-[#334155]/70 transition-colors hover:bg-[#0F172A]/40 light-orange:border-[#E2E8F0] light-orange:hover:bg-[#F8FAFC]"
        >
          <td className="px-4 py-3 font-mono text-xs text-[#F8FAFC] light-orange:text-[#0F172A]">
            <div
              className="flex items-center gap-2"
              style={{ paddingLeft: `${node.depth * 18}px` }}
            >
              {node.depth > 0 && (
                <span
                  aria-hidden="true"
                  className="inline-block h-4 w-px bg-[#334155] light-orange:bg-[#E2E8F0]"
                />
              )}
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleNode(node.id)}
                  aria-expanded={isOpen}
                  aria-label={`Toggle ${node.fullPath}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded text-[#94A3B8] hover:text-[#F97316] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316]"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    className={`h-3.5 w-3.5 transition-transform duration-150 motion-reduce:transition-none ${
                      isOpen ? 'rotate-90' : ''
                    }`}
                    fill="currentColor"
                  >
                    <path d="M6 3.5L11 8l-5 4.5V3.5z" />
                  </svg>
                </button>
              ) : (
                <span className="inline-block w-8 text-center text-[#94A3B8]/50">•</span>
              )}
              <span className="truncate">{node.fullPath}</span>
            </div>
          </td>
          <td className="px-4 py-3 font-mono text-xs text-[#94A3B8] light-orange:text-[#52525B]">
            {node.largestItemName} ({formatBytes(node.largestItemBytes)})
          </td>
          <td className="px-4 py-3 text-right text-xs tabular-nums text-[#F8FAFC] light-orange:text-[#0F172A]">
            {node.fileCount.toLocaleString()}
          </td>
          <td className="px-4 py-3 text-right text-xs font-semibold tabular-nums text-[#F8FAFC] light-orange:text-[#0F172A]">
            {formatBytes(node.sizeBytes)}
          </td>
          <td className="px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="h-2 w-24 overflow-hidden rounded-full bg-[#0F172A] light-orange:bg-[#E2E8F0]">
                <div
                  className="h-full rounded-full bg-[#F97316]"
                  style={{ width: `${Math.min(100, node.percentage)}%` }}
                />
              </div>
              <span className="w-10 text-right text-xs tabular-nums text-[#94A3B8] light-orange:text-[#52525B]">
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
      <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-8 text-center text-sm text-[#94A3B8] light-orange:border-[#E2E8F0] light-orange:bg-white light-orange:text-[#52525B]">
        No scan results yet. Start a scan above to inspect folder sizes.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Summary metric strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#334155] bg-[#1E293B] px-4 py-3 light-orange:border-[#E2E8F0] light-orange:bg-white">
          <div className="text-xs uppercase tracking-wide text-[#94A3B8] light-orange:text-[#52525B]">
            Total Scanned
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-[#F8FAFC] light-orange:text-[#0F172A]">
            {formatBytes(summary.totalBytes)}
          </div>
        </div>
        <div className="rounded-xl border border-[#334155] bg-[#1E293B] px-4 py-3 light-orange:border-[#E2E8F0] light-orange:bg-white">
          <div className="text-xs uppercase tracking-wide text-[#94A3B8] light-orange:text-[#52525B]">
            Files Indexed
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-[#F8FAFC] light-orange:text-[#0F172A]">
            {summary.totalFiles.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-[#334155] bg-[#1E293B] px-4 py-3 light-orange:border-[#E2E8F0] light-orange:bg-white">
          <div className="text-xs uppercase tracking-wide text-[#94A3B8] light-orange:text-[#52525B]">
            Folders
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-[#F8FAFC] light-orange:text-[#0F172A]">
            {summary.totalFolders.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Expandable folder table */}
      <div className="overflow-x-auto rounded-xl border border-[#334155] bg-[#1E293B] light-orange:border-[#E2E8F0] light-orange:bg-white">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="text-xs uppercase tracking-wider text-[#94A3B8] light-orange:text-[#52525B]">
              <th className="px-4 py-3 font-medium">Folder</th>
              <th className="px-4 py-3 font-medium">Largest Item</th>
              <th className="px-4 py-3 text-right font-medium">Files</th>
              <th className="px-4 py-3 text-right font-medium">Size</th>
              <th className="px-4 py-3 font-medium">Share</th>
            </tr>
          </thead>
          <tbody>{renderRows(summary.roots)}</tbody>
        </table>
      </div>
    </div>
  );
};
