import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { supabase } from '../lib/supabase';
import { formatRelativeTime } from '../lib/diskStats';
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  HistoryIcon,
  PackageIcon,
} from '../components/Icons';

const INSTALL_CMDS = {
  unix: 'cd agent && make && ./build/disklens-agent',
  win: 'Expand-Archive -LiteralPath .\\disklens-agent.zip -DestinationPath .\\DiskLensAgent; .\\DiskLensAgent\\disklens-agent.exe',
};

const PAIRING_STEPS = [
  'Download Agent',
  'Enter pairing code',
  'Check connection',
];

export default function LocalAgentPage({ onNavigate, agents, activeDevices, backendStatus, onRefresh }) {
  const [pairStep, setPairStep] = useState(1);
  const [installOs, setInstallOs] = useState('win');
  const [copiedCmd, setCopiedCmd] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [pairingCodeObj, setPairingCodeObj] = useState(null);
  const [deviceCountAtCode, setDeviceCountAtCode] = useState(null);
  const [pairingSecsLeft, setPairingSecsLeft] = useState(0);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [pairingErr, setPairingErr] = useState('');
  const [downloading, setDownloading] = useState(false);

  // Auto-poll backend while on Step 2; only advance when a NEW device is registered
  useEffect(() => {
    if (pairStep !== 2 || !pairingCodeObj) return;
    let busy = false;
    const poll = setInterval(async () => {
      if (busy || document.hidden || performance.now() >= pairingCodeObj.deadline) return;
      busy = true;
      try { await onRefresh(); }
      catch { setPairingErr('Could not check the agent. Retrying…'); }
      finally { busy = false; }
    }, 5000);
    return () => clearInterval(poll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairStep, pairingCodeObj]);

  useEffect(() => {
    if (
      pairStep === 2 &&
      pairingCodeObj?.code &&
      deviceCountAtCode !== null &&
      activeDevices.length > deviceCountAtCode
    ) {
      setPairingCodeObj(null);
      setPairStep(3);
    }
  }, [activeDevices.length, pairStep, pairingCodeObj, deviceCountAtCode]);

  const [checking, setChecking] = useState(false);
  async function refreshStatus() {
    if (checking) return;
    setChecking(true);
    setPairingErr('');
    try {
      await onRefresh();
      if (activeDevices.length > 0) {
        setPairStep(3);
      } else {
        setPairingErr('No agent connected yet. Enter the pairing code in the DiskLens Agent on your computer and try again.');
      }
    }
    catch { setPairingErr('Connection check failed. Retry shortly.'); }
    finally { setChecking(false); }
  }

  async function handleProtectedDownload() {
    setDownloading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) {
        setPairingErr('Sign in to download the agent.');
        return;
      }
      const res = await fetch('/api/agents/download', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'disklens-agent.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      // Automatically generate pairing code and move to Step 2
      await handleGeneratePairingCode();
    } catch (err) {
      setPairingErr(err.message || 'Download failed. Please retry.');
    } finally {
      setDownloading(false);
    }
  }

  useEffect(() => {
    if (!pairingCodeObj?.deadline) return;
    const tick = () => {
      const diff = Math.max(0, Math.ceil((pairingCodeObj.deadline - performance.now()) / 1000));
      setPairingSecsLeft(diff);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [pairingCodeObj]);

  async function handleGeneratePairingCode() {
    setPairingLoading(true);
    setPairingErr('');
    try {
      // Measure the five-minute lifetime locally to tolerate clock skew with Supabase.
      const deadline = performance.now() + 300_000;
      const res = await api.createPairingCode();
      setDeviceCountAtCode(activeDevices.length);
      setPairingCodeObj({ ...res, deadline });
      setPairStep(2);
    } catch (err) {
      setPairingErr(err.message || 'Failed to generate pairing code from backend.');
    } finally {
      setPairingLoading(false);
    }
  }

  async function handleCopyCmd(key) {
    try {
      await navigator.clipboard.writeText(INSTALL_CMDS[key]);
      setCopiedCmd(key);
      setTimeout(() => setCopiedCmd(''), 1500);
    } catch {
      setPairingErr('Clipboard unavailable. Select the command to copy it manually.');
    }
  }

  async function handleCopyPairingCode() {
    if (!pairingCodeObj?.code) return;
    if (!navigator.clipboard) {
      setPairingErr('Could not copy the code. Please copy it manually.');
      return;
    }
    try {
      await navigator.clipboard.writeText(pairingCodeObj.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      setPairingErr('Could not copy the code. Please copy it manually.');
    }
  }

  const pairingDigits = (pairingCodeObj?.code || '').split('');
  const formatTimer = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  return (
    <>
      <header className="dl-ph">
        <div>
          <h1>Local Agent</h1>
          <p>Scans run on your own machine through the DiskLens Agent. Follow the steps below to pair it.</p>
        </div>
      </header>

      {backendStatus === 'offline' && <p role="alert">The API was unavailable at startup. Check your connection before pairing.</p>}
      <ol className="dl-steps">
        {PAIRING_STEPS.map((label, idx) => {
          const n = idx + 1;
          const isDone = n < pairStep;
          const isCur = n === pairStep;
          return (
            <li
              key={label}
              className={`dl-step${isCur ? ' active' : ''}${isDone ? ' done' : ''}`}
            >
              <button type="button" className="dl-step-link" aria-current={isCur ? 'step' : undefined}
                disabled={isCur || n > pairStep || (n === 2 && !pairingCodeObj)}
                onClick={() => setPairStep(n)}>
              {isDone ? (
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    background: '#F97316',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flex: 'none',
                  }}
                >
                  <CheckIcon />
                </span>
              ) : (
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    background: 'var(--dl-surface)',
                    border: `2px solid ${isCur ? 'var(--focus)' : '#94A3B8'}`,
                    color: isCur ? '#F97316' : 'var(--dl-text-secondary)',
                    fontSize: 13,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flex: 'none',
                  }}
                >
                  {n}
                </span>
              )}
              <span>{label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <section className="dl-card">
          {pairStep === 1 && pairingErr && <p role="alert">{pairingErr}</p>}
          {pairStep === 1 && (
            <>
              <h2>1. Install and start Agent</h2>
              <p className="dl-card-sub" style={{ fontSize: 14 }}>
                Choose your platform to install the DiskLens Agent, or copy the terminal command.
              </p>

              <div className="dl-seg" role="group" aria-label="Install method">
                {[
                  ['unix', 'Linux'],
                  ['win', 'Windows'],
                  ['cli', 'CLI'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={`dl-seg-btn${installOs === val ? ' active' : ''}`}
                    aria-pressed={installOs === val} onClick={() => setInstallOs(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {installOs === 'cli' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {[
                    ['win', 'Windows · PowerShell in the folder containing the downloaded ZIP'],
                    ['unix', 'Linux · from the project root with build tools installed'],
                  ].map(([k, lbl]) => (
                    <div key={k} className="dl-dup-box" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="dl-kpi-lbl" style={{ marginBottom: 4 }}>{lbl}</div>
                        <code style={{ fontSize: 13, color: 'var(--dl-text)', wordBreak: 'break-all' }}>
                          {INSTALL_CMDS[k]}
                        </code>
                      </div>
                      <button type="button" className="dl-b2" style={{ minHeight: 36, padding: '0 14px', fontSize: 13 }} onClick={() => handleCopyCmd(k)}>
                        {copiedCmd === k ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  ))}
                </div>
              ) : installOs === 'win' ? (
                <div className="dl-dup-box" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <span className="dl-dup-icon" style={{ width: 44, height: 44 }}>
                      <PackageIcon />
                    </span>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--dl-text)' }}>
                        DiskLens Agent for Windows
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--dl-text-secondary)', marginTop: 2 }}>
                        Extract the ZIP, then run disklens-agent.exe
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={downloading || pairingLoading}
                    onClick={handleProtectedDownload}
                    className="dl-b1"
                    style={{ minHeight: 42, padding: '0 18px', fontSize: 14 }}
                  >
                    <DownloadIcon />
                    <span>{downloading ? pairingLoading ? 'Preparing code…' : 'Downloading…' : 'Download'}</span>
                  </button>
                </div>
              ) : (
                <div className="dl-dup-box" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <span className="dl-dup-icon" style={{ width: 44, height: 44 }}>
                      <PackageIcon />
                    </span>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--dl-text)' }}>
                        DiskLens Agent for Linux
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--dl-text-secondary)', marginTop: 2 }}>
                        Build from <code>agent/</code> with <code>make</code>
                      </div>
                    </div>
                  </div>
                  <button type="button" className="dl-b2" style={{ minHeight: 42, padding: '0 16px', fontSize: 14 }} onClick={() => setInstallOs('cli')}>
                    View CLI
                  </button>
                </div>
              )}
            </>
          )}

          {pairStep === 1 && (
            <button type="button" className="dl-b2" disabled={downloading || pairingLoading} onClick={handleGeneratePairingCode}>
              {pairingLoading ? 'Preparing pairing code…' : 'Already installed? Get pairing code'}
            </button>
          )}

          {pairStep === 2 && (
            <>
              <h2>2. Enter pairing code</h2>
              <p className="dl-card-sub" style={{ fontSize: 14 }}>
                Type this single-use code into the DiskLens Agent on your computer. It expires after 5 minutes.
              </p>

              {pairingCodeObj?.code ? (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} className="dl-pair-code" role="group" aria-label="One-time pairing code">
                    {pairingDigits.map((d, i) => (
                      <span key={`${d}-${i}`} className="dl-code-digit">{d}</span>
                    ))}
                    <button
                      type="button"
                      className="dl-b2"
                      aria-label={copiedCode ? 'Code copied' : 'Copy pairing code'}
                      title={copiedCode ? 'Copied' : 'Copy code'}
                      style={{ minHeight: 42, padding: '0 12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                      disabled={!pairingSecsLeft} onClick={handleCopyPairingCode}
                    >
                      {copiedCode ? <CheckIcon size={16} stroke="currentColor" /> : <CopyIcon size={16} />}
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, color: 'var(--focus)' }}>
                      <HistoryIcon size={18} />
                      {pairingSecsLeft > 0 ? `Expires in ${formatTimer(pairingSecsLeft)}` : 'Expired. Generate another code.'}
                    </span>
                    <button type="button" className="dl-b2" style={{ minHeight: 42, fontSize: 14 }} disabled={pairingLoading} onClick={handleGeneratePairingCode}>
                      {pairingLoading ? 'Generating...' : 'Generate a new code'}
                    </button>
                  </div>
                </>
              ) : (
                <div className="dl-empty">
                  No active pairing code yet. Click below to request a real single-use code from the backend.
                  <div style={{ marginTop: 14 }}>
                    <button type="button" className="dl-b1" disabled={pairingLoading} onClick={handleGeneratePairingCode}>
                      {pairingLoading ? 'Generating...' : 'Generate pairing code'}
                    </button>
                  </div>
                </div>
              )}

              <progress className="dl-expiry" max="300" value={pairingSecsLeft} aria-label="Pairing time remaining" />
              {pairingErr && (
                <div role="alert" style={{ fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>
                  {pairingErr}
                </div>
              )}
              <div style={{ display: 'flex', gap: 12, paddingTop: 12, borderTop: '1px solid var(--dl-border)' }}>
                <button type="button" className="dl-b2" onClick={() => setPairStep(1)}>Back</button>
                <button type="button" className="dl-b1" disabled={checking} onClick={refreshStatus}>{checking ? 'Checking…' : 'Check connection'}</button>
              </div>
            </>
          )}

          {pairStep === 3 && (
            <>
              <h2>3. Check connection</h2>
              {pairingErr && <p role="alert">{pairingErr}</p>}
              <p className="dl-card-sub" style={{ fontSize: 14 }}>
                Your device is paired. Keep the agent running while you scan.
              </p>
              <div className="dl-dup-box" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="dl-dot" style={{ background: activeDevices.length > 0 ? '#22C55E' : '#EA580C' }} />
                  <span style={{ fontSize: 14, fontWeight: 600 }}>
                    {activeDevices.length > 0
                      ? `${activeDevices.length} ${activeDevices.length === 1 ? 'device' : 'devices'} paired with your account`
                      : 'Waiting for the agent to connect...'}
                  </span>
                </div>
                <button type="button" className="dl-b1" style={{ minHeight: 40, padding: '0 18px', fontSize: 13 }} disabled={checking} onClick={refreshStatus}>
                  Refresh status
                </button>
              </div>
              <div className="dl-acts">
                <button type="button" className="dl-b2" onClick={() => setPairStep(1)}>Pair another device</button>
                <button type="button" className="dl-b1" onClick={() => onNavigate('scans')}>Start a scan</button>
              </div>
            </>
          )}
        </section>

      <section className="dl-card">
        <h2>Registered Agents ({agents.length})</h2>
        {agents.length === 0 ? (
          <div className="dl-empty">No agents paired with this account yet.</div>
        ) : (
          <div className="dl-tbw">
            <table className="dl-tb dl-devices">
              <thead>
                <tr>
                  <th scope="col">Device</th>
                  <th scope="col">OS</th>
                  <th scope="col">Version</th>
                  <th scope="col">Last seen</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {agents.map((d) => (
                  <tr key={d.id}>
                    <td data-label="Device">{d.deviceName || d.device_name}</td>
                    <td data-label="OS">{d.osName || d.os_name}</td>
                    <td data-label="Version">{d.agentVersion || d.agent_version}</td>
                    <td data-label="Last seen">{formatRelativeTime(d.lastSeenAt || d.last_seen_at) || '-'}</td>
                    <td data-label="Status">
                      <span className={`dl-chip${d.status === 'online' ? '' : ' neutral'}`}>{d.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
