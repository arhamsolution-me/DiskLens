import { Dialog } from '../components/Feedback';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { formatBytes, formatDate } from '../lib/diskStats';

export default function DuplicatesPage({ onNavigate, error, jobId, jobs = [], onSelectJob, duplicateGroups, reclaimableBytes, onRefresh }) {
  const [review, setReview] = useState(false);
  const [movedBytes, setMovedBytes] = useState(0);
  const [trashSelection, setTrashSelection] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [pendingRequestId, setPendingRequestId] = useState(null);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });
  const [failedDetails, setFailedDetails] = useState([]);
  const lastResolvedRef = useRef(null);

  function toggleTrashCopy(groupId, path) {
    setTrashSelection((prev) => {
      const current = new Set(prev[groupId] || []);
      if (current.has(path)) {
        current.delete(path);
      } else {
        current.add(path);
      }
      return { ...prev, [groupId]: Array.from(current) };
    });
  }

  const selectedPaths = useMemo(() => {
    const out = [];
    for (const g of duplicateGroups) {
      const picked = (trashSelection[g.id] || []).slice(0, Math.max(0, g.paths.length - 1));
      out.push(...picked);
    }
    return out;
  }, [duplicateGroups, trashSelection]);

  const trashTotals = useMemo(() => {
    let count = 0;
    let bytes = 0;
    for (const g of duplicateGroups) {
      const picked = (trashSelection[g.id] || []).slice(0, Math.max(0, g.paths.length - 1));
      count += picked.length;
      bytes += picked.length * g.sizeBytes;
    }
    return { count, bytes };
  }, [duplicateGroups, trashSelection]);

  // Check if there is already an active pending request for this scan on load
  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    api
      .getTrashRequests({ jobId, limit: 5 })
      .then((data) => {
        if (cancelled) return;
        const active = (data?.requests || []).find(
          (r) => r.status === 'pending' || r.status === 'awaiting_approval',
        );
        if (active) {
          setPendingRequestId(active.id);
          setStatusMsg({
            type: 'info',
            text:
              active.status === 'awaiting_approval'
                ? 'Your Local Agent is moving the selected duplicate(s) to Recycle Bin / Trash…'
                : 'Request queued. Your Local Agent will move the selected duplicate(s) to Recycle Bin / Trash shortly.',
          });
        }
      })
      .catch(() => {
        // Non-blocking initial check
      });
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  // Poll while waiting for local CLI approval and Recycle Bin move
  useEffect(() => {
    if (!pendingRequestId || !jobId) return;
    let cancelled = false;
    let checking = false;
    const timer = setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const data = await api.getTrashRequests({ jobId, limit: 10 });
        if (cancelled) return;
        const match = (data?.requests || []).find((r) => r.id === pendingRequestId);
        if (!match) return;

        if (match.status === 'awaiting_approval') {
          setStatusMsg({
            type: 'info',
            text: 'Your Local Agent is moving the selected duplicate(s) to Recycle Bin / Trash…',
          });
          return;
        }
        if (match.status === 'pending') {
          return;
        }

        if (lastResolvedRef.current === match.id) return;
        lastResolvedRef.current = match.id;
        // Keep the old paths disabled until the refreshed scan replaces them.
        if (match.status === 'completed' || match.status === 'partial') {
          api.invalidateJobResultsCache(jobId);
          try {
            await onRefresh?.();
          } catch {
            setPendingRequestId(null);
            setTrashSelection({});
            setStatusMsg({ type: 'error', text: 'Trash request processed. Reload to refresh the file list.' });
            return;
          }
        }
        setPendingRequestId(null);

        const moved = new Set(match.moved_paths || []);
        setMovedBytes(duplicateGroups.reduce((sum, group) =>
          sum + group.paths.filter(path => moved.has(path)).length * group.sizeBytes, 0));
        const movedCount = Array.isArray(match.moved_paths) ? match.moved_paths.length : 0;
        const failed = Array.isArray(match.failed_items) ? match.failed_items : [];
        setFailedDetails(failed);

        if (match.status === 'completed') {
          setStatusMsg({
            type: 'success',
            text: `${movedCount} duplicate ${movedCount === 1 ? 'file' : 'files'} moved to Recycle Bin / Trash.`,
          });
          setTrashSelection({});
        } else if (match.status === 'partial') {
          setStatusMsg({
            type: 'info',
            text: `${movedCount} moved to Trash. ${failed.length} could not be moved.`,
          });
          setTrashSelection({});
        } else if (match.status === 'rejected') {
          setStatusMsg({
            type: 'error',
            text: 'Request declined on your computer. No files were moved.',
          });
        } else {
          setStatusMsg({
            type: 'error',
            text: failed[0]?.reason || 'Could not move selected files to Recycle Bin / Trash.',
          });
        }
      } catch {
        setStatusMsg({ type: 'info', text: 'Could not check the agent. Retrying…' });
      } finally {
        checking = false;
      }
    }, 3000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pendingRequestId, jobId, onRefresh, duplicateGroups]);

  async function handleMoveToTrash() {
    if (!jobId || !selectedPaths.length || submitting || pendingRequestId) return;
    setReview(false);
    setMovedBytes(0);
    setSubmitting(true);
    setFailedDetails([]);
    setStatusMsg({ type: '', text: '' });
    try {
      const data = await api.createTrashRequest({ jobId, paths: selectedPaths });
      const req = data?.request;
      if (!req?.id) throw new Error('No request ID received. Refresh to check the status.');
      if (req.id) {
        lastResolvedRef.current = null;
        setPendingRequestId(req.id);
        setStatusMsg({
          type: 'info',
          text: 'Sent to your Local Agent. Moving selected file(s) to Recycle Bin / Trash…',
        });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message || 'Could not send trash request.' });
    } finally {
      setSubmitting(false);
    }
  }

  const busy = submitting || Boolean(pendingRequestId);

  const bannerStyle =
    statusMsg.type === 'error'
      ? { color: 'var(--danger)', background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.25)' }
      : statusMsg.type === 'success'
        ? { color: 'var(--positive)', background: 'rgba(22,163,74,0.08)', border: '1px solid rgba(22,163,74,0.25)' }
        : { color: 'var(--dl-chip-fg)', background: 'var(--dl-chip-bg)', border: '1px solid rgba(249,115,22,0.3)' };

  if (error) return <h1>Duplicates unavailable</h1>;

  return (
    <>
      {review && <Dialog title="Review selected copies" action="Move to Trash" danger
        close={() => setReview(false)} confirm={handleMoveToTrash}>
        <p>{selectedPaths.length} selected · {formatBytes(trashTotals.bytes)}. The agent will move these copies to your device’s Trash.</p>
        <strong>Move to Trash</strong>
        <ul>{selectedPaths.map(path => <li key={path}>{path}</li>)}</ul>
        <strong>Keep on this device</strong>
        <ul>{duplicateGroups.filter(g => trashSelection[g.id]?.length).flatMap(g =>
          g.paths.filter(path => !selectedPaths.includes(path)).map(path => <li key={path}>{path}</li>))}</ul>
      </Dialog>}
      <header className="dl-ph">
        <div>
          <h1>Duplicates</h1>
          <p>Identical files found in your latest scan. Select copies to remove. The last copy in each group is protected.</p>
        </div>
        <div className="dl-acts">
          {jobs.length > 1 && onSelectJob && (
            <select
              className="dl-select"
              aria-label="Select scan to view duplicates"
              value={jobId || ''}
              onChange={(e) => onSelectJob(e.target.value)}
              style={{ maxWidth: 260 }}
            >
              {jobs.map((j, idx) => (
                <option key={j.id} value={j.id}>
                  {idx === 0 ? 'Latest · ' : ''}
                  {formatDate(j.completed_at || j.created_at)} · {j.target_path || j.targetPath || j.scan_mode}
                </option>
              ))}
            </select>
          )}
          {duplicateGroups.length > 0 && <button
            type="button"
            className="dl-b1"
            disabled={trashTotals.count === 0 || !jobId || busy}
            onClick={() => setReview(true)}
          >
            {submitting
              ? 'Sending…'
              : pendingRequestId
                ? 'Moving to Trash…'
                : 'Move selected to Trash'}
          </button>}
        </div>
      </header>

      {trashTotals.count > 0 && !busy && (
        <div className="dl-selection">
          <strong>{trashTotals.count} selected · {formatBytes(trashTotals.bytes)}</strong>
          <button className="dl-b2" onClick={() => setTrashSelection({})}>Clear</button>
          <button className="dl-b1" onClick={() => setReview(true)}>Review</button>
        </div>
      )}
      <div className="dl-kpi-strip">
        <div className="dl-kpi-cell">
          <div className="dl-kpi-lbl">Reclaimable space</div>
          <div className="dl-kpi-val" style={{ color: 'var(--focus)' }}>{formatBytes(reclaimableBytes)}</div>
        </div>
        <div className="dl-kpi-cell">
          <div className="dl-kpi-lbl">Duplicate groups</div>
          <div className="dl-kpi-val">{duplicateGroups.length}</div>
        </div>
        <div className="dl-kpi-cell">
          <div className="dl-kpi-lbl">Selected for Trash</div>
          <div className="dl-kpi-val">
            {trashTotals.count > 0 ? `${trashTotals.count} · ${formatBytes(trashTotals.bytes)}` : '—'}
          </div>
        </div>
      </div>

      {statusMsg.text && (
        <div
          role={statusMsg.type === 'error' ? 'alert' : 'status'}
          style={{
            padding: '12px 16px',
            borderRadius: 12,
            fontSize: 13,
            fontWeight: 600,
            ...bannerStyle,
          }}
        >
          <div>{statusMsg.text} {movedBytes > 0 && <strong>{formatBytes(movedBytes)} moved.</strong>}</div>
          {failedDetails.length > 0 && (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontWeight: 500 }}>
              {failedDetails.map((f) => (
                <li key={f.path} style={{ overflowWrap: 'anywhere' }}>
                  <code>{f.path}</code>: {f.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {duplicateGroups.length === 0 ? (
        <section className="dl-card">
          <div className="dl-empty">
            {!jobId ? 'Complete a scan with duplicate hashing enabled.' : statusMsg.type === 'success'
              ? 'Cleanup complete. No duplicate groups remain.' : 'No duplicates found in this scan.'}
            <div><button className="dl-b2" onClick={() => onNavigate('scans')}>Start a scan</button></div>
          </div>
        </section>
      ) : (
        <section className="dl-card" style={{ padding: 0, overflow: 'hidden', gap: 0 }}>
          {duplicateGroups.map((g, gi) => {
            const picked = trashSelection[g.id] || [];
            return (
              <div
                key={g.id}
                style={{
                  borderTop: gi > 0 ? '1px solid var(--dl-border)' : 'none',
                  padding: '18px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span className="dl-ext">{g.ext}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--dl-text)' }}>{g.name}</div>
                    <div style={{ fontSize: 13, color: 'var(--dl-text-secondary)' }}>
                      {g.copies} identical copies · {formatBytes(g.sizeBytes)} each
                    </div>
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--focus)' }}>
                    {formatBytes(g.reclaimableBytes)}
                  </span>
                </div>

                <div style={{ paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {g.paths.map((p) => {
                    const isTrash = picked.includes(p);
                    const disableCheck = busy || (!isTrash && picked.length >= g.paths.length - 1);
                    return (
                      <label
                        key={p} className="dl-copy"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          padding: '8px 0',
                          borderBottom: '1px solid var(--dl-border)',
                          cursor: disableCheck ? 'not-allowed' : 'pointer',
                          opacity: busy ? 0.75 : 1,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isTrash}
                          disabled={disableCheck}
                          onChange={() => toggleTrashCopy(g.id, p)}
                          style={{ width: 18, height: 18, accentColor: '#F97316' }}
                        />
                        <span className="dl-path" title={p}>
                          <strong>{p.split(/[\\/]/).pop()}</strong>
                          <span>{p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1)}</span>
                        </span>
                        <span className={`dl-chip${isTrash ? ' neutral' : ''}`}>
                          {isTrash ? 'Trash' : disableCheck && !busy ? 'Protected' : 'Keep'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
