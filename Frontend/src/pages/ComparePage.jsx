import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { formatBytes, formatDateTime, getFileSize, getFolderName } from '../lib/diskStats';
import { ResetIcon } from '../components/Icons';

export default function ComparePage({
  completedJobs,
  compareA,
  compareB,
  onChangeCompareA,
  onChangeCompareB,
}) {
  const [compareFilter, setCompareFilter] = useState('all');
  const [compareDataA, setCompareDataA] = useState(null);
  const [compareDataB, setCompareDataB] = useState(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareErr, setCompareErr] = useState('');

  useEffect(() => {
    if (!compareA || !compareB) return;
    let cancelled = false;
    setCompareLoading(true);
    setCompareErr('');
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
  }, [compareA, compareB]);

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
          <p>Inspect folder-level growth and freed space between two real snapshots.</p>
        </div>
      </header>

      {completedJobs.length < 2 ? (
        <section className="dl-card">
          <div className="dl-empty">
            You need at least 2 completed scans to compare disk usage changes. Currently completed: {completedJobs.length}.
          </div>
        </section>
      ) : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 }}>
              <label className="dl-fld">
                <span>Baseline (Earlier)</span>
                <select className="dl-select" value={compareA} onChange={(e) => onChangeCompareA(e.target.value)}>
                  <option value="" disabled>— Select scan —</option>
                  {completedJobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {formatDateTime(j.created_at)} · {j.target_path || j.scan_mode}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                className="dl-b2"
                style={{ minHeight: 46, padding: '0 14px' }}
                title="Swap scans"
                onClick={() => {
                  const tmp = compareA;
                  onChangeCompareA(compareB);
                  onChangeCompareB(tmp);
                }}
              >
                ⇄
              </button>

              <label className="dl-fld">
                <span>Target (Later)</span>
                <select className="dl-select" value={compareB} onChange={(e) => onChangeCompareB(e.target.value)}>
                  <option value="" disabled>— Select scan —</option>
                  {completedJobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {formatDateTime(j.created_at)} · {j.target_path || j.scan_mode}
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
                  onChangeCompareA('');
                  onChangeCompareB('');
                }}
              >
                <ResetIcon size={16} />
              </button>
            </div>

            <div className="dl-seg" role="radiogroup" aria-label="Diff filter">
              {[
                ['all', 'All'],
                ['up', 'Grew (+)'],
                ['dn', 'Shrank (−)'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`dl-seg-btn${compareFilter === val ? ' active' : ''}`}
                  onClick={() => setCompareFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {compareErr && (
            <div role="alert" style={{ color: '#DC2626', fontSize: 13, fontWeight: 600 }}>
              {compareErr}
            </div>
          )}

          <section className="dl-card" style={{ padding: 0, overflow: 'hidden', gap: 0 }}>
            {!compareA || !compareB ? (
              <div className="dl-empty" style={{ border: 0 }}>
                Select two scans above to compare their disk usage.
              </div>
            ) : compareLoading ? (
              <div className="dl-empty" style={{ border: 0 }}>Loading snapshot comparison...</div>
            ) : compareRows.length === 0 ? (
              <div className="dl-empty" style={{ border: 0 }}>No folders match this filter.</div>
            ) : (
              <div className="dl-tbw" style={{ border: 0, borderRadius: 0 }}>
                <table className="dl-tb">
                  <thead>
                    <tr>
                      <th scope="col">Folder</th>
                      <th scope="col" className="r">Earlier</th>
                      <th scope="col" className="r">Later</th>
                      <th scope="col" className="r">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareRows.map((r) => (
                      <tr key={r.folder}>
                        <td>{r.folder}</td>
                        <td className="r">{formatBytes(r.a)}</td>
                        <td className="r">{formatBytes(r.b)}</td>
                        <td className="r">
                          <span className={`dl-chip${r.diff === 0 ? ' neutral' : ''}`}>
                            {r.diff > 0 ? '+' : r.diff < 0 ? '−' : ''}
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
