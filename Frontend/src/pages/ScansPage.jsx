import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { formatBytes, formatCount } from '../lib/diskStats';
import FolderTreeTable from '../components/FolderTreeTable';

export default function ScansPage({
  jobs,
  activeDevices,
  dataUnavailable = false,
  initialMode = 'quick_scan',
  onRefresh,
  onNavigate,
}) {
  const [scanMode, setScanMode] = useState(initialMode);
  const [selectedDeviceId, setSelectedDeviceId] = useState(activeDevices[0]?.id || '');
  const [targetPath, setTargetPath] = useState('');
  const [fullScanApproved, setFullScanApproved] = useState(false);
  const [includeHidden, setIncludeHidden] = useState(true);
  const [hashDuplicates, setHashDuplicates] = useState(true);
  const [ignorePackages, setIgnorePackages] = useState(true);
  const [creatingScan, setCreatingScan] = useState(false);
  const [stoppingScan, setStoppingScan] = useState(false);
  const [scanMsg, setScanMsg] = useState({ type: '', text: '' });

  // Track the scan completed or stopped during this session so its folder tree appears right underneath
  const trackedJobIdRef = useRef(null);
  const prevActiveIdsRef = useRef(new Set());
  const [resultJobId, setResultJobId] = useState(null);
  const [resultIsPartial, setResultIsPartial] = useState(false);
  const [waitingForPartial, setWaitingForPartial] = useState(false);
  const [scanResults, setScanResults] = useState([]);
  const [scanResultsTotal, setScanResultsTotal] = useState(0);
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState('');

  useEffect(() => {
    setScanMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (!activeDevices.some(d => d.id === selectedDeviceId) && activeDevices.length > 0) {
      setSelectedDeviceId(activeDevices[0].id);
    }
  }, [activeDevices, selectedDeviceId]);

  const activeJobs = jobs.filter(
    (j) => j.status === 'running' || j.status === 'claimed' || j.status === 'queued',
  );
  const runningJob = jobs.find((j) => j.status === 'running' || j.status === 'claimed') || null;
  const queuedJob = !runningJob ? jobs.find((j) => j.status === 'queued') || null : null;
  const stoppableJob = runningJob || queuedJob;
  const runningProgress = Math.min(100, Math.max(0, Number(runningJob?.progress) || 0));
  const device = activeDevices.find(d => d.id === selectedDeviceId);
  const path = targetPath.trim();
  const invalidPath = path && (!/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(path) || path.split(/[\\/]/).includes('..'));
  const phase = queuedJob ? 'Queued' : runningJob?.status === 'claimed' ? 'Connecting'
    : runningProgress >= 98 ? 'Fetching Results' : 'Scanning';

  useEffect(() => {
    if (activeJobs.length === 0) return;
    const t = setInterval(() => { if (!document.hidden) onRefresh(); }, 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJobs.length, runningJob?.id]);

  // Detect when a tracked or active job completes (or fails/cancels)
  useEffect(() => {
    const trackedId = trackedJobIdRef.current;
    if (trackedId) {
      const tracked = jobs.find((j) => j.id === trackedId);
      if (tracked?.status === 'completed') {
        trackedJobIdRef.current = null;
        setResultJobId(tracked.id);
        setResultIsPartial(false);
        setWaitingForPartial(false);
        setScanMsg({ type: 'success', text: 'Scan complete. Folder breakdown is shown below and saved in Scan history.' });
      } else if (tracked?.status === 'cancelled') {
        trackedJobIdRef.current = null;
        setResultJobId(tracked.id);
        setResultIsPartial(true);
        setWaitingForPartial(Number(tracked.files_scanned) > 0);
        setScanMsg({
          type: 'info',
          text: 'Scan stopped. Showing files collected so far.',
        });
      } else if (tracked?.status === 'failed') {
        trackedJobIdRef.current = null;
        setScanMsg({
          type: 'error',
          text: 'Scan failed. Check Scan history for details.',
        });
      }
    } else {
      const finishedFromActive = jobs.find(
        (j) => j.status === 'completed' && prevActiveIdsRef.current.has(j.id),
      );
      if (finishedFromActive) {
        setResultJobId(finishedFromActive.id);
        setResultIsPartial(false);
        setWaitingForPartial(false);
      }
    }
    prevActiveIdsRef.current = new Set(activeJobs.map((j) => j.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs]);

  // Fetch real scan results (and briefly retry when a stopped scan is still uploading partial batches)
  useEffect(() => {
    if (!resultJobId) return;
    let cancelled = false;
    let timer = null;
    let attempts = 0;

    async function loadResults() {
      if (attempts === 0) {
        setLoadingResults(true);
        setResultsError('');
      }
      try {
        const data = await api.getAllJobResults(resultJobId);
        if (cancelled) return;
        const rows = Array.isArray(data?.results) ? data.results : [];
        const total = Number(data?.total ?? rows.length) || 0;
        setScanResults(rows);
        setScanResultsTotal(total);

        if (waitingForPartial && rows.length === 0 && attempts < 10) {
          attempts += 1;
          timer = setTimeout(loadResults, 2500);
          return;
        }
        if (waitingForPartial) {
          setWaitingForPartial(false);
          if (rows.length > 0 && onRefresh) {
            onRefresh();
          }
        }
      } catch (err) {
        if (cancelled) return;
        setScanResults([]);
        setScanResultsTotal(0);
        setWaitingForPartial(false);
        setResultsError(err.message || 'Could not load scan results.');
      } finally {
        if (!cancelled) setLoadingResults(false);
      }
    }

    loadResults();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultJobId, waitingForPartial]);

  const resultJob = resultJobId ? jobs.find((j) => j.id === resultJobId) || null : null;

  async function handleCreateScan(e) {
    if (e?.preventDefault) e.preventDefault();
    if (creatingScan || stoppableJob) return;
    if (scanMode === 'custom_scan' && invalidPath) {
      document.getElementById('scan-path')?.focus();
      return;
    }
    setScanMsg({ type: '', text: '' });

    if (!selectedDeviceId || !device) {
      setScanMsg({ type: 'error', text: 'Pair a Local Agent first to run scans on your computer.' });
      return;
    }

    if (scanMode === 'custom_scan' && !targetPath.trim()) {
      setScanMsg({ type: 'error', text: 'Enter a target folder path (e.g. E:\\Projects).' });
      return;
    }
    if (scanMode === 'full_scan' && !fullScanApproved) {
      setScanMsg({ type: 'error', text: 'Please confirm permission before starting a Full system scan.' });
      return;
    }

    setCreatingScan(true);
    try {
      // The first dashboard snapshot can predate the agent's first heartbeat.
      const { devices } = await api.getAgents();
      const current = devices.find(d => d.id === selectedDeviceId && !d.revokedAt && !d.revoked_at);
      if (!current || !['online', 'paired'].includes(current.status)) {
        setScanMsg({ type: 'error', text: current?.status === 'registered'
          ? 'Waiting for the first agent heartbeat. Keep the agent running and retry shortly.'
          : 'Your Local Agent is offline. Please start the agent on your computer to run a scan.' });
        await onRefresh();
        return;
      }
      const created = await api.createJob({
        deviceId: selectedDeviceId,
        scanMode,
        targetPath: scanMode === 'custom_scan' ? targetPath.trim() : '',
        fullScanApproved: scanMode === 'full_scan' ? fullScanApproved : false,
        options: { includeHidden, hashDuplicates, ignorePackages },
      });
      trackedJobIdRef.current = created?.job?.id || created?.id || null;
      setResultJobId(null);
      setResultIsPartial(false);
      setWaitingForPartial(false);
      setScanResults([]);
      setScanResultsTotal(0);
      setResultsError('');
      setScanMsg({ type: 'success', text: 'Scan queued. Your Local Agent will pick it up automatically.' });
      setTargetPath('');
      await onRefresh();
    } catch (err) {
      setScanMsg({ type: 'error', text: err.message || 'Could not queue scan job.' });
    } finally {
      setCreatingScan(false);
    }
  }

  async function handleStopScan() {
    if (!stoppableJob?.id || stoppingScan) return;
    setStoppingScan(true);
    setScanMsg({ type: '', text: '' });
    try {
      await api.cancelJob(stoppableJob.id);
      trackedJobIdRef.current = null;
      const hadStarted = stoppableJob.status !== 'queued';
      setResultJobId(stoppableJob.id);
      setResultIsPartial(true);
      setWaitingForPartial(hadStarted);
      setScanResults([]);
      setScanResultsTotal(0);
      setResultsError('');
      setScanMsg({
        type: 'info',
        text: hadStarted
          ? 'Stop requested. Your Local Agent is uploading the files scanned so far…'
          : 'Queued scan cancelled.',
      });
      await onRefresh();
    } catch (err) {
      setScanMsg({ type: 'error', text: err.message || 'Could not stop scan.' });
    } finally {
      setStoppingScan(false);
    }
  }

  const noticeStyle =
    scanMsg.type === 'error'
      ? { color: 'var(--danger)', background: 'rgba(220,38,38,0.08)' }
      : scanMsg.type === 'info'
        ? { color: 'var(--dl-chip-fg)', background: 'var(--dl-chip-bg)' }
        : { color: 'var(--positive)', background: 'rgba(22,163,74,0.08)' };

  return (
    <>
      <header className="dl-ph">
        <div>
          <h1>Scans</h1>
          <p>Configure scan scope and monitor your current scan</p>
        </div>
        <div className="dl-acts">
          {dataUnavailable && activeDevices.length === 0 ? (
            <button type="button" className="dl-b1" disabled>Connection unavailable</button>
          ) : activeDevices.length === 0 ? (
            <button type="button" className="dl-b1" onClick={() => onNavigate('agent')}>
              Pair Local Agent
            </button>
          ) : (
            <>
              <button
                type="button"
                className="dl-liq"
                disabled={dataUnavailable || creatingScan || Boolean(stoppableJob)}
                onClick={handleCreateScan}
              >
                <span
                  className="dl-lv"
                  style={{
                    height: runningJob ? `${runningProgress}%` : '0%',
                    opacity: runningJob ? 1 : 0,
                  }}
                >
                  {runningProgress < 100 && <span className="dl-w dl-w1" />}
                  {runningProgress < 100 && <span className="dl-w dl-w2" />}
                </span>
                <span className="dl-lb" style={{ color: 'var(--focus)' }}>
                  {runningJob
                    ? `${phase} · ${runningProgress}%`
                    : queuedJob ? 'Queued' : creatingScan
                      ? 'Starting…'
                      : 'Start scan'}
                </span>
                {runningJob && (
                  <span
                    className="dl-lb-white"
                    aria-hidden="true"
                    style={{ clipPath: `inset(${Math.max(0, 100 - runningProgress)}% 0 0 0)` }}
                  >
                    {`${phase} · ${runningProgress}%`}
                  </span>
                )}
              </button>

              {stoppableJob && (
                <button
                  type="button"
                  className="dl-b2"
                  disabled={stoppingScan}
                  onClick={handleStopScan}
                  style={{
                    borderColor: '#DC2626',
                    color: 'var(--danger)',
                    minHeight: 52,
                    borderRadius: 99,
                    padding: '0 22px',
                  }}
                >
                  {stoppingScan ? 'Stopping…' : 'Stop scan'}
                </button>
              )}
            </>
          )}
        </div>
      </header>

      <section className="dl-card">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <div className="dl-seg" role="group" aria-label="Scan mode">
            {[
              ['quick_scan', 'Quick scan'],
              ['custom_scan', 'Custom folder'],
              ['full_scan', 'Full system'],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={scanMode === val}
                className={`dl-seg-btn${scanMode === val ? ' active' : ''}`}
                onClick={() => {
                  if (val === scanMode) return;
                  setScanMode(val);
                  setFullScanApproved(false);
                  setScanMsg({ type: '', text: '' });
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 20px', alignItems: 'center' }}>
            {[
              ['Include hidden files', includeHidden, setIncludeHidden],
              ['Hash files for duplicates', hashDuplicates, setHashDuplicates],
              ['Ignore packages', ignorePackages, setIgnorePackages],
            ].map(([label, checked, setter]) => (
              <label
                key={label}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 14,
                  fontWeight: 500,
                  color: 'var(--dl-text-secondary)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setter(e.target.checked)}
                  style={{ width: 18, height: 18, accentColor: '#F97316', cursor: 'pointer' }}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <form onSubmit={handleCreateScan} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
            <label className="dl-fld">
              <span>Target device</span>
              <select
                className="dl-select"
                aria-label="Target device" disabled={!activeDevices.length} value={selectedDeviceId}
                onChange={(e) => { setSelectedDeviceId(e.target.value); setFullScanApproved(false); }}
              >
                {activeDevices.length === 0 ? (
                  <option value="">{dataUnavailable ? 'Unable to load devices' : 'No devices paired'}</option>
                ) : (
                  activeDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.deviceName || d.device_name} ({d.osName || d.os_name})
                    </option>
                  ))
                )}
              </select>
              {device && <span className="dl-device-state">Last reported status · {device.status || 'Unknown'}</span>}
            </label>

            {scanMode === 'custom_scan' && (
              <label className="dl-fld">
                <span>Folder path</span>
                <input
                  className="dl-input"
                  type="text"
                  aria-label="Folder path" id="scan-path" maxLength={1024} aria-invalid={Boolean(invalidPath)} aria-describedby="path-help"
                  value={targetPath}
                  onChange={(e) => { setTargetPath(e.target.value); setScanMsg({ type: '', text: '' }); }}
                  placeholder="E:\Projects"
                />
                <span id="path-help" role={invalidPath ? 'alert' : undefined}>{invalidPath ? 'Use an absolute path without parent traversal (..).' : 'Example: E:\\Projects or /home/user/Projects'}</span>
              </label>
            )}
          </div>

          {scanMode === 'full_scan' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="dl-dup-box dl-permission" style={{ fontSize: 13, color: 'var(--dl-text-secondary)' }}>
                Full system scan runs across your entire primary drive automatically — no path needed. Your selected options above (hidden files, hashing, and ignoring package/module folders) are applied automatically.
              </div>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 14, color: 'var(--dl-text-secondary)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={fullScanApproved}
                  onChange={(e) => setFullScanApproved(e.target.checked)}
                  style={{ width: 18, height: 18, accentColor: '#F97316', marginTop: 2 }}
                />
                <span>I approve scanning the full filesystem (protected OS system folders remain excluded).</span>
              </label>
            </div>
          )}

          {scanMsg.text && !(runningJob && scanMsg.type === 'success') && (
            <div
              role="status"
              style={{
                fontSize: 13,
                fontWeight: 600,
                padding: '10px 14px',
                borderRadius: 10,
                ...noticeStyle,
              }}
            >
              {scanMsg.text}
            </div>
          )}
        </form>
      </section>

      {stoppableJob && <div className="dl-scan-phase" role="status">
        {phase}{queuedJob && ' · Waiting for the agent'}
        <progress aria-label="Scan progress" value={runningJob ? runningProgress : undefined} max="100" />
      </div>}
      {runningJob ? (
        <div aria-busy="true" aria-label="Scanning disk" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="dl-kpi-strip">
            <div className="dl-kpi-cell">
              <div className="dl-kpi-lbl">Target</div>
              <div className="dl-kpi-val" style={{ fontSize: 16 }}>
                {runningJob.target_path || (runningJob.scan_mode === 'full_scan' ? 'Full system' : 'User folders')}
              </div>
            </div>
            <div className="dl-kpi-cell">
              <div className="dl-kpi-lbl">Progress</div>
              <div className="dl-kpi-val" style={{ color: 'var(--focus)', fontSize: runningProgress >= 98 ? 16 : undefined }}>
                {runningProgress >= 98 ? 'Fetching Results' : `${runningProgress}%`}
              </div>
            </div>
            <div className="dl-kpi-cell">
              <div className="dl-kpi-lbl">Files scanned</div>
              <div className="dl-kpi-val">{formatCount(runningJob.files_scanned)}</div>
            </div>
            <div className="dl-kpi-cell">
              <div className="dl-kpi-lbl">Size scanned</div>
              <div className="dl-kpi-val">{formatBytes(runningJob.bytes_scanned)}</div>
            </div>
          </div>
          <div className="dl-card" style={{ padding: '16px 20px', gap: 14 }}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <div className="dl-sk" style={{ height: 14, width: 180 }} />
                <div className="dl-sk" style={{ height: 14, flex: 1, maxWidth: 220 }} />
                <div className="dl-sk" style={{ height: 14, width: 64, marginLeft: 'auto' }} />
                <div className="dl-sk" style={{ height: 8, width: 120, borderRadius: 99 }} />
              </div>
            ))}
          </div>
        </div>
      ) : resultJob ? (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Scan folder breakdown">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: 'var(--dl-text)' }}>
              {resultIsPartial ? 'Partial folder breakdown (scan stopped)' : 'Folder breakdown'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              style={{
                background: 'none',
                border: 0,
                padding: 0,
                color: 'var(--dl-chip-fg)',
                fontWeight: 600,
                fontSize: 13,
              }}
            >
              View in Scan history
            </button>
          </div>
          <FolderTreeTable
            job={resultJob}
            results={scanResults}
            totalResults={scanResultsTotal}
            loading={loadingResults || (waitingForPartial && scanResults.length === 0)}
            error={resultsError}
          />
        </section>
      ) : null}
    </>
  );
}
