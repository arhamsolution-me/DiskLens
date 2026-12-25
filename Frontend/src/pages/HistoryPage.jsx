import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatBytes, formatCount, formatDate, formatDuration } from '../lib/diskStats';
import FolderTreeTable from '../components/FolderTreeTable';

export default function HistoryPage({ user, jobs, onNavigate, onCompareJob }) {
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [results, setResults] = useState([]);
  const [totalResults, setTotalResults] = useState(0);
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState('');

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

      <section className="dl-card" style={{ padding: 14 }}>
        {jobs.length === 0 ? (
          <div className="dl-empty">No scan history recorded for your account yet.</div>
        ) : (
          <div className="dl-tbw" style={{ border: 0 }}>
            <table className="dl-tb">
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
                  return (
                    <tr key={j.id}>
                      <td>{formatDate(j.created_at)}</td>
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
                        {(j.status === 'completed' || (j.status === 'cancelled' && Number(j.files_scanned) > 0)) && (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
                            <button
                              type="button"
                              aria-expanded={isSelected}
                              onClick={() => setSelectedJobId(isSelected ? null : j.id)}
                              style={{
                                background: 'none',
                                border: 0,
                                padding: 0,
                                color: isSelected ? 'var(--dl-text)' : 'var(--dl-chip-fg)',
                                fontWeight: 600,
                                fontSize: 13,
                              }}
                            >
                              {isSelected ? 'Hide folders' : 'View folders'}
                            </button>
                            {j.status === 'completed' && (
                              <button
                                type="button"
                                onClick={() => onCompareJob(j.id)}
                                style={{
                                  background: 'none',
                                  border: 0,
                                  padding: 0,
                                  color: 'var(--dl-chip-fg)',
                                  fontWeight: 600,
                                  fontSize: 13,
                                }}
                              >
                                Compare
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedJob && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Selected scan folder breakdown">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: 'var(--dl-text)' }}>
                Folder breakdown · {formatDate(selectedJob.created_at)}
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
