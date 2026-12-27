import { createContext, useContext } from 'react';

export interface ShellSearchValue {
  /** Current text in the topbar search input. */
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  clearSearch: () => void;
}

/**
 * Topbar search state shared with feature pages. DashboardPage can read this
 * via useShellSearch() to filter scans, folders and file rows.
 */
export const ShellSearchContext = createContext<ShellSearchValue | null>(null);

export function useShellSearch(): ShellSearchValue {
  const context = useContext(ShellSearchContext);
  if (!context) {
    throw new Error('useShellSearch must be used inside <AppShell>.');
  }
  return context;
}
