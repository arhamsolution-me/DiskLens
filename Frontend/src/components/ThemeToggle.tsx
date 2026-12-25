import { nextThemeLabel } from '../lib/theme';
import { useTheme } from '../lib/theme-context';
import { MoonIcon, SunIcon } from './icons';

/** Compact dark/light theme switch shared by the login screen and app shell. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const label = nextThemeLabel(theme);

  return (
    <button
      type="button"
      className={`dl-icon-button dl-theme-toggle ${className}`.trim()}
      onClick={toggleTheme}
      aria-label={label}
      title={label}
    >
      <span className="dl-theme-toggle__glyph" key={theme}>
        {theme === 'dark' ? <SunIcon size={18} /> : <MoonIcon size={18} />}
      </span>
    </button>
  );
}
