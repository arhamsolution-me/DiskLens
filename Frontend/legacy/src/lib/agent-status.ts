import type { AgentDevice } from '../types/api';

export type AgentConnectivity = 'online' | 'offline' | 'none';

export interface AgentStatusSummary {
  connectivity: AgentConnectivity;
  label: string;
  detail: string;
  deviceCount: number;
  onlineCount: number;
}

function isActiveDevice(device: AgentDevice): boolean {
  return !device.revokedAt && device.status !== 'revoked';
}

/**
 * Derives the topbar agent pill state from GET /api/agents.
 * A device counts as online only while its status is "online" (Agent heartbeat).
 */
export function summarizeAgentDevices(devices: AgentDevice[]): AgentStatusSummary {
  const activeDevices = devices.filter(isActiveDevice);
  const onlineDevices = activeDevices.filter((device) => device.status === 'online');

  if (onlineDevices.length > 0) {
    const primary = onlineDevices[0];
    const detail =
      onlineDevices.length === 1
        ? `${primary.deviceName} is connected and ready for scans.`
        : `${primary.deviceName} and ${onlineDevices.length - 1} more device(s) are online.`;

    return {
      connectivity: 'online',
      label: 'Agent online',
      detail,
      deviceCount: activeDevices.length,
      onlineCount: onlineDevices.length,
    };
  }

  if (activeDevices.length > 0) {
    const primary = activeDevices[0];
    return {
      connectivity: 'offline',
      label: 'Agent offline',
      detail:
        activeDevices.length === 1
          ? `${primary.deviceName} has not sent a recent heartbeat.`
          : 'None of your paired agents are sending heartbeats.',
      deviceCount: activeDevices.length,
      onlineCount: 0,
    };
  }

  return {
    connectivity: 'none',
    label: 'No agent paired',
    detail: 'Set up the Local Agent to run scans on this computer.',
    deviceCount: 0,
    onlineCount: 0,
  };
}

/** Small relative-time helper for device rows and pairing status. */
export function formatLastSeen(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return 'Never seen';
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return 'Unknown';

  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 10) return 'Just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
