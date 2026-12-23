import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { logSecurityEvent } from '../../middleware/security-logger.ts';

interface PairingRecord {
  codeHash: string;
  userId: string;
  installationId: string;
  expiresAt: number;
  used: boolean;
  attempts: number;
}

const activeCodesByUser = new Map<string, PairingRecord>();
const rateLimitByUser = new Map<string, { count: number; resetAt: number }>();

const CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 5;

function hashCode(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

export function createPairingRouter(requireUserAuth: RequestHandler) {
  const router = Router();

  // Generate 8-digit one-time pairing code (only for registered, unpaired agent)
  router.post('/agents/pairing-code', requireUserAuth, (req, res) => {
    const userId = (req as unknown as { user?: { id: string } }).user?.id || 'unknown';
    const { installationId, agentRegistered, agentRunning, agentPaired } = req.body || {};

    // Rate limit check
    const now = Date.now();
    const rl = rateLimitByUser.get(userId);
    if (rl && now < rl.resetAt && rl.count >= RATE_LIMIT_MAX) {
      logSecurityEvent({
        eventType: 'pairing_code_refused',
        userOrDeviceRef: userId,
        result: 'refused',
        detail: 'rate_limit_exceeded',
      });
      res.status(429).json({ error: 'Too many pairing code requests. Try again later.' });
      return;
    }
    rateLimitByUser.set(userId, {
      count: rl && now < rl.resetAt ? rl.count + 1 : 1,
      resetAt: rl && now < rl.resetAt ? rl.resetAt : now + RATE_LIMIT_WINDOW_MS,
    });

    // Require deployed, registered, running, unpaired agent
    if (!installationId || !agentRegistered || !agentRunning || agentPaired) {
      logSecurityEvent({
        eventType: 'pairing_code_refused',
        userOrDeviceRef: userId,
        result: 'refused',
        detail: 'agent_not_ready_or_already_paired',
      });
      res.status(400).json({
        error: 'Pairing code requires a registered, running, unpaired local agent.',
      });
      return;
    }

    // Generate 8-digit code, invalidate any previous active code for this account
    const code = String(crypto.randomInt(10000000, 99999999));
    activeCodesByUser.set(userId, {
      codeHash: hashCode(code),
      userId,
      installationId: String(installationId),
      expiresAt: now + CODE_TTL_MS,
      used: false,
      attempts: 0,
    });

    logSecurityEvent({
      eventType: 'pairing_code_generated',
      userOrDeviceRef: userId,
      result: 'success',
    });

    res.status(201).json({
      code,
      installationId,
      expiresInSeconds: 300,
    });
  });

  // Validate 8-digit pairing code from local agent
  router.post('/agents/pair', (req, res) => {
    const { code, installationId } = req.body || {};
    if (!code || !installationId) {
      res.status(400).json({ error: 'code and installationId are required' });
      return;
    }

    const now = Date.now();
    const incomingHash = hashCode(String(code));

    for (const [userId, record] of activeCodesByUser.entries()) {
      if (record.installationId !== String(installationId)) continue;

      if (record.used || now > record.expiresAt) {
        activeCodesByUser.delete(userId);
        logSecurityEvent({
          eventType: 'pairing_attempt',
          userOrDeviceRef: String(installationId),
          result: 'failure',
          detail: 'code_expired_or_used',
        });
        res.status(400).json({ error: 'Pairing code expired or already used' });
        return;
      }

      if (record.codeHash !== incomingHash) {
        record.attempts += 1;
        if (record.attempts >= MAX_ATTEMPTS) {
          activeCodesByUser.delete(userId);
        }
        logSecurityEvent({
          eventType: 'pairing_attempt',
          userOrDeviceRef: String(installationId),
          result: 'failure',
          detail: 'invalid_code',
        });
        res.status(401).json({ error: 'Invalid pairing code' });
        return;
      }

      record.used = true;
      activeCodesByUser.delete(userId);
      logSecurityEvent({
        eventType: 'pairing_attempt',
        userOrDeviceRef: userId,
        result: 'success',
        detail: `awaiting_local_approval:${installationId}`,
      });

      res.status(200).json({
        status: 'pending_local_approval',
        accountId: userId,
        installationId,
      });
      return;
    }

    res.status(404).json({ error: 'No active pairing session found for this installation' });
  });

  return router;
}
