import React from 'react';
import { ScanMode, validateScanPath } from '../../lib/folder-tree';

export interface ScanConfigPanelProps {
  scanMode: ScanMode;
  onScanModeChange: (mode: ScanMode) => void;
  customPath: string;
  onCustomPathChange: (path: string) => void;
  includeHidden: boolean;
  onIncludeHiddenChange: (val: boolean) => void;
  hashDuplicates: boolean;
  onHashDuplicatesChange: (val: boolean) => void;
  disabled?: boolean;
}

const QUICK_PATHS = [
  '/home/user/Videos',
  '/home/user/Projects',
  '/home/user/Downloads',
  'C:\\Users\\Public',
];

export const ScanConfigPanel: React.FC<ScanConfigPanelProps> = ({
  scanMode,
  onScanModeChange,
  customPath,
  onCustomPathChange,
  includeHidden,
  onIncludeHiddenChange,
  hashDuplicates,
  onHashDuplicatesChange,
  disabled = false,
}) => {
  const pathCheck = scanMode === 'custom_scan' ? validateScanPath(customPath) : { valid: true, error: undefined };

  return (
    <section
      aria-label="Scan configuration"
      className="rounded-xl border border-[#334155] bg-[#1E293B] p-4 light-orange:border-[#E2E8F0] light-orange:bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        {/* Segmented radio tabs */}
        <div
          role="radiogroup"
          aria-label="Scan scope"
          className="inline-flex rounded-lg border border-[#334155] bg-[#0F172A] p-1 light-orange:border-[#E2E8F0] light-orange:bg-[#F8FAFC]"
        >
          <button
            type="button"
            role="radio"
            aria-checked={scanMode === 'full_scan'}
            disabled={disabled}
            onClick={() => onScanModeChange('full_scan')}
            className={`rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] ${
              scanMode === 'full_scan'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#F97316] text-white shadow-sm'
                : 'text-[#94A3B8] hover:text-[#F8FAFC] light-orange:text-[#52525B] light-orange:hover:text-[#0F172A]'
            }`}
          >
            Full system scan
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={scanMode === 'custom_scan'}
            disabled={disabled}
            onClick={() => onScanModeChange('custom_scan')}
            className={`rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] ${
              scanMode === 'custom_scan'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#F97316] text-white shadow-sm'
                : 'text-[#94A3B8] hover:text-[#F8FAFC] light-orange:text-[#52525B] light-orange:hover:text-[#0F172A]'
            }`}
          >
            Custom folder
          </button>
        </div>

        {/* Options */}
        <div className="flex flex-wrap items-center gap-5 text-sm text-[#F8FAFC] light-orange:text-[#0F172A]">
          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              checked={includeHidden}
              disabled={disabled}
              onChange={(e) => onIncludeHiddenChange(e.target.checked)}
              className="h-4 w-4 rounded border-[#334155] accent-[#F97316] focus-visible:ring-2 focus-visible:ring-[#F97316]"
            />
            <span>Include hidden files</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              checked={hashDuplicates}
              disabled={disabled}
              onChange={(e) => onHashDuplicatesChange(e.target.checked)}
              className="h-4 w-4 rounded border-[#334155] accent-[#F97316] focus-visible:ring-2 focus-visible:ring-[#F97316]"
            />
            <span>Hash files for duplicates</span>
          </label>
        </div>
      </div>

      {/* Mode-specific body */}
      {scanMode === 'full_scan' ? (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-[#334155] bg-[#0F172A]/60 px-4 py-3 text-sm light-orange:border-[#E2E8F0] light-orange:bg-[#F8FAFC]">
          <div>
            <span className="font-mono text-xs text-[#F97316]">/</span>
            <span className="ml-2 text-[#F8FAFC] light-orange:text-[#0F172A]">
              Full system root scan approved
            </span>
          </div>
          <span className="rounded-full bg-[#F97316]/15 px-2.5 py-0.5 text-xs font-medium text-[#F97316]">
            Ready
          </span>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="custom-scan-path"
              className="mb-1.5 block text-xs font-medium text-[#94A3B8] light-orange:text-[#52525B]"
            >
              Target folder path
            </label>
            <input
              id="custom-scan-path"
              type="text"
              value={customPath}
              disabled={disabled}
              onChange={(e) => onCustomPathChange(e.target.value)}
              placeholder="/home/user/Videos or C:\Users\Name"
              aria-invalid={!pathCheck.valid}
              className={`w-full rounded-lg border bg-[#0F172A] px-3.5 py-2.5 font-mono text-sm text-[#F8FAFC] placeholder-[#94A3B8]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] light-orange:bg-[#F8FAFC] light-orange:text-[#0F172A] ${
                !pathCheck.valid && customPath.length > 0
                  ? 'border-[#B91C1C]'
                  : 'border-[#334155] light-orange:border-[#E2E8F0]'
              }`}
            />
            {!pathCheck.valid && customPath.length > 0 && (
              <p role="alert" className="mt-1.5 text-xs font-medium text-[#B91C1C]">
                {pathCheck.error}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#94A3B8] light-orange:text-[#52525B]">Quick select:</span>
            {QUICK_PATHS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={disabled}
                onClick={() => onCustomPathChange(preset)}
                className="rounded-md border border-[#334155] bg-[#0F172A] px-2.5 py-1 font-mono text-xs text-[#94A3B8] transition-colors hover:border-[#F97316] hover:text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] light-orange:border-[#E2E8F0] light-orange:bg-[#F8FAFC] light-orange:text-[#52525B] light-orange:hover:text-[#0F172A]"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
