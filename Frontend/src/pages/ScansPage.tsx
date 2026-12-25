import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FolderTreeTable } from '../components/scans/FolderTreeTable';
import { LiquidScanButton } from '../components/scans/LiquidScanButton';
import { ScanConfigPanel } from '../components/scans/ScanConfigPanel';
import { ScanSkeleton } from '../components/scans/ScanSkeleton';
import {
  buildCreateScanPayload,
  buildFolderTree,
  JobStatus,
  ScanMode,
  ScanResultRow,
  validateScanPath,
} from '../lib/folder-tree';

export interface AgentDevice {
  id: string;
  hostname?: string;
  device_name?: string;
  status?: string;
}

export interface ScanJob {
  id: string;
  device_id: string;
  scan_mode: ScanMode;
  target_path: string;
  status: JobStatus;
  progress?: number;
  error_message?: string | null;
}

export interface ScansPageProps {
  apiBaseUrl?: string;
  getAuthToken?: () => Promise<string | null>;
  onNavigateHistory?: () => void;
  searchQuery?: string;
}

const ACTIVE_STATUSES: ReadonlySet<JobStatus> = new Set(['queued', 'claimed', 'running']);

export const ScansPage: React.FC<ScansPageProps> = ({
  apiBaseUrl = '',
  getAuthToken,
  onNavigateHistory,
  searchQuery = '',
}) => {
  const [devices, setDevices] = useState<AgentDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [scanMode, setScanMode] = useState<ScanMode>('full_scan');
  const [customPath, setCustomPath] = useState<string>('');
  const [includeHidden, setIncludeHidden] = useState<boolean>(true);
  const [hashDuplicates, setHashDuplicates] = useState<boolean>(true);

  const [activeJob, setActiveJob] = useState<ScanJob | null>(null);
  const [results, setResults] = useState<ScanResultRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const authHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const token = getAuthToken ? await getAuthToken() : null;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }, [getAuthToken]);

  // Load user's paired agents
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const headers = await authHeaders();
        const res = await fetch(`${apiBaseUrl}/api/agents`, { headers });
        if (!res.ok) return;
        const data = await res.json();
        const list: AgentDevice[] = Array.isArray(data) ? data : data.agents || [];
        if (!cancelled) {
          setDevices(list);
          if (list.length > 0 && !selectedDeviceId) {
            setSelectedDeviceId(list[0].id);
          }
        }
      } catch {
        // Non-fatal on initial mount
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, authHeaders, selectedDeviceId]);

  const fetchJobResults = useCallback(
    async (jobId: string) => {
      try {
        const headers = await authHeaders();
        const res = await fetch(`${apiBaseUrl}/api/jobs/${jobId}/results?limit=50&offset=0`, {
          headers,
        });
        if (!res.ok) return;
        const data = await res.json();
        const rows: ScanResultRow[] = Array.isArray(data) ? data : data.results || [];
        setResults(rows);
      } catch {
        // Ignore transient fetch errors
      }
    },
    [apiBaseUrl, authHeaders]
  );

  // Poll active job status until terminal state
  useEffect(() => {
    if (!activeJob || !ACTIVE_STATUSES.has(activeJob.status)) return;

    const timer = setInterval(async () => {
      try {
        const headers = await authHeaders();
        const res = await fetch(`${apiBaseUrl}/api/jobs?limit=20&offset=0`, { headers });
        if (!res.ok) return;
        const data = await res.json();
        const jobs: ScanJob[] = Array.isArray(data) ? data : data.jobs || [];
        const updated = jobs.find((j) => j.id === activeJob.id);
        if (!updated) return;

        setActiveJob(updated);
        if (updated.status === 'completed') {
          await fetchJobResults(updated.id);
        } else if (updated.status === 'failed') {
          setError(updated.error_message || 'Scan failed on Local Agent.');
        }
      } catch {
        // Keep polling on transient network error
      }
    }, 2500);

    return () => clearInterval(timer);
  }, [activeJob, apiBaseUrl, authHeaders, fetchJobResults]);

  const handleStartScan = async () => {
    setError(null);
    if (!selectedDeviceId) {
      setError('Select or pair a Local Agent before starting a scan.');
      return;
    }
    if (scanMode === 'custom_scan') {
      const check = validateScanPath(customPath);
      if (!check.valid) {
        setError(check.error || 'Invalid scan path.');
        return;
      }
    }

    setSubmitting(true);
    setResults([]);
    try {
      const headers = await authHeaders();
      const payload = buildCreateScanPayload({
        deviceId: selectedDeviceId,
        scanMode,
        customPath,
        includeHidden,
        hashDuplicates,
      });

      const res = await fetch(`${apiBaseUrl}/api/jobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      const body = await res.json();
      if (!res.ok) {
        setError(body?.error?.message || 'Failed to queue scan job.');
        return;
      }

      const job: ScanJob = body.job || body;
      setActiveJob(job);
    } catch {
      setError('Network error while starting scan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelScan = async () => {
    if (!activeJob || !ACTIVE_STATUSES.has(activeJob.status)) return;
    try {
      const headers = await authHeaders();
      const res = await fetch(`${apiBaseUrl}/api/jobs/${activeJob.id}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        setActiveJob({ ...activeJob, status: 'cancelled' });
      }
    } catch {
      setError('Could not cancel scan job.');
    }
  };

  const isJobActive = Boolean(activeJob && ACTIVE_STATUSES.has(activeJob.status));
  const treeSummary = useMemo(() => buildFolderTree(results), [results]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F8FAFC] light-orange:text-[#0F172A]">
            Scans
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8] light-orange:text-[#52525B]">
            Configure scan scope and start a new disk analysis
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {devices.length > 0 ? (
            <select
              aria-label="Target device"
              value={selectedDeviceId}
              disabled={isJobActive || submitting}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="h-11 rounded-lg border border-[#334155] bg-[#1E293B] px-3 text-sm text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] light-orange:border-[#E2E8F0] light-orange:bg-white light-orange:text-[#0F172A]"
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.device_name || d.hostname || d.id}
                </option>
              ))}
            </select>
          ) : (
            <span className="rounded-lg border border-[#334155] bg-[#1E293B] px-3 py-2 text-xs text-[#94A3B8] light-orange:border-[#E2E8F0] light-orange:bg-white light-orange:text-[#52525B]">
              No Local Agent paired — pair one on <span className="font-mono text-[#F97316]">/pairing</span>
            </span>
          )}

          {isJobActive && (
            <button
              type="button"
              onClick={handleCancelScan}
              className="h-11 rounded-full border border-[#B91C1C]/60 px-4 text-sm font-medium text-[#F8FAFC] hover:bg-[#B91C1C]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] light-orange:text-[#B91C1C]"
            >
              Cancel scan
            </button>
          )}

          <LiquidScanButton
            status={activeJob?.status ?? 'idle'}
            progress={activeJob?.progress ?? 0}
            disabled={submitting}
            onStart={handleStartScan}
            onViewHistory={onNavigateHistory}
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#B91C1C]/60 bg-[#B91C1C]/15 px-4 py-3 text-sm text-[#F8FAFC] light-orange:text-[#B91C1C]"
        >
          {error}
        </div>
      )}

      <ScanConfigPanel
        scanMode={scanMode}
        onScanModeChange={setScanMode}
        customPath={customPath}
        onCustomPathChange={setCustomPath}
        includeHidden={includeHidden}
        onIncludeHiddenChange={setIncludeHidden}
        hashDuplicates={hashDuplicates}
        onHashDuplicatesChange={setHashDuplicates}
        disabled={isJobActive || submitting}
      />

      {isJobActive ? (
        <ScanSkeleton
          statusLabel={`Job ${activeJob?.status ?? 'running'} (${activeJob?.progress ?? 0}%)...`}
        />
      ) : (
        <FolderTreeTable summary={treeSummary} searchQuery={searchQuery} />
      )}
    </div>
  );
};
