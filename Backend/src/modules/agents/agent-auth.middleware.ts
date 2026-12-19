import type { NextFunction, Request, Response } from "express";
import { AgentServiceError, type StoredDevice } from "./agent.service";

export interface AuthenticatedAgent {
  deviceId: string;
  userId: string;
  installationId: string;
}

export interface AgentAuthenticatedRequest extends Request {
  agent?: AuthenticatedAgent;
}

export type AccessTokenValidator = (rawToken: string) => Promise<StoredDevice>;

export function createAgentAuthMiddleware(validateAccessToken: AccessTokenValidator) {
  return async function requireAgentAuth(
    req: AgentAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({
        error: {
          code: "UNAUTHORIZED",
          message: "Missing or invalid Authorization header",
        },
      });
      return;
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      res.status(401).json({
        error: {
          code: "UNAUTHORIZED",
          message: "Empty bearer token",
        },
      });
      return;
    }

    try {
      const device = await validateAccessToken(token);
      req.agent = {
        deviceId: device.id,
        userId: device.userId,
        installationId: device.installationId,
      };
      next();
    } catch (err) {
      if (err instanceof AgentServiceError) {
        res.status(err.statusCode).json({
          error: {
            code: err.code,
            message: err.message,
          },
        });
        return;
      }
      res.status(500).json({
        error: {
          code: "INTERNAL_ERROR",
          message: "Authentication check failed",
        },
      });
    }
  };
}
