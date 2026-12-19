// Request & response schemas and validation for Developer 2 (agents & pairing)

export interface RegisterAgentBody {
  deviceName: string;
  osName: string;
  installationId: string;
  agentVersion: string;
  pairingCode: string;
}

export interface AuthenticateAgentBody {
  enrollmentToken: string;
  agentId?: string;
}

export interface RefreshAgentTokenBody {
  refreshToken: string;
}

export interface HeartbeatBody {
  agentId: string;
  status: string;
}

export interface CreatePairingCodeResponse {
  code: string;
  expiresAt: string;
}

export interface RegisterAgentResponse {
  agentId: string;
  enrollmentToken: string;
}

export interface AuthenticateAgentResponse {
  agentId: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface HeartbeatResponse {
  ok: true;
  agentId: string;
  status: string;
  lastSeenAt: string;
}

export interface ValidationResult<T> {
  ok: true;
  data: T;
}

export interface ValidationError {
  ok: false;
  message: string;
}

export type SchemaParseResult<T> = ValidationResult<T> | ValidationError;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(
  obj: Record<string, unknown>,
  key: string,
  maxLen: number
): string | null {
  const val = obj[key];
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return null;
  if (/[\r\n]/.test(trimmed)) return null;
  return trimmed;
}

export function validateRegisterAgentBody(
  body: unknown
): SchemaParseResult<RegisterAgentBody> {
  if (!isRecord(body)) {
    return { ok: false, message: "Request body must be a JSON object" };
  }

  const deviceName = readNonEmptyString(body, "deviceName", 128);
  const osName = readNonEmptyString(body, "osName", 64);
  const installationId = readNonEmptyString(body, "installationId", 128);
  const agentVersion = readNonEmptyString(body, "agentVersion", 32);
  const pairingCode = readNonEmptyString(body, "pairingCode", 16);

  if (!deviceName || !osName || !installationId || !agentVersion || !pairingCode) {
    return {
      ok: false,
      message:
        "deviceName, osName, installationId, agentVersion, and pairingCode are required",
    };
  }

  if (!/^[A-Za-z0-9_-]{4,16}$/.test(pairingCode)) {
    return { ok: false, message: "Invalid pairingCode format" };
  }

  return {
    ok: true,
    data: {
      deviceName,
      osName,
      installationId,
      agentVersion,
      pairingCode: pairingCode.toUpperCase(),
    },
  };
}

export function validateAuthenticateAgentBody(
  body: unknown
): SchemaParseResult<AuthenticateAgentBody> {
  if (!isRecord(body)) {
    return { ok: false, message: "Request body must be a JSON object" };
  }

  const enrollmentToken = readNonEmptyString(body, "enrollmentToken", 256);
  if (!enrollmentToken) {
    return { ok: false, message: "enrollmentToken is required" };
  }

  const rawAgentId = body.agentId;
  let agentId: string | undefined;
  if (rawAgentId !== undefined) {
    const parsed = readNonEmptyString(body, "agentId", 128);
    if (!parsed) {
      return { ok: false, message: "agentId must be a non-empty string" };
    }
    agentId = parsed;
  }

  return {
    ok: true,
    data: { enrollmentToken, agentId },
  };
}

export function validateRefreshAgentTokenBody(
  body: unknown
): SchemaParseResult<RefreshAgentTokenBody> {
  if (!isRecord(body)) {
    return { ok: false, message: "Request body must be a JSON object" };
  }

  const refreshToken = readNonEmptyString(body, "refreshToken", 256);
  if (!refreshToken) {
    return { ok: false, message: "refreshToken is required" };
  }

  return {
    ok: true,
    data: { refreshToken },
  };
}

export function validateHeartbeatBody(
  body: unknown
): SchemaParseResult<HeartbeatBody> {
  if (!isRecord(body)) {
    return { ok: false, message: "Request body must be a JSON object" };
  }

  const agentId = readNonEmptyString(body, "agentId", 128);
  const status = readNonEmptyString(body, "status", 32);

  if (!agentId || !status) {
    return { ok: false, message: "agentId and status are required" };
  }

  if (status !== "online" && status !== "offline") {
    return { ok: false, message: "status must be 'online' or 'offline'" };
  }

  return {
    ok: true,
    data: { agentId, status },
  };
}
