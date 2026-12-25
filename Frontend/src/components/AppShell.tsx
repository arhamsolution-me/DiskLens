import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { summarizeAgentDevices, type AgentStatusSummary } from '../lib/agent-status';
import { api, isApiError } from '../lib/api-client';
import { useAuth } from '../lib/auth-context';
import { NAV_GROUPS } from '../lib/navigation';
import { ShellSearchContext, type ShellSearchValue } from '../lib/shell-search';
import { getDisplayUser } from '../lib/user';
import {
  ChevronDownIcon,
  CloseIcon,
  LogOutIcon,
  LogoMark,
  MenuIcon,
  NAV_ICONS,
  PairingIcon,
  PanelLeftIcon,
  SearchIcon,
} from './icons';
import { ThemeToggle } from './ThemeToggle';

const SIDEBAR_STORAGE_KEY = 'disklens.sidebar.collapsed';
const AGENT_POLL_INTERVAL_MS = 30_000;

type AgentPillKind = 'online' | 'offline' | 'none' | 'loading' | 'unknown';

function readCollapsedPreference(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function persistCollapsedPreference(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
  } catch {
    // Non-essential preference; ignore blocked storage.
  }
}

function detectShortcutLabel(): string {
  if (typeof navigator === 'undefined') return 'Ctrl K';
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
      ?.platform ??
    navigator.platform ??
    '';
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl K';
}

function useAgentPill(): { kind: AgentPillKind; label: string; detail: string } {
  const [summary, setSummary] = useState<AgentStatusSummary | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const { devices } = await api.agents.list();
        if (!active) return;
        setSummary(summarizeAgentDevices(devices));
        setCheckFailed(false);
      } catch (error) {
        if (!active) return;
        // A 401 is handled globally by the auth provider; do not flash an API error pill.
        if (isApiError(error) && error.status === 401) return;
        setSummary(null);
        setCheckFailed(true);
      }
    };

    void load();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, AGENT_POLL_INTERVAL_MS);

    const onFocus = () => {
      void load();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void load();
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  if (!summary) {
    if (checkFailed) {
      return {
        kind: 'unknown',
        label: 'Agent status unavailable',
        detail: 'Could not reach the DiskLens API to check your Local Agent.',
      };
    }
    return {
      kind: 'loading',
      label: 'Checking agent',
      detail: 'Checking Local Agent status.',
    };
  }

  return {
    kind: summary.connectivity,
    label: summary.label,
    detail: summary.detail,
  };
}

/**
 * Shared authenticated shell: collapsible sidebar, topbar search, live Agent
 * pill, theme switch and account menu. Feature pages render through <Outlet />.
 */
export function AppShell() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(readCollapsedPreference);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [shortcutLabel] = useState(detectShortcutLabel);
  const wasMobileOpenRef = useRef(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const userTriggerRef = useRef<HTMLButtonElement>(null);
  const firstMenuItemRef = useRef<HTMLAnchorElement>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileCloseButtonRef = useRef<HTMLButtonElement>(null);

  const agentPill = useAgentPill();
  const displayUser = useMemo(() => getDisplayUser(user ?? {}), [user]);

  useEffect(() => {
    persistCollapsedPreference(collapsed);
  }, [collapsed]);

  useEffect(() => {
    if (!mobileOpen) {
      if (wasMobileOpenRef.current) {
        wasMobileOpenRef.current = false;
        mobileMenuButtonRef.current?.focus();
      }
      return;
    }

    wasMobileOpenRef.current = true;
    mobileCloseButtonRef.current?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setUserMenuOpen(false);
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!userMenuOpen) return;

    firstMenuItemRef.current?.focus();

    const onPointerDown = (event: PointerEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setUserMenuOpen(false);
        userTriggerRef.current?.focus();
        return;
      }

      const menuKeys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
      if (!menuKeys.includes(event.key)) return;

      const items = Array.from(
        userMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
      );
      if (items.length === 0) return;

      event.preventDefault();
      const currentIndex = items.indexOf(document.activeElement as HTMLElement);
      let nextIndex = 0;
      if (event.key === 'ArrowDown') {
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
      } else if (event.key === 'ArrowUp') {
        nextIndex =
          currentIndex < 0
            ? items.length - 1
            : (currentIndex - 1 + items.length) % items.length;
      } else if (event.key === 'End') {
        nextIndex = items.length - 1;
      }
      items[nextIndex]?.focus();
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [userMenuOpen]);

  const clearSearch = useCallback(() => {
    setSearchQuery('');
    searchInputRef.current?.focus();
  }, []);

  const searchValue = useMemo<ShellSearchValue>(
    () => ({ searchQuery, setSearchQuery, clearSearch }),
    [clearSearch, searchQuery],
  );

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (location.pathname !== '/') {
      navigate('/');
    }
  };

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (searchQuery) {
        setSearchQuery('');
      } else {
        searchInputRef.current?.blur();
      }
    }
  };

  const handleSignOut = () => {
    setUserMenuOpen(false);
    void signOut();
  };

  const toggleCollapsed = () => setCollapsed((value) => !value);

  return (
    <div
      className={[
        'shell',
        collapsed ? 'is-collapsed' : '',
        mobileOpen ? 'is-mobile-open' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <a href="#main-content" className="dl-skip-link">
        Skip to content
      </a>

      <aside className="shell__sidebar" id="app-sidebar" aria-label="Sidebar">
        <div className="shell__brand-row">
          <Link to="/" className="shell__brand" aria-label="DiskLens dashboard">
            <LogoMark size={34} className="shell__brand-mark" />
            <span className="shell__brand-text">
              <span className="shell__brand-name">DiskLens</span>
              <span className="shell__brand-tagline">Local-first disk analyzer</span>
            </span>
          </Link>
          <button
            ref={mobileCloseButtonRef}
            type="button"
            className="dl-icon-button shell__mobile-close"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <nav className="shell-nav" aria-label="Main navigation">
          {NAV_GROUPS.map((group) => (
            <div className="shell-nav__group" key={group.id}>
              <p className="shell-nav__group-label">{group.label}</p>
              <ul className="shell-nav__list">
                {group.items.map((item) => {
                  const NavIcon = NAV_ICONS[item.icon];
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        aria-label={item.label}
                        data-tooltip={item.label}
                        className={({ isActive }) =>
                          `shell-nav__link${isActive ? ' is-active' : ''}`
                        }
                        onClick={() => setMobileOpen(false)}
                      >
                        <span className="shell-nav__icon" aria-hidden="true">
                          <NavIcon size={20} />
                        </span>
                        <span className="shell-nav__label">{item.label}</span>
                        <span className="shell-nav__glow" aria-hidden="true" />
                        <span className="shell-nav__tooltip" aria-hidden="true">
                          {item.label}
                        </span>
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="shell__footer">
          <div className="shell__footer-note">
            <span className="shell__footer-title">Metadata only</span>
            <span className="shell__footer-copy">File contents stay on your device.</span>
          </div>
          <button
            type="button"
            className="shell__collapse"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand sidebar' : undefined}
          >
            <PanelLeftIcon size={18} />
            <span className="shell__collapse-label">
              {collapsed ? 'Expand' : 'Collapse'}
            </span>
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <button
          type="button"
          className="shell__scrim"
          aria-label="Close navigation overlay"
          tabIndex={-1}
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div className="shell__main">
        <header className="shell__topbar">
          <button
            ref={mobileMenuButtonRef}
            type="button"
            className="dl-icon-button shell__mobile-menu"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            aria-controls="app-sidebar"
            aria-expanded={mobileOpen}
          >
            <MenuIcon size={20} />
          </button>

          <form className="shell-search" role="search" onSubmit={handleSearchSubmit}>
            <SearchIcon size={18} className="shell-search__icon" />
            <input
              ref={searchInputRef}
              className="shell-search__input"
              type="search"
              name="q"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search scans, folders, files..."
              aria-label="Search scans, folders, and files"
              autoComplete="off"
              spellCheck={false}
            />
            {searchQuery ? (
              <button
                type="button"
                className="shell-search__clear"
                onClick={clearSearch}
                aria-label="Clear search"
              >
                <CloseIcon size={14} />
              </button>
            ) : (
              <kbd className="shell-search__kbd" aria-hidden="true">
                {shortcutLabel}
              </kbd>
            )}
          </form>

          <div className="shell__topbar-actions">
            <Link
              to="/pairing"
              className={`shell-agent-pill shell-agent-pill--${agentPill.kind}`}
              title={agentPill.detail}
              aria-label={`${agentPill.label}. ${agentPill.detail}`}
            >
              <span className="shell-agent-pill__dot" aria-hidden="true" />
              <span className="shell-agent-pill__label">{agentPill.label}</span>
            </Link>

            <ThemeToggle />

            <div className="shell-user" ref={userMenuRef}>
              <button
                ref={userTriggerRef}
                type="button"
                className="shell-user__trigger"
                onClick={() => setUserMenuOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                aria-controls="shell-user-menu"
                aria-label={`Account menu for ${displayUser.name}`}
              >
                <span className="shell-user__avatar" aria-hidden="true">
                  {displayUser.initials}
                </span>
                <ChevronDownIcon
                  size={15}
                  className={`shell-user__chevron${userMenuOpen ? ' is-open' : ''}`}
                />
              </button>

              {userMenuOpen && (
                <div
                  className="shell-user__menu"
                  id="shell-user-menu"
                  role="menu"
                  aria-label="Account"
                >
                  <div className="shell-user__meta">
                    <span className="shell-user__name">{displayUser.name}</span>
                    {displayUser.email && (
                      <span className="shell-user__email">{displayUser.email}</span>
                    )}
                  </div>
                  <div className="shell-user__divider" role="separator" />
                  <Link
                    ref={firstMenuItemRef}
                    to="/pairing"
                    role="menuitem"
                    className="shell-user__item"
                    onClick={() => setUserMenuOpen(false)}
                  >
                    <PairingIcon size={17} />
                    <span>Local Agent</span>
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    className="shell-user__item shell-user__item--danger"
                    onClick={handleSignOut}
                  >
                    <LogOutIcon size={17} />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="shell__content" id="main-content" tabIndex={-1}>
          <ShellSearchContext.Provider value={searchValue}>
            <Outlet />
          </ShellSearchContext.Provider>
        </main>
      </div>
    </div>
  );
}
