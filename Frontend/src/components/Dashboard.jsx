import UploadProgress from './UploadProgress';
import { Notice, Skeleton } from './Feedback';
import { useEffect, useMemo, useState, useRef } from 'react';
import { api } from '../lib/api';
import { normalizeDuplicateGroups } from '../lib/diskStats';
import {
  AgentIcon,
  CompareIcon,
  DashboardIcon,
  DiskLensLogo,
  DuplicatesIcon,
  HistoryIcon,
  SearchIcon,
  ThemeSwitch,
} from './Icons';
import OverviewPage from '../pages/OverviewPage';
import ScansPage from '../pages/ScansPage';
import DuplicatesPage from '../pages/DuplicatesPage';
import HistoryPage from '../pages/HistoryPage';
import ComparePage from '../pages/ComparePage';
import LocalAgentPage from '../pages/LocalAgentPage';

function LogoutIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

const NAV_ITEMS = [
  { id: 'overview', label: 'Dashboard', Icon: DashboardIcon, path: 'dashboard' },
  { id: 'scans', label: 'Scans', Icon: SearchIcon, path: 'scans' },
  { id: 'duplicates', label: 'Duplicates', Icon: DuplicatesIcon, path: 'duplicates' },
  { id: 'history', label: 'Scan history', Icon: HistoryIcon, path: 'history' },
  { id: 'compare', label: 'Compare scans', Icon: CompareIcon, path: 'compare' },
  { id: 'agent', label: 'Local Agent', Icon: AgentIcon, path: 'agent' },
];

function getRouteKey(user) {
  const raw = (user?.id || '').replace(/-/g, '').slice(0, 20);
  return raw || 'session';
}

function readTabFromPath() {
  const seg = window.location.pathname.replace(/^\/+/, '').split('/')[0].toLowerCase();
  const match = NAV_ITEMS.find((n) => n.path === seg || n.id === seg);
  return match ? match.id : 'overview';
}

export default function Dashboard({ user, dark, onToggleTheme, onSignOut, backendStatus }) {
  const [activeTab, setActiveTab] = useState(readTabFromPath);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const menuButton = useRef(null);
  const sidebar = useRef(null);
  const refreshing = useRef(false);
  const repeatRefresh = useRef(false);
  const [initialScanMode, setInitialScanMode] = useState('quick_scan');

  // Shared real data (scoped to the authenticated user via JWT)
  const [preview] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('dl:overview'));
      if (user.id && saved?.owner === user.id && saved.job?.id) return saved;
    } catch { /* Storage is optional. */ }
    return null;
  });
  const [jobs, setJobs] = useState(preview ? [preview.job] : []);
  const [pending, setPending] = useState(Boolean(preview));
  const [detailError, setDetailError] = useState('');
  const request = useRef(0);
  const selection = useRef('');
  async function loadDetails(id) {
    const version = ++request.current;
    setPending(Boolean(id));
    setDetailError('');
    setResults([]);
    setBackendDupGroups([]);
    if (!id) return;
    try {
      const data = await api.getAllJobResults(id);
      if (request.current !== version) return;
      setResults(data?.results || []);
      setBackendDupGroups(data?.duplicateGroups || []);
    } catch (error) {
      if (request.current === version) setDetailError(error.message || 'Could not load scan details.');
    } finally {
      if (request.current === version) setPending(false);
    }
  }
  const [agents, setAgents] = useState([]);
  const [results, setResults] = useState([]);
  const [backendDupGroups, setBackendDupGroups] = useState([]);
  const [selectedScanId, setSelectedScanId] = useState('');
  const [loadingData, setLoadingData] = useState(true);
  const [apiError, setApiError] = useState('');

  // Shared Compare selection so History -> Compare works smoothly.
  // compareTouched = user has picked/reset scans themselves; only then the
  // auto-select fallback (latest two scans) must never run again.
  function readStoredCompare() {
    try {
      return {
        a: window.localStorage.getItem('dl:compareA') || '',
        b: window.localStorage.getItem('dl:compareB') || '',
        touched: window.localStorage.getItem('dl:compareTouched') === '1',
      };
    } catch {
      return { a: '', b: '', touched: false };
    }
  }
  const storedCompare = useMemo(readStoredCompare, []);
  const [compareA, setCompareA] = useState(storedCompare.a);
  const [compareB, setCompareB] = useState(storedCompare.b);
  const [compareTouched, setCompareTouched] = useState(storedCompare.touched);

  useEffect(() => {
    try {
      if (compareA) window.localStorage.setItem('dl:compareA', compareA);
      else window.localStorage.removeItem('dl:compareA');
      if (compareB) window.localStorage.setItem('dl:compareB', compareB);
      else window.localStorage.removeItem('dl:compareB');
      window.localStorage.setItem('dl:compareTouched', compareTouched ? '1' : '0');
    } catch { /* storage unavailable */ }
  }, [compareA, compareB, compareTouched]);

  function handleChangeCompareA(value) {
    setCompareTouched(true);
    setCompareA(value);
  }

  function handleChangeCompareB(value) {
    setCompareTouched(true);
    setCompareB(value);
  }

  function navigateTo(tabId) {
    const item = NAV_ITEMS.find((n) => n.id === tabId) || NAV_ITEMS[0];
    setActiveTab(item.id);
    setSidebarOpen(false);
    const routeKey = getRouteKey(user);
    const nextPath = `/${item.path}/${routeKey}`;
    if (window.location.pathname !== nextPath || window.location.hash) {
      window.history.pushState({ tab: item.id }, '', nextPath);
    }
  }

  useEffect(() => {
    const onPopState = () => setActiveTab(readTabFromPath());
    window.addEventListener('popstate', onPopState);
    // Replace initial "/" or "#hash" URL with clean path
    const item = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
    const cleanPath = `/${item.path}/${getRouteKey(user)}`;
    if (window.location.pathname !== cleanPath || window.location.hash) {
      window.history.replaceState({ tab: item.id }, '', cleanPath);
    }
    return () => window.removeEventListener('popstate', onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const desktop = window.matchMedia('(min-width: 900px)');
    const close = () => setSidebarOpen(false);
    const key = event => {
      if (event.key === 'Escape') close();
      if (event.key !== 'Tab') return;
      const items = sidebar.current.querySelectorAll('button');
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    const frame = requestAnimationFrame(() => sidebar.current?.querySelector('[aria-current]')?.focus());
    desktop.addEventListener('change', close);
    document.addEventListener('keydown', key);
    return () => {
      cancelAnimationFrame(frame);
      desktop.removeEventListener('change', close);
      document.removeEventListener('keydown', key);
      requestAnimationFrame(() => menuButton.current?.focus());
    };
  }, [sidebarOpen]);

  useEffect(() => {
    setSidebarOpen(false);
    if (window.scrollY) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  async function loadDashboardData() {
    if (refreshing.current) {
      repeatRefresh.current = true;
      return;
    }
    refreshing.current = true;
    setApiError('');
    try {
      const [jobsRes, agentsRes] = await Promise.allSettled([
        api.getJobs({ limit: 50 }),
        api.getAgents(),
      ]);

      let loadedJobs = jobs;
      const errors = [];

      if (jobsRes.status === 'fulfilled') {
        loadedJobs = Array.isArray(jobsRes.value?.jobs)
          ? jobsRes.value.jobs
          : Array.isArray(jobsRes.value)
            ? jobsRes.value
            : [];
        setJobs(loadedJobs);
      } else {
        errors.push(`Jobs: ${jobsRes.reason?.message || 'Unable to load'}`);
      }

      if (agentsRes.status === 'fulfilled') {
        const list = Array.isArray(agentsRes.value?.devices)
          ? agentsRes.value.devices
          : Array.isArray(agentsRes.value?.agents)
            ? agentsRes.value.agents
            : Array.isArray(agentsRes.value)
              ? agentsRes.value
              : [];
        setAgents(list);
      } else {
        errors.push(`Agents: ${agentsRes.reason?.message || 'Unable to load'}`);
      }

      if (jobsRes.status === 'rejected') {
        setApiError(errors.join(' · '));
        return;
      }

      const completed = loadedJobs.filter((j) => j.status === 'completed');
      const targetJob = completed.find(j => j.id === selection.current) || completed[0];
      if (selection.current !== targetJob?.id) {
        selection.current = '';
        setSelectedScanId('');
      }
      void loadDetails(targetJob?.id);

      const completedIds = new Set(completed.map((j) => j.id));
      const nextAValid = compareA && completedIds.has(compareA);
      const nextBValid = compareB && completedIds.has(compareB);

      if (compareA && !nextAValid) setCompareA('');
      if (compareB && !nextBValid) setCompareB('');

      if (completed.length >= 2 && (!compareTouched || (!nextAValid && !nextBValid))) {
        setCompareA((prev) => (prev && completedIds.has(prev) ? prev : completed[1].id));
        setCompareB((prev) => (prev && completedIds.has(prev) ? prev : completed[0].id));
      }

      if (errors.length > 0) {
        setApiError(errors.join(' · '));
      }
    } catch (err) {
      setApiError(err.message || 'Failed to load account data');
    } finally {
      refreshing.current = false;
      setLoadingData(false);
      if (repeatRefresh.current) {
        repeatRefresh.current = false;
        void loadDashboardData();
      }
    }
  }

  function handleSelectScan(jobId) {
    selection.current = jobId;
    setSelectedScanId(jobId);
    void loadDetails(jobId);
  }

  useEffect(() => {
    if (!refreshing.current) loadDashboardData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const liveJob = jobs.find(j => ['running', 'claimed', 'queued'].includes(j.status));
  useEffect(() => {
    if (activeTab !== 'overview' || !liveJob) return;
    let stopped = false;
    let timer;
    async function poll() {
      try {
        if (!document.hidden) {
          const { jobs: latest } = await api.getJobs({ limit: 50 });
          if (!stopped && Array.isArray(latest)) {
            setJobs(latest);
            if (latest.some(j => j.id === liveJob.id && j.status === 'completed')) void loadDashboardData();
          }
        }
      } catch { /* Retain confirmed progress until the next successful poll. */ }
      if (!stopped) timer = setTimeout(poll, 3000);
    }
    timer = setTimeout(poll, 3000);
    return () => { stopped = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, liveJob?.id]);

  const completedJobs = useMemo(() => jobs.filter((j) => j.status === 'completed'), [jobs]);
  const completedJobIds = useMemo(() => new Set(completedJobs.map((j) => j.id)), [completedJobs]);
  const activeDevices = useMemo(() => agents.filter((d) => !d.revokedAt && !d.revoked_at), [agents]);
  const onlineAgents = useMemo(
    () => activeDevices.filter((d) => d.status === 'online' || d.status === 'paired'),
    [activeDevices],
  );
  const duplicateGroups = useMemo(
    () => normalizeDuplicateGroups(backendDupGroups, results),
    [backendDupGroups, results],
  );
  const reclaimableBytes = useMemo(
    () => duplicateGroups.reduce((s, g) => s + g.reclaimableBytes, 0),
    [duplicateGroups],
  );

  const initials = (user?.email || 'DL').slice(0, 2).toUpperCase();
  const displayName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User';

  return (
    <div className="dl-shell">
      {sidebarOpen && (
        <div className="dl-sidebar-overlay" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}

      {/* Sidebar */}
      <aside id="disklens-nav" ref={sidebar} className={`dl-sidebar${sidebarOpen ? ' open' : ''}`} aria-label="Sidebar">
        <div className="dl-brand">
          <DiskLensLogo size={36} id="dlSideLogo" />
          <span>DiskLens</span>
        </div>

        {sidebarOpen && <button className="dl-nav-item" onClick={() => setSidebarOpen(false)}>Close menu</button>}
        <nav className="dl-nav" aria-label="Main">
          <span className="dl-nav-lbl">Menu</span>
          {NAV_ITEMS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`dl-nav-item${activeTab === id ? ' active' : ''}`}
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => navigateTo(id)}
            >
              <Icon />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="dl-agent-card">
          <div className="dl-agent-card-head">
            <span
              className="dl-dot"
              style={{ background: onlineAgents.length ? '#4ade80' : activeDevices.length > 0 ? '#F97316' : '#64748B' }}
            />
            <span>
              {onlineAgents.length > 0
                ? 'Agent connected'
                : activeDevices.length > 0
                  ? `${activeDevices.length} ${activeDevices.length === 1 ? 'agent' : 'agents'} paired`
                  : 'No agent paired'}
            </span>
          </div>
          <p>Scans run on your computer. Only metadata is sent to DiskLens.</p>
        </div>
      </aside>

      {/* Main Content */}
      <main className="dl-main" inert={sidebarOpen}>
        {/* Topbar */}
        <div className="dl-top">
          <div className="dl-top-left">
            <button
              type="button"
              className="dl-menu-btn" ref={menuButton} aria-controls="disklens-nav" aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle navigation menu"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5h16M2 10h16M2 15h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
            <span className="dl-location">Workspace <span aria-hidden="true">/</span> <strong>{NAV_ITEMS.find(item => item.id === activeTab)?.label}</strong></span>
          </div>

          <div className="dl-top-right">
            <ThemeSwitch dark={dark} onToggle={onToggleTheme} />

            <span className="dl-top-divider" aria-hidden="true" />

            <div className="dl-user-cluster">
              <div className="dl-user-info">
                <span className="dl-user-name">{displayName}</span>
                <span className="dl-user-mail">{user?.email}</span>
              </div>

              <span className="dl-av" title={user?.email} aria-label={`Signed in as ${user?.email || 'user'}`}>
                {initials}
              </span>

              <button type="button" className="dl-signout-btn" onClick={onSignOut}>
                <LogoutIcon />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>

        {['overview','scans'].includes(activeTab) && jobs.filter(j => j.status === 'running' && j.upload)
          .map(j => <UploadProgress key={j.id} upload={j.upload} />)}
        {apiError && <Notice retry={loadDashboardData}>{apiError}</Notice>}
        {detailError && ['overview', 'duplicates'].includes(activeTab) &&
          <Notice retry={() => loadDetails(selectedScanId || completedJobs[0]?.id)}>{detailError}</Notice>}
        {loadingData && !(preview && activeTab === 'overview') ? <Skeleton /> : <>
        {activeTab === 'overview' && (
          <OverviewPage
            jobs={jobs}
            results={results}
            duplicateGroups={duplicateGroups}
            reclaimableBytes={reclaimableBytes}
            selectedJobId={selectedScanId || completedJobs[0]?.id || ''}
            onSelectJob={handleSelectScan}
            loadingData={false}
            pending={pending}
            detailError={detailError}
            preview={preview}
            owner={user.id}
            hasAgent={activeDevices.length > 0}
            error={apiError}
            onNavigate={navigateTo}
            onStartCustomScan={() => {
              setInitialScanMode('custom_scan');
              navigateTo('scans');
            }}
          />
        )}

        {activeTab === 'scans' && (
          <ScansPage
            jobs={jobs}
            activeDevices={activeDevices}
            dataUnavailable={Boolean(apiError)}
            initialMode={initialScanMode}
            onRefresh={loadDashboardData}
            onNavigate={navigateTo}
          />
        )}

        {activeTab === 'duplicates' && pending && <p role="status">Loading duplicate groups…</p>}
        {activeTab === 'duplicates' && !pending && !detailError && (
          <DuplicatesPage key={selectedScanId || completedJobs[0]?.id} onNavigate={navigateTo} error={apiError}
            jobId={selectedScanId || completedJobs[0]?.id || ''}
            jobs={completedJobs}
            onSelectJob={handleSelectScan}
            duplicateGroups={duplicateGroups}
            reclaimableBytes={reclaimableBytes}
            onRefresh={loadDashboardData}
          />
        )}

        {activeTab === 'history' && (
          <HistoryPage
            jobs={jobs}
            onNavigate={navigateTo}
            onRefresh={loadDashboardData}
            onCompareJob={(jobId) => {
              setCompareTouched(true);
              setCompareA(jobId);
              if (!compareB || compareB === jobId) {
                setCompareB(completedJobs.find(job => job.id !== jobId)?.id || '');
              }
              navigateTo('compare');
            }}
          />
        )}

        {activeTab === 'compare' && (
          <ComparePage onNavigate={navigateTo}
            completedJobs={completedJobs}
            compareA={!loadingData || completedJobIds.has(compareA) ? compareA : ''}
            compareB={!loadingData || completedJobIds.has(compareB) ? compareB : ''}
            onChangeCompareA={handleChangeCompareA}
            onChangeCompareB={handleChangeCompareB}
          />
        )}

        {activeTab === 'agent' && (
          <LocalAgentPage onNavigate={navigateTo}
            agents={agents}
            activeDevices={activeDevices}
            backendStatus={backendStatus}
            onRefresh={async () => {
              const { devices } = await api.getAgents();
              setAgents(devices);
            }}
          />
        )}
        </>}
      </main>
    </div>
  );
}
