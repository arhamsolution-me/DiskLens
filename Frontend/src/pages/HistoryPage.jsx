import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/api';
import { formatBytes, formatCount, formatDateTime, formatDuration } from '../lib/diskStats';
import FolderTreeTable from '../components/FolderTreeTable';

export default function HistoryPage({ user, jobs, onNavigate, onCompareJob, onRefresh }) {
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [results, setResults] = useState([]);
  const [totalResults, setTotalResults] = useState(0);
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState('');
  const [menu, setMenu] = useState(null);
  const [deletingJobId, setDeletingJobId] = useState(null);
  const [deleteErr, setDeleteErr] = useState('');

  useEffect(() => {
    if (!selectedJobId) return;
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
    const close = (e) => {
      if (e.key === 'Escape' || e.type === 'mousedown') setMenu(null);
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
    const ok = window.confirm(
      'Delete this scan and all of its results? This cannot be undone.',
    );
    if (!ok) return;
    setDeletingJobId(jobId);
    setDeleteErr('');
    try {
      await api.deleteJob(jobId);
      api.invalidateJobResultsCache(jobId);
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
    // right-align the menu under the ⋮ button, clamped to the viewport
    const left = Math.min(Math.max(rect.right - MENU_WIDTH, 8), window.innerWidth - MENU_WIDTH - 8);
    const enoughBelow = window.innerHeight - rect.bottom > 160;
    const top = enoughBelow ? rect.bottom + 4 : Math.max(rect.top - 160, 8);
    setMenu({ jobId, x: left, y: top });
  }

  const selectedJob = selectedJobId ? jobs.find((j) => j.id === selectedJobId) || null : null;

  return (
    <>
      <header className="dl-ph">
        <div>
          <h1>Scan history</h1>
          <p>Every scan DiskLens has run for {user?.email}.</p>
        </div>
        <div className="dl-acts">
          <button type="button" className="dl-b1" onClick={() => onNavigate('scans')}>
            Start new scan
          </button>
        </div>
      </header>

      {deleteErr && (
        <div role="alert" style={{ fontSize: 13, fontWeight: 600, color: '#DC2626', marginBottom: 10 }}>
          {deleteErr}
        </div>
      )}

      <section className="dl-card" style={{ padding: 14 }}>
        {jobs.length === 0 ? (
          <div className="dl-empty">No scan history recorded for your account yet.</div>
        ) : (
          <div className="dl-tbw" style={{ border: 0 }}>
            <table className="dl-tb dl-tb-center">
              <thead>
                <tr>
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
                  const isSelected = selectedJobId === j.id;
                  const isDeleting = deletingJobId === j.id;
                  return (
                    <tr key={j.id}>
                      <td>{formatDateTime(j.created_at)}</td>
                      <td style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13 }}>
                        {j.target_path || (j.scan_mode === 'full_scan' ? '/ (Entire system)' : 'User folders')}
                      </td>
                      <td>{j.scan_mode}</td>
                      <td className="r">{formatBytes(j.bytes_scanned)}</td>
                      <td className="r">{formatCount(j.files_scanned)}</td>
                      <td className="r">{formatDuration(j.started_at, j.completed_at)}</td>
                      <td>
                        <span className={`dl-chip${j.status === 'completed' ? '' : ' neutral'}`}>{j.status}</span>
                      </td>
                      <td className="r">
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
                    style={{ ...menuItemBase, color: '#DC2626' }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.08)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = 'none'; }}
                    onClick={() => handleDeleteJob(menu.jobId)}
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
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Selected scan folder breakdown">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: 'var(--dl-text)' }}>
                Folder breakdown · {formatDateTime(selectedJob.created_at)}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setSelectedJobId(null)}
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
