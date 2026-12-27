import { SearchIcon } from '../components/Icons';
import { useEffect, useMemo, useState, useDeferredValue } from 'react';
import {
  computeFileTypeBreakdown,
  computeFolderBreakdown,
  formatBytes,
  formatCount,
  formatDate,
  formatDuration,
  formatEpochDate,
  formatRelativeTime,
  getExtension,
  getFileSize,
  getFolderName,
} from '../lib/diskStats';
import { DuplicatesIcon } from '../components/Icons';

export default function OverviewPage({
  jobs,
  results,
  duplicateGroups,
  reclaimableBytes: liveBytes,
  preview, pending, detailError, owner,
  selectedJobId,
  onSelectJob,
  loadingData,
  hasAgent, error,
  onNavigate,
  onStartCustomScan,
}) {
  const [searchQuery, onSearch] = useState('');
  const query = useDeferredValue(searchQuery);
  const completedJobs = useMemo(() => jobs.filter((j) => j.status === 'completed'), [jobs]);
  const latestJob =
    (selectedJobId && completedJobs.find((j) => j.id === selectedJobId)) ||
    completedJobs[0] ||
    jobs[0] ||
    null;

  const totalBytesFromFiles = useMemo(() => results.reduce((s, f) => s + getFileSize(f), 0), [results]);
  const totalBytes = Math.max(
    totalBytesFromFiles,
    Number(latestJob?.bytes_scanned ?? latestJob?.bytesScanned ?? 0) || 0,
  );
  const totalFiles = Math.max(
    results.length,
    Number(latestJob?.files_scanned ?? latestJob?.filesScanned ?? 0) || 0,
  );

  const folders = useMemo(() => computeFolderBreakdown(results), [results]);
  const types = useMemo(() => computeFileTypeBreakdown(results), [results]);

  const cached = (pending || detailError) && preview?.job.id === latestJob?.id ? preview : null;
  const waiting = (pending || detailError) && !cached;
  const folderBreakdown = cached?.folders ?? folders;
  const fileTypeBreakdown = cached?.types ?? types;
  const reclaimableBytes = cached?.bytes ?? liveBytes;
  const groupCount = cached?.count ?? duplicateGroups.length;
  const message = detailError ? 'Details unavailable' : 'Loading details…';

  useEffect(() => {
    if (!owner || pending || detailError || error || latestJob !== completedJobs[0] || !latestJob) return;
    const { id, status, created_at, completed_at } = latestJob;
    const job = { id, status, created_at, completed_at, bytes_scanned: totalBytes, files_scanned: totalFiles };
    try {
      sessionStorage.setItem('dl:overview', JSON.stringify({
        owner, job, folders, types, bytes: liveBytes, count: duplicateGroups.length,
      }));
    } catch { /* Keep working when browser storage is unavailable. */ }
  }, [owner, pending, detailError, error, latestJob, completedJobs, totalBytes, totalFiles, folders, types, liveBytes, duplicateGroups]);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q
      ? results.filter((f) => `${f.name || ''} ${f.path || ''}`.toLowerCase().includes(q))
      : results;
    return [...base].sort((a, b) => getFileSize(b) - getFileSize(a)).slice(0, 5);
  }, [results, query]);

  const largestFileSize = filteredFiles.length > 0 ? Math.max(1, getFileSize(filteredFiles[0])) : 1;

  const ringCircumference = 2 * Math.PI * 78;
  const ringPct = totalBytes > 0 ? Math.min(100, 100 * reclaimableBytes / totalBytes) : 0;
  const ringDash = `${((ringPct / 100) * ringCircumference).toFixed(1)} ${ringCircumference.toFixed(1)}`;

  if (!latestJob || error) return (
    <section className="dl-card dl-welcome">
      <div className="dl-ph"><h1>Disk overview</h1></div>
      {error ? <p>Some scan data is unavailable. Retry above to refresh your overview.</p> : <>
        <h2>{hasAgent ? 'Choose a folder to scan' : 'Connect your first computer'}</h2>
        <p>Scan a folder locally to see which files take up space and review duplicates before moving anything to Trash.</p>
        <button className="dl-b1" onClick={hasAgent ? onStartCustomScan : () => onNavigate('agent')}>
          {hasAgent ? 'Choose folders' : 'Pair Local Agent'}
        </button>
      </>}
    </section>
  );

  return (
    <>
      <header className="dl-ph">
        <div>
          <h1>Disk overview</h1>
          <p>
            {loadingData
              ? 'Loading real scan data from your account...'
              : latestJob
                ? `Last scan of ${latestJob.target_path || latestJob.targetPath || 'your folders'} · ${formatRelativeTime(latestJob.completed_at || latestJob.created_at)}`
                : 'No scans run yet for this account'}
          </p>
        </div>
        <div className="dl-acts">
          {completedJobs.length > 1 && onSelectJob && (
            <select
              className="dl-select"
              aria-label="Select scan to view on dashboard"
              value={latestJob?.id || ''}
              onChange={(e) => onSelectJob(e.target.value)}
              style={{ maxWidth: 260 }}
            >
              {completedJobs.map((j, idx) => (
                <option key={j.id} value={j.id}>
                  {idx === 0 ? 'Latest · ' : ''}
                  {formatDate(j.completed_at || j.created_at)} · {j.target_path || j.targetPath || j.scan_mode}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="dl-b2" onClick={onStartCustomScan}>
            Choose folders
          </button>
          <button type="button" className="dl-b1" onClick={() => onNavigate('scans')}>
            Start new scan
          </button>
        </div>
      </header>

      {pending && <p className="dl-card-sub" role="status">
        {cached ? 'Showing saved overview. Refreshing files in the background…' : 'Loading file details in the background…'}
      </p>}
      {/* Row 1: Disk usage + You can free up */}
      <div className="dl-row-flex">
        <section className="dl-card dl-du-card" aria-labelledby="dl-du-h">
          <div className="dl-donut-wrap">
            <svg width="190" height="190" viewBox="0 0 190 190" aria-hidden="true">
              <circle cx="95" cy="95" r="78" fill="none" stroke="var(--dl-ring-track)" strokeWidth="16" />
              {ringPct > 0 && (
                <circle
                  cx="95"
                  cy="95"
                  r="78"
                  fill="none"
                  stroke="#F97316"
                  strokeWidth="16"
                  strokeLinecap="round"
                  strokeDasharray={ringDash}
                  transform="rotate(-90 95 95)"
                />
              )}
            </svg>
            <div className="dl-donut-center">
              <span className="dl-donut-pct">{waiting ? '—' : totalBytes > 0 ? ringPct > 0 && ringPct < 1 ? '<1%' : `${Math.round(ringPct)}%` : '0%'}</span>
              <span className="dl-donut-sub">reclaimable</span>
            </div>
          </div>

          <div style={{ flex: '1 1 260px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <h2 id="dl-du-h">Scanned storage</h2>
              <p className="dl-card-sub" style={{ fontSize: 14 }}>
                {loadingData
                  ? 'Loading...'
                  : `${formatBytes(totalBytes)} scanned across ${formatCount(totalFiles)} files`}
              </p>
            </div>

            <div className="dl-stacked-bar" role="img" aria-label="Disk usage breakdown by folder">
              {totalBytes > 0 &&
                folderBreakdown.map((seg) => (
                  <span
                    key={seg.name}
                    title={`${seg.name}: ${formatBytes(seg.bytes)}`}
                    style={{
                      flex: `${Math.max(seg.pct, 1)} 1 0`,
                      background: seg.color,
                      borderRadius: 99,
                    }}
                  />
                ))}
            </div>

            {folderBreakdown.length > 0 ? (
              <div className="dl-legend">
                {folderBreakdown.map((seg) => (
                  <span key={seg.name} className="dl-legend-item">
                    <span className="dl-swatch" style={{ background: seg.color }} />
                    <span title={seg.name}>{seg.name}</span>
                    <strong style={{ fontWeight: 600, color: 'var(--dl-text)' }}>
                      {formatBytes(seg.bytes)}
                    </strong>
                  </span>
                ))}
              </div>
            ) : (
              <p className="dl-card-sub" style={{ fontSize: 13 }}>
                {waiting ? message : 'Folder breakdown will appear after your first completed scan.'}
              </p>
            )}
          </div>
        </section>

        <section className="dl-promo-card" aria-labelledby="dl-rc-h">
          <svg
            width="220"
            height="220"
            viewBox="0 0 220 220"
            fill="none"
            stroke="#0F172A"
            strokeWidth="2.2"
            aria-hidden="true"
            style={{ position: 'absolute', right: -60, top: -60, opacity: 0.25, pointerEvents: 'none' }}
          >
            <circle cx="110" cy="110" r="50" />
            <circle cx="110" cy="110" r="80" />
            <circle cx="110" cy="110" r="108" />
          </svg>
          <h2 id="dl-rc-h">You can free up</h2>
          <span className="dl-promo-big">{waiting ? '—' : formatBytes(reclaimableBytes)}</span>
          <p>
            {waiting ? message : groupCount === 0
              ? 'No duplicates found in this scan.'
              : `${groupCount} group${groupCount === 1 ? '' : 's'} of identical files. Keep one copy of each and move the rest to Trash.`}
          </p>
          <button type="button" className="dl-promo-btn" onClick={() => onNavigate('duplicates')}>
            Review duplicates
          </button>
        </section>
      </div>

      {/* Row 2: Space by file type + Top duplicate groups */}
      <div className="dl-row-flex">
        <section className="dl-card" style={{ flex: '3 1 540px' }} aria-labelledby="dl-ft-h">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
            <h2 id="dl-ft-h">Space by file type</h2>
            <span className="dl-card-sub">Shows what kind of files fill your disk</span>
          </div>
          {waiting ? <div className="dl-empty">{message}</div> : totalFiles === 0 ? (
            <div className="dl-empty">
              File type breakdown will appear after your first completed scan.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {fileTypeBreakdown.filter(item => item.bytes > 0).map((item) => (
                <div key={item.name} className="dl-ft-row">
                  <span className="dl-ft-name">{item.name}</span>
                  <div className="dl-bar">
                    <div className="dl-bar-fill" style={{ width: `${item.pct}%` }} />
                  </div>
                  <span className="dl-ft-val">
                    <strong>{formatBytes(item.bytes)}</strong> · {item.pct.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="dl-card" style={{ flex: '2 1 340px' }} aria-labelledby="dl-dg-h">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h2 id="dl-dg-h">Top duplicate groups</h2>
            <span className="dl-card-sub">Files go to Trash, never deleted for good.</span>
          </div>

          {pending || detailError ? <div className="dl-empty">{message}</div> : duplicateGroups.length === 0 ? (
            <div className="dl-empty">
              No duplicate groups found in this scan.
            </div>
          ) : (
            <>
              {duplicateGroups.slice(0, 2).map((g) => (
                <div key={g.id} className="dl-dup-box">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="dl-dup-icon">
                      <DuplicatesIcon />
                    </span>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ fontWeight: 600, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {g.name}
                      </span>
                      <span style={{ fontSize: 13, color: 'var(--dl-text-secondary)' }}>
                        {g.copies} copies · {formatBytes(g.sizeBytes)} each
                      </span>
                    </div>
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--focus)', whiteSpace: 'nowrap' }}>
                      {formatBytes(g.reclaimableBytes)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="dl-b2"
                    style={{ width: '100%', minHeight: 44, fontSize: 14 }}
                    onClick={() => onNavigate('duplicates')}
                  >
                    Review and move to Trash
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => onNavigate('duplicates')}
                style={{ background: 'none', border: 0, padding: '4px 0', color: 'var(--focus)', fontSize: 14, fontWeight: 600, alignSelf: 'flex-start' }}
              >
                See all {duplicateGroups.length} group{duplicateGroups.length === 1 ? '' : 's'}
              </button>
            </>
          )}
        </section>
      </div>

      {/* Row 3: Largest files + Recent scans */}
      <div className="dl-row-flex">
        <section className="dl-card" style={{ flex: '3 1 540px' }} aria-labelledby="dl-lf-h">
          <h2 id="dl-lf-h">Largest files</h2>
          <label className="dl-srch">
            <SearchIcon size={18} stroke="currentColor" />
            <input disabled={pending || Boolean(detailError)} type="search" aria-label="Search scanned files and folders" placeholder="Search scanned files and folders"
              value={searchQuery} onChange={e => onSearch(e.target.value)} />
          </label>
          {pending || detailError ? <div className="dl-empty">{message}</div> : filteredFiles.length === 0 ? (
            <div className="dl-empty">
              {searchQuery
                ? `No files match "${searchQuery}".`
                : 'No file metadata yet. Run a scan to see your largest files.'}
            </div>
          ) : (
            <div className="dl-tbw">
              <table className="dl-tb dl-files">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Folder</th>
                    <th scope="col">Modified</th>
                    <th scope="col" className="r">Size</th>
                    <th scope="col" style={{ width: '18%' }}>Relative size</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFiles.map((f, idx) => {
                    const size = getFileSize(f);
                    const share = Math.round((size / largestFileSize) * 100);
                    return (
                      <tr key={f.id || f.path || idx}>
                        <td data-label="Name">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <span className="dl-ext">{getExtension(f)}</span>
                            <span title={f.path}>{f.name || f.path}</span>
                          </div>
                        </td>
                        <td data-label="Folder">{getFolderName(f.path)}</td>
                        <td data-label="Modified">{formatEpochDate(f.lastModifiedEpoch ?? f.lastModified)}</td>
                        <td data-label="Size" className="r" style={{ color: 'var(--dl-text)', fontWeight: 600 }}>
                          {formatBytes(size)}
                        </td>
                        <td data-label="Relative size">
                          <div className="dl-bar" style={{ height: 8 }}>
                            <div className="dl-bar-fill" style={{ width: `${share}%` }} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="dl-card" style={{ flex: '2 1 340px' }} aria-labelledby="dl-rs-h">
          <h2 id="dl-rs-h">Recent scans</h2>
          {jobs.length === 0 ? (
            <div className="dl-empty">No scans recorded yet.</div>
          ) : (
            <div>
              {jobs.slice(0, 4).map((j, idx) => (
                <div
                  key={j.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '14px 0',
                    borderBottom: idx < Math.min(jobs.length, 4) - 1 ? '1px solid var(--dl-border)' : 'none',
                  }}
                >
                  <span className="dl-dot" style={{ background: idx === 0 ? '#F97316' : '#EA580C' }} />
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--dl-text)' }}>
                      {formatDate(j.created_at)}
                    </span>
                    <span style={{ fontSize: 13, color: 'var(--dl-text-secondary)' }}>
                      {formatBytes(j.bytes_scanned)} · {formatDuration(j.started_at, j.completed_at)}
                    </span>
                  </div>
                  <span className={`dl-chip${j.status === 'completed' ? '' : ' neutral'}`}>
                    {j.status}
                  </span>
                </div>
              ))}
            </div>
          )}
          <button
            type="button"
            className="dl-b2"
            style={{ marginTop: 'auto', width: '100%' }}
            onClick={() => onNavigate('compare')}
          >
            Compare two scans
          </button>
        </section>
      </div>
    </>
  );
}
