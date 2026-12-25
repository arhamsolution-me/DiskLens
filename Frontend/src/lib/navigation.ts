export type NavIconName =
  | 'dashboard'
  | 'scans'
  | 'duplicates'
  | 'history'
  | 'compare'
  | 'pairing';

export interface NavItem {
  to: string;
  label: string;
  icon: NavIconName;
  /** Match the path exactly (used by the dashboard at "/"). */
  end?: boolean;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'analyze',
    label: 'Analyze',
    items: [
      { to: '/', label: 'Dashboard', icon: 'dashboard', end: true },
      { to: '/scans', label: 'Scans', icon: 'scans' },
      { to: '/duplicates', label: 'Duplicates', icon: 'duplicates' },
    ],
  },
  {
    id: 'review',
    label: 'Review',
    items: [
      { to: '/history', label: 'History', icon: 'history' },
      { to: '/compare', label: 'Compare', icon: 'compare' },
    ],
  },
  {
    id: 'device',
    label: 'Device',
    items: [{ to: '/pairing', label: 'Local Agent', icon: 'pairing' }],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

export function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.end) return pathname === item.to;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

export function findNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => isNavItemActive(pathname, item));
}
