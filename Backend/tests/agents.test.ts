import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import type { Request, Response } from "express";
import { createAgentAuthMiddleware } from "../src/modules/agents/agent-auth.middleware.ts";
import { createAgentController } from "../src/modules/agents/agent.controller.ts";
import {
  validateAuthenticateAgentBody,
  validateHeartbeatBody,
  validateRefreshAgentTokenBody,
  validateRegisterAgentBody,
} from "../src/modules/agents/agent.schemas.ts";
import {
  AgentServiceError,
  createAgentService,
  type AgentRepository,
  type StoredCredential,
  type StoredDevice,
} from "../src/modules/agents/agent.service.ts";

interface InMemoryPairingCode {
  id: string;
  userId: string;
  codeHash: string;
  expiresAt: string;
  consumedAt: string | null;
}

function createMockRepository(): AgentRepository & {
  pairingCodes: InMemoryPairingCode[];
  devices: StoredDevice[];
  credentials: StoredCredential[];
} {
  const pairingCodes: InMemoryPairingCode[] = [];
  const devices: StoredDevice[] = [];
  const credentials: StoredCredential[] = [];

  return {
    pairingCodes,
    devices,
    credentials,

    async insertPairingCode({ userId, codeHash, expiresAt }) {
      pairingCodes.push({
        id: crypto.randomUUID(),
        userId,
        codeHash,
        expiresAt,
        consumedAt: null,
      });
    },

    async consumePairingCodeAndRegisterDevice({
      codeHash,
      installationId,
      deviceName,
      osName,
      agentVersion,
    }) {
      const code = [...pairingCodes]
        .reverse()
        .find((entry) => entry.codeHash === codeHash);

      if (!code) return { status: "invalid" };
      if (code.consumedAt) return { status: "consumed" };
      if (new Date(code.expiresAt).getTime() <= Date.now()) {
        return { status: "expired" };
      }

      code.consumedAt = new Date().toISOString();

      let device = devices.find((d) => d.installationId === installationId);
      if (device) {
        device.userId = code.userId;
        device.deviceName = deviceName;
        device.osName = osName;
        device.agentVersion = agentVersion;
        device.status = "registered";
        device.revokedAt = null;
        device.lastSeenAt = new Date().toISOString();
      } else {
        device = {
          id: crypto.randomUUID(),
          userId: code.userId,
          installationId,
          deviceName,
          osName,
          agentVersion,
          status: "registered",
          lastSeenAt: new Date().toISOString(),
          revokedAt: null,
        };
        devices.push(device);
      }

      return { status: "ok", deviceId: device.id, userId: code.userId };
    },

    async insertCredential({ deviceId, credentialHash, credentialType, expiresAt }) {
      credentials.push({
        id: crypto.randomUUID(),
        deviceId,
        credentialHash,
        credentialType,
        expiresAt,
        revokedAt: null,
      });
    },

    async findCredentialByHash(credentialHash, credentialType) {
      return (
        credentials.find(
          (c) =>
            c.credentialHash === credentialHash &&
            c.credentialType === credentialType
        ) ?? null
      );
    },

    async revokeCredentialById(credentialId, revokedAt) {
      const cred = credentials.find(
        (c) => c.id === credentialId && c.revokedAt === null
      );
      if (!cred) return false;
      cred.revokedAt = revokedAt;
      return true;
    },

    async revokeAllDeviceCredentials(deviceId, revokedAt) {
      for (const cred of credentials) {
        if (cred.deviceId === deviceId && cred.revokedAt === null) {
          cred.revokedAt = revokedAt;
        }
      }
    },

    async findDeviceById(deviceId) {
      return devices.find((d) => d.id === deviceId) ?? null;
    },

    async updateDeviceHeartbeat({ deviceId, status, lastSeenAt }) {
      const device = devices.find(
        (d) => d.id === deviceId && d.revokedAt === null
      );
      if (!device) return false;
      device.status = status;
      device.lastSeenAt = lastSeenAt;
      return true;
    },
  };
}

test("schema validators reject invalid payloads and normalize valid ones", () => {
  const badReg = validateRegisterAgentBody({ deviceName: "pc" });
  assert.equal(badReg.ok, false);

  const goodReg = validateRegisterAgentBody({
    deviceName: "workstation",
    osName: "Linux",
    installationId: "inst-123",
    agentVersion: "1.0.0",
    pairingCode: "ab12cd",
  });
  assert.equal(goodReg.ok, true);
  if (goodReg.ok) {
    assert.equal(goodReg.data.pairingCode, "AB12CD");
  }

  assert.equal(validateAuthenticateAgentBody({}).ok, false);
  assert.equal(validateRefreshAgentTokenBody({}).ok, false);
  assert.equal(
    validateHeartbeatBody({ agentId: "dev-1", status: "bad" }).ok,
    false
  );
  assert.equal(
    validateHeartbeatBody({ agentId: "dev-1", status: "online" }).ok,
    true
  );
});

test("pairing code -> register -> authenticate -> refresh -> heartbeat lifecycle", async () => {
  const repo = createMockRepository();
  const service = createAgentService(repo);
  const userId = "user-111";

  // 1. User generates pairing code (only hash is stored)
  const pairing = await service.createPairingCode(userId);
  assert.equal(pairing.code.length, 6);
  assert.notEqual(repo.pairingCodes[0].codeHash, pairing.code);

  // 2. Agent registers once with pairing code
  const reg = await service.registerAgent({
    deviceName: "ubuntu-box",
    osName: "Linux",
    installationId: "install-abc",
    agentVersion: "1.0.0",
    pairingCode: pairing.code,
  });
  assert.ok(reg.agentId);
  assert.ok(reg.enrollmentToken);

  // 3. Reusing the same pairing code must fail with 409
  await assert.rejects(
    () =>
      service.registerAgent({
        deviceName: "ubuntu-box-2",
        osName: "Linux",
        installationId: "install-def",
        agentVersion: "1.0.0",
        pairingCode: pairing.code,
      }),
    (err: unknown) =>
      err instanceof AgentServiceError && err.statusCode === 409
  );

  // 4. Exchange enrollment token for access + refresh tokens
  const auth = await service.authenticateAgent({
    enrollmentToken: reg.enrollmentToken,
    agentId: reg.agentId,
  });
  assert.equal(auth.agentId, reg.agentId);
  assert.ok(auth.accessToken);
  assert.ok(auth.refreshToken);

  // Enrollment token cannot be reused
  await assert.rejects(
    () => service.authenticateAgent({ enrollmentToken: reg.enrollmentToken }),
    (err: unknown) =>
      err instanceof AgentServiceError && err.statusCode === 401
  );

  // 5. Heartbeat succeeds for owning device and fails for another device ID
  const hb = await service.recordHeartbeat(reg.agentId, {
    agentId: reg.agentId,
    status: "online",
  });
  assert.equal(hb.ok, true);
  assert.equal(hb.status, "online");

  await assert.rejects(
    () =>
      service.recordHeartbeat(reg.agentId, {
        agentId: "other-device-id",
        status: "online",
      }),
    (err: unknown) =>
      err instanceof AgentServiceError && err.statusCode === 403
  );

  // 6. Refresh rotates tokens and detects reuse
  const refreshed = await service.refreshAgentToken({
    refreshToken: auth.refreshToken,
  });
  assert.notEqual(refreshed.accessToken, auth.accessToken);
  assert.notEqual(refreshed.refreshToken, auth.refreshToken);

  // Presenting old refresh token triggers reuse detection and revokes active credentials
  await assert.rejects(
    () => service.refreshAgentToken({ refreshToken: auth.refreshToken }),
    (err: unknown) =>
      err instanceof AgentServiceError && err.statusCode === 401
  );

  await assert.rejects(
    () => service.validateAccessToken(refreshed.accessToken),
    (err: unknown) =>
      err instanceof AgentServiceError && err.statusCode === 401
  );
});

test("expired pairing code is rejected", async () => {
  const repo = createMockRepository();
  const service = createAgentService(repo);
  const pairing = await service.createPairingCode("user-222");
  repo.pairingCodes[0].expiresAt = new Date(Date.now() - 10_000).toISOString();

  await assert.rejects(
    () =>
      service.registerAgent({
        deviceName: "laptop",
        osName: "Linux",
        installationId: "install-exp",
        agentVersion: "1.0.0",
        pairingCode: pairing.code,
      }),
    (err: unknown) =>
      err instanceof AgentServiceError && err.statusCode === 401
  );
});

test("agent auth middleware & controller map HTTP statuses properly", async () => {
  const repo = createMockRepository();
  const service = createAgentService(repo);
  const middleware = createAgentAuthMiddleware((t) =>
    service.validateAccessToken(t)
  );
  const controller = createAgentController(service);

  // Missing Authorization header -> 401
  let statusCode = 0;
  let body: unknown = null;
  await middleware(
    { headers: {} } as unknown as Request,
    {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
      },
    } as unknown as Response,
    () => {
      throw new Error("next should not be called");
    }
  );
  assert.equal(statusCode, 401);
  assert.ok(body);

  // Invalid registration body -> 400
  let regStatus = 0;
  await controller.registerAgent(
    { body: { deviceName: "" } } as unknown as Request,
    {
      status(code: number) {
        regStatus = code;
        return this;
      },
      json() {},
    } as unknown as Response
  );
  assert.equal(regStatus, 400);
});
