import { Router, type NextFunction, type Request, type Response } from "express";
import { supabaseAdmin } from "../../config/supabase";
import { requireUserAuth } from "../../middleware/user-auth.middleware";
import { createAgentAuthMiddleware } from "./agent-auth.middleware";
import { createAgentController } from "./agent.controller";
import {
  createAgentService,
  createSupabaseAgentRepository,
} from "./agent.service";

export type AuthMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction
) => void | Promise<void>;

interface RateBucket {
  count: number;
  resetAt: number;
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();

  return function rateLimit(req: Request, res: Response, next: NextFunction): void {
    const key = req.ip || "unknown";
    const now = Date.now();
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

export function createAgentRouter(options?: {
  userAuthMiddleware?: AuthMiddleware;
  service?: ReturnType<typeof createAgentService>;
}): Router {
  const router = Router();
  const service =
    options?.service ??
    createAgentService(createSupabaseAgentRepository(supabaseAdmin));
  const userAuth = options?.userAuthMiddleware ?? requireUserAuth;
  const agentAuth = createAgentAuthMiddleware((token) =>
    service.validateAccessToken(token)
  );
  const controller = createAgentController(service);

  const pairingRateLimit = createRateLimiter(10, 60_000);
  const registerRateLimit = createRateLimiter(10, 60_000);
  const authRateLimit = createRateLimiter(20, 60_000);

  // User-facing pairing code generation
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
