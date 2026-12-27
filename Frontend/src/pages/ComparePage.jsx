import { Skeleton, Notice } from '../components/Feedback';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { formatBytes, formatDateTime, getFileSize, getFolderName } from '../lib/diskStats';
import { ResetIcon } from '../components/Icons';

export default function ComparePage({
  completedJobs, onNavigate,
  compareA,
  compareB,
  onChangeCompareA,
  onChangeCompareB,
}) {
  const [attempt, setAttempt] = useState(0);
  const [compareFilter, setCompareFilter] = useState('all');
  const [compareDataA, setCompareDataA] = useState(null);
  const [compareDataB, setCompareDataB] = useState(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareErr, setCompareErr] = useState('');

  useEffect(() => {
    setCompareErr('');
    if (!compareA || !compareB || compareA === compareB) return;
    let cancelled = false;
    setCompareLoading(true);
    Promise.all([
      api.getAllJobResults(compareA),
      api.getAllJobResults(compareB),
    ])
      .then(([a, b]) => {
        if (cancelled) return;
        setCompareDataA(a);
        setCompareDataB(b);
      })
      .catch((err) => {
        if (cancelled) return;
        setCompareErr(err.message || 'Failed to load comparison data');
      })
      .finally(() => {
        if (!cancelled) setCompareLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [compareA, compareB, attempt]);

  const compareRows = useMemo(() => {
    if (!compareDataA?.results || !compareDataB?.results) return [];
    const mapA = new Map();
    const mapB = new Map();
    for (const f of compareDataA.results) {
      const k = getFolderName(f.path);
      mapA.set(k, (mapA.get(k) || 0) + getFileSize(f));
    }
    for (const f of compareDataB.results) {
      const k = getFolderName(f.path);
      mapB.set(k, (mapB.get(k) || 0) + getFileSize(f));
    }
    const keys = Array.from(new Set([...mapA.keys(), ...mapB.keys()]));
    return keys
      .map((folder) => {
        const a = mapA.get(folder) || 0;
        const b = mapB.get(folder) || 0;
        return { folder, a, b, diff: b - a };
      })
      .filter((r) => {
        if (compareFilter === 'up') return r.diff > 0;
        if (compareFilter === 'dn') return r.diff < 0;
        return true;
      })
      .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
  }, [compareDataA, compareDataB, compareFilter]);

  return (
    <>
      <header className="dl-ph">
        <div>
          <h1>Compare scans</h1>
          <p>Compare folder sizes. Change is the target size minus the baseline.</p>
        </div>
      </header>

      {completedJobs.length < 2 ? (
        <section className="dl-card">
          <div className="dl-empty">
            You need at least 2 completed scans to compare disk usage changes. Completed so far: {completedJobs.length}.
          </div>
          <button className="dl-b1" onClick={() => onNavigate('scans')}>Start a scan</button>
        </section>
      ) : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 }}>
            <div className="dl-compare-controls">
              <label className="dl-fld">
                <span>Baseline</span>
                <select className="dl-select" value={compareA} onChange={(e) => onChangeCompareA(e.target.value)}>
                  <option value="" disabled>— Select scan —</option>
                  {completedJobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {formatBytes(j.bytes_scanned)} · {formatDateTime(j.created_at)} · {j.target_path || j.scan_mode}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                className="dl-b2"
                style={{ minHeight: 46, padding: '0 14px' }}
                aria-label="Swap scans" title="Swap scans" disabled={!compareA || !compareB}
                onClick={() => {
                  const tmp = compareA;
                  onChangeCompareA(compareB);
                  onChangeCompareB(tmp);
                }}
              >
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 6h15l-4-4M18 14H3l4 4" />
                </svg>
              </button>

              <label className="dl-fld">
                <span>Target</span>
                <select className="dl-select" value={compareB} onChange={(e) => onChangeCompareB(e.target.value)}>
                  <option value="" disabled>— Select scan —</option>
                  {completedJobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {formatBytes(j.bytes_scanned)} · {formatDateTime(j.created_at)} · {j.target_path || j.scan_mode}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                className="dl-b2"
                aria-label="Reset comparison"
                style={{ minHeight: 46, padding: '0 14px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderColor: 'transparent' }}
                title="Reset comparison"
                disabled={!compareA && !compareB}
                onClick={() => {
                  setCompareFilter('all');
                  onChangeCompareA('');
                  onChangeCompareB('');
                }}
              >
                <ResetIcon size={16} /> Reset
              </button>
            </div>

            <div className="dl-seg" role="group" aria-label="Diff filter">
              {[
                ['all', 'All'],
                ['up', 'Grew (+)'],
                ['dn', 'Shrank (−)'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`dl-seg-btn${compareFilter === val ? ' active' : ''}`}
                  aria-pressed={compareFilter === val} onClick={() => setCompareFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <section className="dl-card" style={{ padding: 0, overflow: 'hidden', gap: 0 }}>
            {!compareA || !compareB ? (
              <div className="dl-empty" style={{ border: 0 }}>
                Select two scans above to compare their disk usage.
              </div>
            ) : compareA === compareB ? (
              <div className="dl-empty">Choose two different scans.</div>
            ) : compareErr ? (
              <Notice retry={() => setAttempt(n => n + 1)}>{compareErr}</Notice>
            ) : compareLoading ? (
              <Skeleton label="Comparing scans" />
            ) : compareRows.length === 0 ? (
              <div className="dl-empty" style={{ border: 0 }}>No folders match this filter.</div>
            ) : (
              <div className="dl-tbw" style={{ border: 0, borderRadius: 0 }}>
                <table className="dl-tb dl-compare">
                  <thead>
                    <tr>
                      <th scope="col">Folder</th>
                      <th scope="col" className="r">Baseline</th>
                      <th scope="col" className="r">Target</th>
                      <th scope="col" className="r">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareRows.map((r) => (
                      <tr key={r.folder}>
                        <td data-label="Folder">{r.folder}</td>
                        <td data-label="Baseline" className="r">{formatBytes(r.a)}</td>
                        <td data-label="Target" className="r">{formatBytes(r.b)}</td>
                        <td data-label="Change" className="r">
                          <span className={`dl-chip${r.diff === 0 ? ' neutral' : ''}`}>
                            {r.diff > 0 ? 'Grew +' : r.diff < 0 ? 'Shrank −' : 'Unchanged · '}
                            {formatBytes(Math.abs(r.diff))}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
