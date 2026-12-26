import type { ReactNode, SVGProps } from 'react';
import type { NavIconName } from '../lib/navigation';

export interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

function StrokeIcon({
  size = 20,
  children,
  ...props
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function LogoMark({ size = 32, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <rect width="32" height="32" rx="9" fill="#F97316" />
      <circle cx="14.4" cy="14.4" r="7.1" stroke="#FFF7ED" strokeWidth="2.1" />
      <circle cx="14.4" cy="14.4" r="2.2" fill="#FFF7ED" />
      <path
        d="M19.8 19.8 25 25"
        stroke="#FFF7ED"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M14.4 10.9a3.5 3.5 0 0 1 3.5 3.5"
        stroke="#FED7AA"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function DashboardIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3.25" y="3.25" width="7.25" height="8.5" rx="2" />
      <rect x="13.5" y="3.25" width="7.25" height="5" rx="2" />
      <rect x="13.5" y="11.25" width="7.25" height="9.5" rx="2" />
      <rect x="3.25" y="14.75" width="7.25" height="6" rx="2" />
    </StrokeIcon>
  );
}

export function ScansIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 8.25V6.5A2.5 2.5 0 0 1 6.5 4h1.75" />
      <path d="M15.75 4h1.75A2.5 2.5 0 0 1 20 6.5v1.75" />
      <path d="M20 15.75v1.75a2.5 2.5 0 0 1-2.5 2.5h-1.75" />
      <path d="M8.25 20H6.5A2.5 2.5 0 0 1 4 17.5v-1.75" />
      <path d="M4 12h16" />
      <path d="M9.5 8.75h5" opacity="0.55" />
    </StrokeIcon>
  );
}

export function DuplicatesIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="8.25" y="8.25" width="11.5" height="11.5" rx="2.5" />
      <path d="M15.75 8.25V6.5A2.5 2.5 0 0 0 13.25 4h-6.5A2.5 2.5 0 0 0 4.25 6.5v6.5a2.5 2.5 0 0 0 2.5 2.5h1.5" />
    </StrokeIcon>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M12 7.5V12l3.1 2" />
    </StrokeIcon>
  );
}

export function CompareIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3.25" y="4.25" width="17.5" height="15.5" rx="2.5" />
      <path d="M12 4.5v15" />
      <path d="M6.5 9h2.25M6.5 12h2.25M6.5 15h1.5" />
      <path d="M15.25 9h2.25M15.25 12h2.25M15.25 15h1.5" />
    </StrokeIcon>
  );
}

export function PairingIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M10.2 13.8a4.25 4.25 0 0 0 6 0l2.8-2.8a4.25 4.25 0 0 0-6-6l-1.2 1.2" />
      <path d="M13.8 10.2a4.25 4.25 0 0 0-6 0L5 13a4.25 4.25 0 0 0 6 6l1.2-1.2" />
    </StrokeIcon>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="10.75" cy="10.75" r="6.75" />
      <path d="m16 16 4.5 4.5" />
    </StrokeIcon>
  );
}

export function PanelLeftIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3.25" y="4.25" width="17.5" height="15.5" rx="2.5" />
      <path d="M9.25 4.5v15" />
    </StrokeIcon>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m6.5 9.25 5.5 5.5 5.5-5.5" />
    </StrokeIcon>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </StrokeIcon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m6 6 12 12M18 6 6 18" />
    </StrokeIcon>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.75v2M12 19.25v2M4.75 12h-2M21.25 12h-2M5.45 5.45l1.4 1.4M17.15 17.15l1.4 1.4M18.55 5.45l-1.4 1.4M6.85 17.15l-1.4 1.4" />
    </StrokeIcon>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M20 14.2A8.25 8.25 0 0 1 9.8 4a8.25 8.25 0 1 0 10.2 10.2Z" />
    </StrokeIcon>
  );
}

export function MenuDotsIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="5" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="19" cy="12" r="1" fill="currentColor" />
    </StrokeIcon>
  );
}

export function LogOutIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9.5 4.25H6.5A2.25 2.25 0 0 0 4.25 6.5v11a2.25 2.25 0 0 0 2.25 2.25h3" />
      <path d="M10 12h9.5M16 8.5l3.5 3.5-3.5 3.5" />
    </StrokeIcon>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M2.75 12S6.1 5.75 12 5.75 21.25 12 21.25 12 17.9 18.25 12 18.25 2.75 12 2.75 12Z" />
      <circle cx="12" cy="12" r="2.75" />
    </StrokeIcon>
  );
}

export function EyeOffIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4.25 4.25l15.5 15.5" />
      <path d="M9.9 6.15A9.6 9.6 0 0 1 12 5.75c5.9 0 9.25 6.25 9.25 6.25a16.6 16.6 0 0 1-2.55 3.45" />
      <path d="M6.35 7.7A16.4 16.4 0 0 0 2.75 12S6.1 18.25 12 18.25c1.2 0 2.3-.25 3.3-.65" />
      <path d="M10.1 10.1a2.75 2.75 0 0 0 3.8 3.8" />
    </StrokeIcon>
  );
}

export function MailIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3.25" y="5.25" width="17.5" height="13.5" rx="2.5" />
      <path d="m4.25 7.25 7.75 5.5 7.75-5.5" />
    </StrokeIcon>
  );
}

export function UserIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M4.75 19.25c.95-3.15 3.6-4.9 7.25-4.9s6.3 1.75 7.25 4.9" />
    </StrokeIcon>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="4.75" y="10.25" width="14.5" height="9.5" rx="2.5" />
      <path d="M8.25 10.25V7.75a3.75 3.75 0 0 1 7.5 0v2.5" />
      <path d="M12 14.25v1.75" />
    </StrokeIcon>
  );
}

export function ShieldIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 3.25 5.25 6v5.4c0 4.15 2.75 7.45 6.75 9.35 4-1.9 6.75-5.2 6.75-9.35V6L12 3.25Z" />
      <path d="m9.1 11.9 2 2 3.8-3.9" />
    </StrokeIcon>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 4.25 3.5 19h17L12 4.25Z" />
      <path d="M12 9.5v4.25M12 16.5h.01" />
    </StrokeIcon>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4.5 12h15M13.5 6l6 6-6 6" />
    </StrokeIcon>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m5 12.5 4.5 4.5L19 6.5" />
    </StrokeIcon>
  );
}

export const NAV_ICONS: Record<NavIconName, (props: IconProps) => ReactNode> = {
  dashboard: DashboardIcon,
  scans: ScansIcon,
  duplicates: DuplicatesIcon,
  history: HistoryIcon,
  compare: CompareIcon,
  pairing: PairingIcon,
};
