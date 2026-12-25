import React from 'react';
import { validateScanPath } from '../../lib/folder-tree';
import type { ScanMode } from '../../lib/folder-tree';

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
    <section aria-label="Scan configuration" className="dl-scan-panel">
      <div className="dl-scan-panel-top">
        <div role="radiogroup" aria-label="Scan scope" className="dl-scan-radiogroup">
          <button
            type="button"
            role="radio"
            aria-checked={scanMode === 'full_scan'}
            disabled={disabled}
            onClick={() => onScanModeChange('full_scan')}
            className={`dl-scan-radio ${scanMode === 'full_scan' ? 'is-active' : ''}`}
          >
            Full system scan
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={scanMode === 'custom_scan'}
            disabled={disabled}
            onClick={() => onScanModeChange('custom_scan')}
            className={`dl-scan-radio ${scanMode === 'custom_scan' ? 'is-active' : ''}`}
          >
            Custom folder
          </button>
        </div>

        <div className="dl-scan-options">
          <label className="dl-scan-checkbox-label">
            <input
              type="checkbox"
              checked={includeHidden}
              disabled={disabled}
              onChange={(e) => onIncludeHiddenChange(e.target.checked)}
            />
            <span>Include hidden files</span>
          </label>

          <label className="dl-scan-checkbox-label">
            <input
              type="checkbox"
              checked={hashDuplicates}
              disabled={disabled}
              onChange={(e) => onHashDuplicatesChange(e.target.checked)}
            />
            <span>Hash files for duplicates</span>
          </label>
        </div>
      </div>

      {scanMode === 'full_scan' ? (
        <div className="dl-scan-root-card">
          <div>
            <code style={{ color: '#f97316', marginRight: 8 }}>/</code>
            <span>Full system root scan approved</span>
          </div>
          <span className="dl-scan-ready-pill">Ready</span>
        </div>
      ) : (
        <div className="dl-scan-custom-box">
          <div>
            <label htmlFor="custom-scan-path" style={{ display: 'block', marginBottom: 6, fontSize: 12 }}>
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
              className={`dl-scan-input ${!pathCheck.valid && customPath.length > 0 ? 'is-invalid' : ''}`}
            />
            {!pathCheck.valid && customPath.length > 0 && (
              <p role="alert" className="dl-scan-error">
                {pathCheck.error}
              </p>
            )}
          </div>

          <div className="dl-scan-chips">
            <span style={{ fontSize: 12, color: 'var(--muted, #94a3b8)' }}>Quick select:</span>
            {QUICK_PATHS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={disabled}
                onClick={() => onCustomPathChange(preset)}
                className="dl-scan-chip"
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
