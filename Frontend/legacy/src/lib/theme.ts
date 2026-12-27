export type Theme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'disklens.theme';
export const LIGHT_THEME_CLASS = 'light-orange';

export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getBrowserStorage(): ThemeStorage | null {
  if (typeof window === 'undefined') return null;

  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Accepts the canonical values and the legacy class name stored by early builds. */
export function parseStoredTheme(value: string | null | undefined): Theme | null {
  if (value === 'light' || value === 'light-orange') return 'light';
  if (value === 'dark') return 'dark';
  return null;
}

export function readStoredTheme(storage: ThemeStorage | null = getBrowserStorage()): Theme | null {
  if (!storage) return null;

  try {
    return parseStoredTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function resolveInitialTheme(storage: ThemeStorage | null = getBrowserStorage()): Theme {
  return readStoredTheme(storage) ?? 'dark';
}

export function persistTheme(
  theme: Theme,
  storage: ThemeStorage | null = getBrowserStorage(),
): void {
  if (!storage) return;

  try {
    storage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage can be blocked (private mode, enterprise policy). The theme still
    // applies for the current page, it simply will not survive a reload.
  }
}

export function applyTheme(
  theme: Theme,
  root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement,
): void {
  if (!root) return;

  root.classList.toggle(LIGHT_THEME_CLASS, theme === 'light');
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

export function initTheme(
  storage: ThemeStorage | null = getBrowserStorage(),
  root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement,
): Theme {
  const theme = resolveInitialTheme(storage);
  applyTheme(theme, root);
  return theme;
}

export function toggleThemeValue(theme: Theme): Theme {
  return theme === 'dark' ? 'light' : 'dark';
}

export function nextThemeLabel(theme: Theme): string {
  return theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
}
