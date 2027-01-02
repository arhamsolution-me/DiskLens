import { Dialog } from '../components/Feedback';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/api';
import { formatBytes, formatCount, formatDateTime, formatDuration } from '../lib/diskStats';
import FolderTreeTable from '../components/FolderTreeTable';

export default function HistoryPage({ jobs, onNavigate, onCompareJob, onRefresh }) {
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [results, setResults] = useState([]);
  const [totalResults, setTotalResults] = useState(0);
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState('');
  const [menu, setMenu] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const trigger = useRef(null);
  const detail = useRef(null);
  const menuRef = useRef(null);
  const [deletingJobId, setDeletingJobId] = useState(null);
  const [deleteErr, setDeleteErr] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [confirmBulk, setConfirmBulk] = useState(false);

  const deletableJobs = jobs.filter((j) => j.status !== 'running');
  const allSelected = deletableJobs.length > 0 && deletableJobs.every((j) => selectedIds.includes(j.id));

  function toggleSelectJob(jobId) {
    setSelectedIds((prev) =>
      prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId],
    );
  }

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(deletableJobs.map((j) => j.id));
    }
  }

  async function handleBulkDelete() {
    if (deletingJobId || selectedIds.length === 0) return;
    setConfirmBulk(false);
    setDeletingJobId('bulk');
    setDeleteErr('');
    try {
      for (const jobId of selectedIds) {
        await api.deleteJob(jobId);
        api.invalidateJobResultsCache(jobId);
        setSelectedIds((prev) => prev.filter((id) => id !== jobId));
        if (selectedJobId === jobId) setSelectedJobId(null);
      }
    } catch (err) {
      setDeleteErr(err.message || 'Failed to delete selected scans');
    } finally {
      try {
        if (onRefresh) await onRefresh();
      } finally {
        setDeletingJobId(null);
      }
    }
  }

  useEffect(() => {
    if (!selectedJobId) return;
    detail.current?.focus();
    let cancelled = false;
    setLoadingResults(true);
    setResultsError('');
    api
      .getAllJobResults(selectedJobId)
      .then((data) => {
        if (cancelled) return;
        setResults(Array.isArray(data?.results) ? data.results : []);
        setTotalResults(Number(data?.total ?? data?.results?.length ?? 0) || 0);
      })
      .catch((err) => {
        if (cancelled) return;
        setResults([]);
        setTotalResults(0);
        setResultsError(err.message || 'Could not load folder breakdown.');
      })
      .finally(() => {
        if (!cancelled) setLoadingResults(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedJobId]);

  useEffect(() => {
    if (!menu) return;
    const items = [...menuRef.current.querySelectorAll('[role=menuitem]')];
    items[0]?.focus();
    const close = (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const i = items.indexOf(document.activeElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
        return;
      }
      if (e.key === 'Tab') {
        setMenu(null);
        trigger.current?.focus();
        return;
      }
      if (e.key === 'Escape') {
        trigger.current?.focus();
        setMenu(null);
        return;
      }
      if (e.type === 'mousedown' && !trigger.current?.contains(e.target) && menuRef.current && !menuRef.current.contains(e.target)) {
        setMenu(null);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menu]);

  async function handleDeleteJob(jobId) {
    setMenu(null);
    if (deletingJobId) return;
    setConfirmId(null);
    setDeletingJobId(jobId);
    setDeleteErr('');
    try {
      await api.deleteJob(jobId);
      api.invalidateJobResultsCache(jobId);
      setSelectedIds((prev) => prev.filter((id) => id !== jobId));
      if (selectedJobId === jobId) setSelectedJobId(null);
      if (onRefresh) await onRefresh();
    } catch (err) {
      setDeleteErr(err.message || 'Failed to delete scan');
    } finally {
      setDeletingJobId(null);
    }
  }

  const MENU_WIDTH = 170;

  function openMenuFor(e, jobId) {
    const rect = e.currentTarget.getBoundingClientRect();
    trigger.current = e.currentTarget;
    const { right, bottom, top: topPos } = rect;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // right-align the menu under the ⋮ button, clamped to the viewport
    const left = Math.min(Math.max(right - MENU_WIDTH, 8), vw - MENU_WIDTH - 8);
    const enoughBelow = vh - bottom > 160;
    const top = enoughBelow ? bottom + 4 : Math.max(topPos - 160, 8);
    setMenu({ jobId, x: left, y: top });
  }

  const selectedJob = selectedJobId ? jobs.find((j) => j.id === selectedJobId) || null : null;

  return (
    <>
      {confirmId && <Dialog title="Delete scan record?" action="Delete scan" danger
        close={() => { setConfirmId(null); trigger.current?.focus(); }} confirm={() => handleDeleteJob(confirmId)}>
        <p>{formatDateTime(jobs.find(job => job.id === confirmId)?.created_at)}</p>
        <p>This permanently removes the scan and its results from history. Files on your computer stay unchanged.</p>
      </Dialog>}
      {confirmBulk && <Dialog title={`Delete ${selectedIds.length} scan record(s)?`} action="Delete selected" danger
        close={() => setConfirmBulk(false)} confirm={handleBulkDelete}>
        <p>This permanently removes the selected scan records and their results from history. Duplicate files already moved to Trash are not restored.</p>
      </Dialog>}
      <header className="dl-ph">
        <div>
          <h1>Scan history</h1>
          <p>Review past scans, explore folders or compare results.</p>
        </div>
        <div className="dl-acts">
          {selectedIds.length > 0 && (
            <button
              type="button"
              className="dl-b2"
              disabled={Boolean(deletingJobId)}
              style={{ color: 'var(--danger, #DC2626)', borderColor: 'var(--danger, #DC2626)' }}
              onClick={() => setConfirmBulk(true)}
            >
              {deletingJobId === 'bulk' ? 'Deleting…' : `Delete selected (${selectedIds.length})`}
            </button>
          )}
          <button type="button" className="dl-b1" onClick={() => onNavigate('scans')}>
            Start new scan
          </button>
        </div>
      </header>

      {deleteErr && (
        <div role="alert" style={{ fontSize: 13, fontWeight: 600, color: 'var(--danger)', marginBottom: 10 }}>
          {deleteErr}
        </div>
      )}
      {deletingJobId && (
        <p role="status" className="dl-card-sub" style={{ marginBottom: 12 }}>
          Deleting scan history and file metadata. Large scans may take a few minutes.
        </p>
      )}

      <section className="dl-card" style={{ padding: 14 }}>
        {jobs.length === 0 ? (
          <div className="dl-empty">No scan history recorded for your account yet.</div>
        ) : (
          <div className="dl-tbw" style={{ border: 0 }}>
            <table className="dl-tb dl-history">
              <thead>
                <tr>
                  <th scope="col" style={{ width: 38 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all deletable scans"
                      checked={allSelected}
                      disabled={deletableJobs.length === 0 || Boolean(deletingJobId)}
                      onChange={toggleSelectAll}
                      style={{ width: 16, height: 16, accentColor: '#F97316', cursor: 'pointer' }}
                    />
                  </th>
                  <th scope="col">Date</th>
                  <th scope="col">Folder</th>
                  <th scope="col">Mode</th>
                  <th scope="col" className="r">Size</th>
                  <th scope="col" className="r">Files</th>
                  <th scope="col" className="r">Duration</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="r">Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => {
                  const isDeleting = deletingJobId === j.id;
                  return (
                    <tr key={j.id} className={selectedJobId === j.id ? "dl-selected" : undefined}>
                      <td data-label="Select">
                        <input
                          type="checkbox"
                          aria-label={`Select scan ${formatDateTime(j.created_at)}`}
                          checked={selectedIds.includes(j.id)}
                          disabled={j.status === 'running' || Boolean(deletingJobId)}
                          onChange={() => toggleSelectJob(j.id)}
                          style={{ width: 16, height: 16, accentColor: '#F97316', cursor: j.status === 'running' ? 'not-allowed' : 'pointer' }}
                        />
                      </td>
                      <td data-label="Date">{formatDateTime(j.created_at)}</td>
                      <td data-label="Folder" style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13 }}>
                        {j.target_path || (j.scan_mode === 'full_scan' ? '/ (Entire system)' : 'User folders')}
                      </td>
                      <td data-label="Mode">{(j.scan_mode || 'Unknown').replaceAll('_', ' ')}</td>
                      <td data-label="Size" className="r">{formatBytes(j.bytes_scanned)}</td>
                      <td data-label="Files" className="r">{formatCount(j.files_scanned)}</td>
                      <td data-label="Duration" className="r">{formatDuration(j.started_at, j.completed_at)}</td>
                      <td data-label="Status">
                        <span className={`dl-chip${j.status === 'completed' ? '' : ' neutral'}`}>{j.status}</span>
                      </td>
                      <td data-label="Actions" className="r">
                        <button
                          type="button"
                          aria-label={`Actions for scan ${formatDateTime(j.created_at)}`}
                          aria-haspopup="menu"
                          aria-expanded={menu?.jobId === j.id}
                          disabled={isDeleting}
                          onClick={(e) => {
                            if (menu?.jobId === j.id) {
                              setMenu(null);
                              return;
                            }
                            openMenuFor(e, j.id);
                          }}
                          style={{
                            background: 'none',
                            border: 0,
                            padding: '0 4px',
                            cursor: 'pointer',
                            color: 'var(--dl-text-secondary)',
                            fontSize: 16,
                            lineHeight: 1,
                            opacity: isDeleting ? 0.5 : 1,
                          }}
                        >
                          {isDeleting ? '…' : '⋮'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {menu &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: menu.y,
              left: menu.x,
              zIndex: 1000,
              minWidth: 170,
              padding: 6,
              background: 'var(--dl-surface)',
              border: '1px solid var(--dl-border)',
              borderRadius: 10,
              boxShadow: '0 10px 30px rgba(0, 0, 0, 0.18)',
            }}
          >
            {(() => {
              const menuJob = jobs.find((j) => j.id === menu.jobId);
              const canView =
                menuJob &&
                (menuJob.status === 'completed' ||
                  (menuJob.status === 'cancelled' && Number(menuJob.files_scanned) > 0));
              const isSelected = selectedJobId === menu.jobId;
              const menuItemBase = {
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                padding: '9px 10px',
                border: 0,
                borderRadius: 7,
                background: 'none',
                fontWeight: 600,
                fontSize: 13,
                textAlign: 'left',
                cursor: 'pointer',
              };
              return (
                <>
                  {canView && (
                    <button
                      type="button"
                      role="menuitem"
                      style={{ ...menuItemBase, color: 'var(--dl-text)' }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(15, 23, 42, 0.06)'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = 'none'; }}
                      onClick={() => {
                        setSelectedJobId(isSelected ? null : menu.jobId);
                        setMenu(null);
                      }}
                    >
                      {isSelected ? 'Hide folders' : 'View folders'}
                    </button>
                  )}
                  {menuJob?.status === 'completed' && (
                    <button
                      type="button"
                      role="menuitem"
                      style={{ ...menuItemBase, color: 'var(--dl-text)' }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(15, 23, 42, 0.06)'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = 'none'; }}
                      onClick={() => {
                        onCompareJob(menu.jobId);
                        setMenu(null);
                      }}
                    >
                      Compare
                    </button>
                  )}
                  <div style={{ height: 1, margin: '5px 4px', background: 'var(--dl-border)' }} />
                  <button
                    type="button"
                    role="menuitem"
                    style={{ ...menuItemBase, color: 'var(--danger)' }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.08)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = 'none'; }}
                    onClick={() => { setConfirmId(menu.jobId); setMenu(null); }}
                  >
                    Delete scan
                  </button>
                </>
              );
            })()}
          </div>,
          document.body,
        )}

      {selectedJob && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Selected scan folder breakdown" ref={detail} tabIndex={-1}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: 'var(--dl-text)' }}>
                Folder breakdown · {formatDateTime(selectedJob.created_at)}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => { setSelectedJobId(null); trigger.current?.focus(); }}
              style={{
                background: 'none',
                border: 0,
                padding: 0,
                color: 'var(--dl-text-secondary)',
                fontWeight: 600,
                fontSize: 13,
              }}
            >
              Close
            </button>
          </div>
          <FolderTreeTable
            job={selectedJob}
            results={results}
            totalResults={totalResults}
            loading={loadingResults}
            error={resultsError}
          />
        </section>
      )}
    </>
  );
}
