import { NAV_ICONS } from '../components/icons';
import type { NavIconName } from '../lib/navigation';
import { useShellSearch } from '../lib/shell-search';

export type PlaceholderSlot =
  | 'dashboard'
  | 'scans'
  | 'duplicates'
  | 'history'
  | 'compare'
  | 'pairing';

interface SlotCopy {
  icon: NavIconName;
  eyebrow: string;
  title: string;
  description: string;
  note: string;
  endpoint: string;
}

const SLOT_COPY: Record<PlaceholderSlot, SlotCopy> = {
  dashboard: {
    icon: 'dashboard',
    eyebrow: 'Overview',
    title: 'Dashboard',
    description: 'A clear view of disk usage, duplicate pressure, and recent scans.',
    note: 'The donut chart, folder breakdown, and largest-file tables connect here next, using live scan results.',
    endpoint: 'GET /api/jobs  /  GET /api/jobs/:jobId/results',
  },
  scans: {
    icon: 'scans',
    eyebrow: 'Analyze',
    title: 'Scans',
    description: 'Choose a paired device, target a folder or the full system, and follow progress live.',
    note: 'The scan launcher, live progress button, and folder tree connect here next.',
    endpoint: 'POST /api/jobs  /  DELETE /api/jobs/:jobId',
  },
  duplicates: {
    icon: 'duplicates',
    eyebrow: 'Analyze',
    title: 'Duplicates',
    description: 'Review identical file groups and move extra copies to Trash while keeping one copy safe.',
    note: 'Grouped duplicate cards, the keep-one-copy guardrail, and Trash tracking connect here next.',
    endpoint: 'POST /api/duplicates/trash  /  GET /api/duplicates/trash',
  },
  history: {
    icon: 'history',
    eyebrow: 'Review',
    title: 'Scan history',
    description: 'Browse every scan, compare changes over time, and reopen earlier results.',
    note: 'The paginated history table and snapshot compare links connect here next.',
    endpoint: 'GET /api/jobs?page=1&limit=20',
  },
  compare: {
    icon: 'compare',
    eyebrow: 'Review',
    title: 'Compare scans',
    description: 'Put two snapshots side by side to see which folders grew and which were cleaned up.',
    note: 'Baseline and target selectors, folder deltas, and growth filters connect here next.',
    endpoint: 'GET /api/jobs  /  GET /api/jobs/:jobId/results',
  },
  pairing: {
    icon: 'pairing',
    eyebrow: 'Device',
    title: 'Local Agent',
    description: 'Download the agent, pair this computer, and confirm its live connection.',
    note: 'The four-step pairing wizard, protected download, and code countdown connect here next.',
    endpoint: 'GET /api/agents  /  GET /api/agents/download  /  POST /api/pairing-codes',
  },
};

/**
 * Temporary route surface for modules owned by Developers 2–4. It confirms the
 * protected shell, navigation, and shared search state work on every route.
 */
export function PlaceholderPage({ slot }: { slot: PlaceholderSlot }) {
  const copy = SLOT_COPY[slot];
  const Icon = NAV_ICONS[copy.icon];
  const { searchQuery } = useShellSearch();

  return (
    <section className="page" aria-labelledby={`page-title-${slot}`}>
      <header className="page__header">
        <p className="page__eyebrow">{copy.eyebrow}</p>
        <h1 className="page__title" id={`page-title-${slot}`}>
          {copy.title}
        </h1>
        <p className="page__description">{copy.description}</p>
      </header>

      {searchQuery.trim() && (
        <div className="page__search-echo" role="status">
          <span className="page__search-label">Topbar search</span>
          <span>
            Filtering for <strong>&ldquo;{searchQuery.trim()}&rdquo;</strong> once this section is
            connected.
          </span>
        </div>
      )}

      <div className="page__placeholder">
        <span className="page__placeholder-icon" aria-hidden="true">
          <Icon size={26} />
        </span>
        <div className="page__placeholder-copy">
          <h2>Shell ready for this module</h2>
          <p>{copy.note}</p>
        </div>
        <code className="page__endpoint">{copy.endpoint}</code>
      </div>
    </section>
  );
}
