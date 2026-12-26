import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../../config/env.ts";
import type {
  AuthenticateAgentBody,
  AuthenticateAgentResponse,
  CreatePairingCodeResponse,
  HeartbeatBody,
  HeartbeatResponse,
  RefreshAgentTokenBody,
  RegisterAgentBody,
  RegisterAgentResponse,
} from "./agent.schemas.ts";

export type CredentialType = "enrollment" | "access" | "refresh";

export interface StoredDevice {
  id: string;
  userId: string;
  installationId: string;
  deviceName: string;
  osName: string;
  agentVersion: string;
  status: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export interface StoredCredential {
  id: string;
  deviceId: string;
  credentialHash: string;
  credentialType: CredentialType;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface ConsumePairingResult {
  status: "ok" | "invalid" | "consumed" | "expired";
  deviceId?: string;
  userId?: string;
}

export interface AgentRepository {
  insertPairingCode(params: {
    userId: string;
    codeHash: string;
  }): Promise<string>;

  consumePairingCodeAndRegisterDevice(params: {
    codeHash: string;
    installationId: string;
    deviceName: string;
    osName: string;
    agentVersion: string;
  }): Promise<ConsumePairingResult>;

  insertCredential(params: {
    deviceId: string;
    credentialHash: string;
    credentialType: CredentialType;
    expiresAt: string | null;
  }): Promise<void>;

  findCredentialByHash(
    credentialHash: string,
    credentialType: CredentialType
  ): Promise<StoredCredential | null>;

  revokeCredentialById(credentialId: string, revokedAt: string): Promise<boolean>;

  revokeAllDeviceCredentials(deviceId: string, revokedAt: string): Promise<void>;

  listDevicesByUser(userId: string): Promise<StoredDevice[]>;

  findDeviceById(deviceId: string): Promise<StoredDevice | null>;

  updateDeviceHeartbeat(params: {
    deviceId: string;
    status: string;
    lastSeenAt: string;
  }): Promise<boolean>;
}

export class AgentServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const PAIRING_CODE_TTL_MS = 5 * 60 * 1000;
const ENROLLMENT_TOKEN_TTL_MS = 10 * 60 * 1000;
const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function hashSecret(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

// Supabase server clock (from the HTTP Date header) — pairing expiry must be
// checked against the DATABASE clock, and the app server's clock can drift
// (observed 5h skew on one dev machine). No migration needed this way.
async function fetchDatabaseNow(): Promise<Date> {
  const res = await fetch(
    `${env.supabaseUrl}/rest/v1/pairing_codes?select=id&limit=1`,
    {
      headers: {
        apikey: env.supabaseApiKey,
        Authorization: `Bearer ${env.supabaseApiKey}`,
      },
    },
  );
  const dateHeader = res.headers.get("date");
  if (dateHeader) {
    const parsed = new Date(dateHeader);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  throw new Error("Supabase response had no valid Date header");
}

function generatePairingCodeString(length = 6): string {
  const bytes = crypto.randomBytes(length);
  let code = "";
  for (let i = 0; i < length; i++) {
    code += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length];
  }
  return code;
}

function generateRandomToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("hex");
}

export function createSupabaseAgentRepository(supabaseAdmin: SupabaseClient): AgentRepository {
  return {
    async insertPairingCode({ userId, codeHash }) {
      // Expiry is anchored to the Supabase server clock so app/server clock
      // skew can never make a fresh code look already expired.
      let expiresAt: string;
      try {
        const dbNow = await fetchDatabaseNow();
        expiresAt = new Date(dbNow.getTime() + PAIRING_CODE_TTL_MS).toISOString();
      } catch {
        expiresAt = new Date(Date.now() + PAIRING_CODE_TTL_MS).toISOString();
      }
      const { data, error } = await supabaseAdmin
        .from("pairing_codes")
        .insert({
          user_id: userId,
          code_hash: codeHash,
          expires_at: expiresAt,
        })
        .select("expires_at")
        .single();
      if (error || !data?.expires_at) {
        throw new AgentServiceError(500, "DB_ERROR", "Failed to create pairing code");
      }
      return data.expires_at as string;
    },

    async consumePairingCodeAndRegisterDevice({
      codeHash,
      installationId,
      deviceName,
      osName,
      agentVersion,
    }) {
      const { data, error } = await supabaseAdmin.rpc(
        "consume_pairing_code_and_register_device",
        {
          p_code_hash: codeHash,
          p_installation_id: installationId,
          p_device_name: deviceName,
          p_os_name: osName,
          p_agent_version: agentVersion,
        }
      );

      if (error) {
        throw new AgentServiceError(500, "DB_ERROR", "Failed to register device");
      }

      const row = Array.isArray(data) ? data[0] : data;
      if (!row || !row.code_status) {
        return { status: "invalid" };
      }

      return {
        status: row.code_status,
        deviceId: row.device_id ?? undefined,
        userId: row.owner_user_id ?? undefined,
      };
    },

    async insertCredential({ deviceId, credentialHash, credentialType, expiresAt }) {
      const { error } = await supabaseAdmin.from("agent_credentials").insert({
        device_id: deviceId,
        credential_hash: credentialHash,
        credential_type: credentialType,
        expires_at: expiresAt,
      });
      if (error) {
        throw new AgentServiceError(500, "DB_ERROR", "Failed to store credential");
      }
    },

    async findCredentialByHash(credentialHash, credentialType) {
      const { data, error } = await supabaseAdmin
        .from("agent_credentials")
        .select("id, device_id, credential_hash, credential_type, expires_at, revoked_at")
        .eq("credential_hash", credentialHash)
        .eq("credential_type", credentialType)
        .maybeSingle();

      if (error) {
        throw new AgentServiceError(500, "DB_ERROR", "Failed to verify credential");
      }
      if (!data) return null;

      return {
        id: data.id,
        deviceId: data.device_id,
        credentialHash: data.credential_hash,
        credentialType: data.credential_type,
        expiresAt: data.expires_at,
        revokedAt: data.revoked_at,
      };
    },

    async revokeCredentialById(credentialId, revokedAt) {
      const { data, error } = await supabaseAdmin
        .from("agent_credentials")
        .update({ revoked_at: revokedAt })
        .eq("id", credentialId)
        .is("revoked_at", null)
        .select("id")
        .maybeSingle();

      if (error) {
        throw new AgentServiceError(500, "DB_ERROR", "Failed to revoke credential");
      }
      return Boolean(data);
    },

    async revokeAllDeviceCredentials(deviceId, revokedAt) {
      const { error } = await supabaseAdmin
        .from("agent_credentials")
        .update({ revoked_at: revokedAt })
        .eq("device_id", deviceId)
        .is("revoked_at", null);

      if (error) {
        throw new AgentServiceError(500, "DB_ERROR", "Failed to revoke device credentials");
      }
    },

    async listDevicesByUser(userId) {
      const { data, error } = await supabaseAdmin
        .from("devices")
        .select(
          "id, user_id, installation_id, device_name, os_name, agent_version, status, last_seen_at, revoked_at"
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (error) {
        throw new AgentServiceError(500, "DB_ERROR", "Failed to list devices");
      }

      const nowMs = Date.now();
      const staleCutoffMs = nowMs - 2 * 60 * 1000;
      const autoRevokeCutoffMs = nowMs - 24 * 60 * 60 * 1000;
      const autoRevokeIds: string[] = [];
      const resolveStatus = (status: string, lastSeenAt: string | null, revokedAt: string | null) => {
        if (revokedAt) return "offline";
        if (status === "online" || status === "paired") {
          const seenMs = lastSeenAt ? Date.parse(lastSeenAt) : NaN;
          if (!Number.isFinite(seenMs) || seenMs < staleCutoffMs) return "offline";
        }
        return status;
      };

      const mapped = (data ?? []).map((row) => {
        const seenMs = row.last_seen_at ? Date.parse(row.last_seen_at) : NaN;
        let revokedAt = row.revoked_at;
        if (!revokedAt && Number.isFinite(seenMs) && seenMs < autoRevokeCutoffMs) {
          revokedAt = new Date(nowMs).toISOString();
          autoRevokeIds.push(row.id);
        }
        return {
          id: row.id,
          userId: row.user_id,
          installationId: row.installation_id,
          deviceName: row.device_name,
          osName: row.os_name,
          agentVersion: row.agent_version,
          status: resolveStatus(row.status, row.last_seen_at, revokedAt),
          lastSeenAt: row.last_seen_at,
          revokedAt,
        };
      });

      if (autoRevokeIds.length > 0) {
        await supabaseAdmin
          .from("devices")
          .update({ revoked_at: new Date(nowMs).toISOString(), status: "offline" })
          .in("id", autoRevokeIds)
          .is("revoked_at", null);
      }

      return mapped;
    },

    async findDeviceById(deviceId) {
      const { data, error } = await supabaseAdmin
        .from("devices")
        .select(
          "id, user_id, installation_id, device_name, os_name, agent_version, status, last_seen_at, revoked_at"
        )
        .eq("id", deviceId)
        .maybeSingle();

      if (error) {
        throw new AgentServiceError(500, "DB_ERROR", "Failed to query device");
      }
      if (!data) return null;

      return {
        id: data.id,
        userId: data.user_id,
        installationId: data.installation_id,
        deviceName: data.device_name,
        osName: data.os_name,
        agentVersion: data.agent_version,
        status: data.status,
        lastSeenAt: data.last_seen_at,
        revokedAt: data.revoked_at,
      };
    },

    async updateDeviceHeartbeat({ deviceId, status, lastSeenAt }) {
      const { data, error } = await supabaseAdmin
        .from("devices")
        .update({ status, last_seen_at: lastSeenAt })
        .eq("id", deviceId)
        .is("revoked_at", null)
        .select("id")
        .maybeSingle();

      if (error) {
        throw new AgentServiceError(500, "DB_ERROR", "Failed to update heartbeat");
      }
      return Boolean(data);
    },
  };
}

export function createAgentService(repo: AgentRepository) {
  async function issueTokenPair(deviceId: string): Promise<AuthenticateAgentResponse> {
    const accessToken = generateRandomToken(32);
    const refreshToken = generateRandomToken(32);

    const accessExpiresAt = new Date(
      Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000
    ).toISOString();
    const refreshExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString();

    await repo.insertCredential({
      deviceId,
      credentialHash: hashSecret(accessToken),
      credentialType: "access",
      expiresAt: accessExpiresAt,
    });

    await repo.insertCredential({
      deviceId,
      credentialHash: hashSecret(refreshToken),
      credentialType: "refresh",
      expiresAt: refreshExpiresAt,
    });

    return {
      agentId: deviceId,
      accessToken,
      refreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  return {
    async listDevices(userId: string): Promise<StoredDevice[]> {
      if (!userId) {
        throw new AgentServiceError(401, "UNAUTHORIZED", "User authentication required");
      }
      return repo.listDevicesByUser(userId);
    },

    async createPairingCode(userId: string): Promise<CreatePairingCodeResponse> {
      if (!userId) {
        throw new AgentServiceError(401, "UNAUTHORIZED", "User authentication required");
      }

      const code = generatePairingCodeString(6);

      const expiresAt = await repo.insertPairingCode({
        userId,
        codeHash: hashSecret(code),
      });

      return { code, expiresAt };
    },

    async registerAgent(input: RegisterAgentBody): Promise<RegisterAgentResponse> {
      const codeHash = hashSecret(input.pairingCode.toUpperCase());
      const result = await repo.consumePairingCodeAndRegisterDevice({
        codeHash,
        installationId: input.installationId,
        deviceName: input.deviceName,
        osName: input.osName,
        agentVersion: input.agentVersion,
      });

      if (result.status === "invalid") {
        throw new AgentServiceError(401, "INVALID_PAIRING_CODE", "Invalid pairing code");
      }
      if (result.status === "consumed") {
        throw new AgentServiceError(
          409,
          "PAIRING_CODE_USED",
          "Pairing code has already been used"
        );
      }
      if (result.status === "expired") {
        throw new AgentServiceError(401, "PAIRING_CODE_EXPIRED", "Pairing code expired");
      }
      if (!result.deviceId) {
        throw new AgentServiceError(500, "REGISTRATION_FAILED", "Device registration failed");
      }

      const enrollmentToken = generateRandomToken(32);
      const enrollmentExpiresAt = new Date(
        Date.now() + ENROLLMENT_TOKEN_TTL_MS
      ).toISOString();

      await repo.insertCredential({
        deviceId: result.deviceId,
        credentialHash: hashSecret(enrollmentToken),
        credentialType: "enrollment",
        expiresAt: enrollmentExpiresAt,
      });

      return {
        agentId: result.deviceId,
        enrollmentToken,
      };
    },

    async authenticateAgent(
      input: AuthenticateAgentBody
    ): Promise<AuthenticateAgentResponse> {
      const cred = await repo.findCredentialByHash(
        hashSecret(input.enrollmentToken),
        "enrollment"
      );

      if (!cred) {
        throw new AgentServiceError(401, "INVALID_ENROLLMENT_TOKEN", "Invalid enrollment token");
      }
      if (input.agentId && cred.deviceId !== input.agentId) {
        throw new AgentServiceError(403, "DEVICE_MISMATCH", "Enrollment token does not match device");
      }
      if (cred.revokedAt) {
        throw new AgentServiceError(401, "TOKEN_REVOKED", "Enrollment token already used or revoked");
      }
      if (cred.expiresAt && new Date(cred.expiresAt).getTime() <= Date.now()) {
        throw new AgentServiceError(401, "TOKEN_EXPIRED", "Enrollment token expired");
      }

      const device = await repo.findDeviceById(cred.deviceId);
      if (!device || device.revokedAt) {
        throw new AgentServiceError(403, "DEVICE_REVOKED", "Device is revoked or missing");
      }

      // Single-use enrollment token: consume atomically before issuing tokens
      const consumed = await repo.revokeCredentialById(cred.id, new Date().toISOString());
      if (!consumed) {
        throw new AgentServiceError(409, "TOKEN_REUSED", "Enrollment token already consumed");
      }

      return issueTokenPair(device.id);
    },

    async refreshAgentToken(
      input: RefreshAgentTokenBody
    ): Promise<AuthenticateAgentResponse> {
      const cred = await repo.findCredentialByHash(
        hashSecret(input.refreshToken),
        "refresh"
      );

      if (!cred) {
        throw new AgentServiceError(401, "INVALID_REFRESH_TOKEN", "Invalid refresh token");
      }

      const nowIso = new Date().toISOString();

      // Reuse detection: if a revoked refresh token is presented, revoke all active credentials for that device
      if (cred.revokedAt) {
        await repo.revokeAllDeviceCredentials(cred.deviceId, nowIso);
        throw new AgentServiceError(401, "REFRESH_TOKEN_REUSED", "Refresh token was revoked");
      }

      if (cred.expiresAt && new Date(cred.expiresAt).getTime() <= Date.now()) {
        throw new AgentServiceError(401, "REFRESH_TOKEN_EXPIRED", "Refresh token expired");
      }

      const device = await repo.findDeviceById(cred.deviceId);
      if (!device || device.revokedAt) {
        throw new AgentServiceError(403, "DEVICE_REVOKED", "Device is revoked or missing");
      }

      const rotated = await repo.revokeCredentialById(cred.id, nowIso);
      if (!rotated) {
        await repo.revokeAllDeviceCredentials(cred.deviceId, nowIso);
        throw new AgentServiceError(409, "REFRESH_TOKEN_REUSED", "Refresh token already rotated");
      }

      return issueTokenPair(device.id);
    },

    async validateAccessToken(rawToken: string): Promise<StoredDevice> {
      if (!rawToken) {
        throw new AgentServiceError(401, "MISSING_TOKEN", "Agent access token required");
      }

      const cred = await repo.findCredentialByHash(hashSecret(rawToken), "access");
      if (!cred || cred.revokedAt) {
        throw new AgentServiceError(401, "INVALID_TOKEN", "Invalid or revoked access token");
      }
      if (cred.expiresAt && new Date(cred.expiresAt).getTime() <= Date.now()) {
        throw new AgentServiceError(401, "TOKEN_EXPIRED", "Access token expired");
      }

      const device = await repo.findDeviceById(cred.deviceId);
      if (!device || device.revokedAt) {
        throw new AgentServiceError(403, "DEVICE_REVOKED", "Device is revoked or missing");
      }

      return device;
    },

    async recordHeartbeat(
      authenticatedDeviceId: string,
      input: HeartbeatBody
    ): Promise<HeartbeatResponse> {
      if (input.agentId !== authenticatedDeviceId) {
        throw new AgentServiceError(
          403,
          "FORBIDDEN_DEVICE",
          "Authenticated agent cannot update another device"
        );
      }

      const lastSeenAt = new Date().toISOString();
      const updated = await repo.updateDeviceHeartbeat({
        deviceId: authenticatedDeviceId,
        status: input.status,
        lastSeenAt,
      });

      if (!updated) {
        throw new AgentServiceError(404, "DEVICE_NOT_FOUND", "Device not found or revoked");
      }

      return {
        ok: true,
        agentId: authenticatedDeviceId,
        status: input.status,
        lastSeenAt,
      };
    },
  };
}
