import path from "node:path";
import fs from "node:fs";
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { requireUser } from "../../middleware/user-auth.middleware.ts";
import { createAgentAuthMiddleware } from "./agent-auth.middleware.ts";
import { createAgentController } from "./agent.controller.ts";
import { createAgentService } from "./agent.service.ts";

export type AuthMiddleware = RequestHandler;

interface RateBucket {
  count: number;
  resetAt: number;
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();

  return function rateLimit(req: Request, res: Response, next: NextFunction): void {
    const key = req.ip || "unknown";
    const now = Date.now();
    if (buckets.size > 1000) {
      for (const [bucketKey, bucket] of buckets) {
        if (bucket.resetAt <= now) {
          buckets.delete(bucketKey);
        }
      }
    }
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many requests; please try again later",
        },
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

export function createAgentRouter(options: {
  userAuthMiddleware?: AuthMiddleware;
  service: ReturnType<typeof createAgentService>;
}): Router {
  const router = Router();
  const service = options.service;
  const userAuth = options.userAuthMiddleware ?? requireUser;
  const agentAuth = createAgentAuthMiddleware((token) =>
    service.validateAccessToken(token)
  );
  const controller = createAgentController(service);

  const pairingRateLimit = createRateLimiter(10, 60_000);
  const registerRateLimit = createRateLimiter(10, 60_000);
  const authRateLimit = createRateLimiter(20, 60_000);

  // User-facing agent listing, protected download & pairing code generation
  router.get("/agents", userAuth, controller.listAgents);
  router.get("/agents/download", userAuth, (_req: Request, res: Response) => {
    const zipCandidates = [
      path.resolve(import.meta.dirname, "../../assets/disklens-agent.zip"),
      path.resolve(process.cwd(), "Backend/assets/disklens-agent.zip"),
      path.resolve(process.cwd(), "assets/disklens-agent.zip"),
    ];
    const zipPath = zipCandidates.find((candidate) => fs.existsSync(candidate));
    if (zipPath) {
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="disklens-agent.zip"');
      res.setHeader("X-Content-Type-Options", "nosniff");
      fs.createReadStream(zipPath).pipe(res);
      return;
    }
    const candidates = [
      // module-relative: works no matter which cwd the server was started from
      path.resolve(import.meta.dirname, "../../assets/disklens-agent.exe"),
      path.resolve(process.cwd(), "Backend/assets/disklens-agent.exe"),
      path.resolve(process.cwd(), "assets/disklens-agent.exe"),
    ];
    const filePath = candidates.find((candidate) => fs.existsSync(candidate));
    if (!filePath) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Agent binary not found" } });
      return;
    }
    res.setHeader("Content-Type", "application/x-msdos-program");
    res.setHeader("Content-Disposition", 'attachment; filename="disklens-agent.exe"');
    res.setHeader("X-Content-Type-Options", "nosniff");
    fs.createReadStream(filePath).pipe(res);
  });
  router.post(
    "/pairing-codes",
    userAuth,
    pairingRateLimit,
    controller.createPairingCode
  );

  // Agent registration & credential lifecycle
  router.post("/agents/register", registerRateLimit, controller.registerAgent);
  router.post("/agents/authenticate", authRateLimit, controller.authenticateAgent);
  router.post("/agents/refresh", authRateLimit, controller.refreshAgentToken);

  // Agent heartbeat (requires valid Agent access token)
  router.post("/agents/heartbeat", agentAuth, controller.heartbeat);

  return router;
}

export default createAgentRouter;
