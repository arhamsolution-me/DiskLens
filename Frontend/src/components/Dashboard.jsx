import { useEffect, useMemo, useState } from 'react';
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
  const [searchQuery, setSearchQuery] = useState('');
  const [initialScanMode, setInitialScanMode] = useState('quick_scan');

  // Shared real data (scoped to the authenticated user via JWT)
  const [jobs, setJobs] = useState([]);
  const [agents, setAgents] = useState([]);
  const [results, setResults] = useState([]);
  const [backendDupGroups, setBackendDupGroups] = useState([]);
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

  async function loadDashboardData() {
    setLoadingData(true);
    setApiError('');
    try {
      const [jobsRes, agentsRes] = await Promise.allSettled([
        api.getJobs({ limit: 50 }),
        api.getAgents(),
      ]);

      let loadedJobs = [];
      const errors = [];

      if (jobsRes.status === 'fulfilled') {
        loadedJobs = Array.isArray(jobsRes.value?.jobs)
          ? jobsRes.value.jobs
          : Array.isArray(jobsRes.value)
            ? jobsRes.value
            : [];
        setJobs(loadedJobs);
      } else {
        setJobs([]);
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
        setAgents([]);
        errors.push(`Agents: ${agentsRes.reason?.message || 'Unable to load'}`);
      }

      const completed = loadedJobs.filter((j) => j.status === 'completed');
      const targetJob = completed[0];
      if (targetJob?.id) {
        try {
          const resData = await api.getAllJobResults(targetJob.id);
          setResults(Array.isArray(resData?.results) ? resData.results : []);
          setBackendDupGroups(Array.isArray(resData?.duplicateGroups) ? resData.duplicateGroups : []);
        } catch {
          setResults([]);
          setBackendDupGroups([]);
        }
      } else {
        setResults([]);
        setBackendDupGroups([]);
      }

      if (completed.length >= 2 && !compareTouched) {
        setCompareA((prev) => prev || completed[1].id);
        setCompareB((prev) => prev || completed[0].id);
      }

      if (errors.length > 0 && backendStatus === 'connected') {
        setApiError(errors.join(' · '));
      }
    } catch (err) {
      setApiError(err.message || 'Failed to load account data');
    } finally {
      setLoadingData(false);
    }
  }

  useEffect(() => {
    loadDashboardData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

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
      <aside className={`dl-sidebar${sidebarOpen ? ' open' : ''}`} aria-label="Sidebar">
        <div className="dl-brand">
          <DiskLensLogo size={36} id="dlSideLogo" />
          <span>DiskLens</span>
        </div>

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
              style={{ background: activeDevices.length > 0 ? '#F97316' : '#64748B' }}
            />
            <span>
              {onlineAgents.length > 0
                ? 'Agent connected'
                : activeDevices.length > 0
                  ? `${activeDevices.length} agent paired`
                  : 'No agent paired'}
            </span>
          </div>
          <p>Scans run on your computer. Only metadata is sent to DiskLens.</p>
        </div>
      </aside>

      {/* Main Content */}
      <main className="dl-main">
        {/* Topbar */}
        <div className="dl-top">
          <div className="dl-top-left">
            <button
              type="button"
              className="dl-menu-btn"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle navigation menu"
            >
              ☰
            </button>
            <label className="dl-srch">
              <SearchIcon size={18} stroke="currentColor" />
              <input
                type="search"
                aria-label="Search files and folders"
                placeholder="Search files and folders"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </label>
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

        {apiError && (
          <div
            role="alert"
            style={{
              padding: '12px 16px',
              borderRadius: 12,
              background: 'rgba(220, 38, 38, 0.08)',
              border: '1px solid rgba(220, 38, 38, 0.25)',
              color: '#DC2626',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {apiError}
          </div>
        )}

        {activeTab === 'overview' && (
          <OverviewPage
            jobs={jobs}
            results={results}
            duplicateGroups={duplicateGroups}
            reclaimableBytes={reclaimableBytes}
            loadingData={loadingData}
            searchQuery={searchQuery}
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
            initialMode={initialScanMode}
            onRefresh={loadDashboardData}
            onNavigate={navigateTo}
          />
        )}

        {activeTab === 'duplicates' && (
          <DuplicatesPage
            jobId={completedJobs[0]?.id || ''}
            duplicateGroups={duplicateGroups}
            reclaimableBytes={reclaimableBytes}
            onRefresh={loadDashboardData}
          />
        )}

        {activeTab === 'history' && (
          <HistoryPage
            user={user}
            jobs={jobs}
            onNavigate={navigateTo}
            onRefresh={loadDashboardData}
            onCompareJob={(jobId) => {
              setCompareTouched(true);
              setCompareB(jobId);
              navigateTo('compare');
            }}
          />
        )}

        {activeTab === 'compare' && (
          <ComparePage
            completedJobs={completedJobs}
            compareA={!loadingData || completedJobIds.has(compareA) ? compareA : ''}
            compareB={!loadingData || completedJobIds.has(compareB) ? compareB : ''}
            onChangeCompareA={handleChangeCompareA}
            onChangeCompareB={handleChangeCompareB}
          />
        )}

        {activeTab === 'agent' && (
          <LocalAgentPage
            agents={agents}
            activeDevices={activeDevices}
            backendStatus={backendStatus}
            onRefresh={loadDashboardData}
          />
        )}
      </main>
    </div>
  );
}
