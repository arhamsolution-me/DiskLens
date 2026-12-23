import type { Request, Response } from "express";
import {
  validateAuthenticateAgentBody,
  validateHeartbeatBody,
  validateRefreshAgentTokenBody,
  validateRegisterAgentBody,
} from "./agent.schemas.ts";
import { AgentServiceError, type createAgentService } from "./agent.service.ts";

type AgentService = ReturnType<typeof createAgentService>;

function sendErrorResponse(res: Response, err: unknown): void {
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
      message: "An unexpected error occurred",
    },
  });
}

export function createAgentController(service: AgentService) {
  return {
    async createPairingCode(req: Request, res: Response): Promise<void> {
      try {
        const userId = req.auth?.userId;
        if (!userId) {
          res.status(401).json({
            error: { code: "UNAUTHORIZED", message: "User authentication required" },
          });
          return;
        }

        const result = await service.createPairingCode(userId);
        res.status(201).json(result);
      } catch (err) {
        sendErrorResponse(res, err);
      }
    },

    async listAgents(req: Request, res: Response): Promise<void> {
      try {
        const userId = req.auth?.userId;
        if (!userId) {
          res.status(401).json({
            error: { code: "UNAUTHORIZED", message: "User authentication required" },
          });
          return;
        }

        const devices = await service.listDevices(userId);
        res.status(200).json({ devices });
      } catch (err) {
        sendErrorResponse(res, err);
      }
    },

    async registerAgent(req: Request, res: Response): Promise<void> {
      const parsed = validateRegisterAgentBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          error: { code: "VALIDATION_ERROR", message: parsed.message },
        });
        return;
      }

      try {
        const result = await service.registerAgent(parsed.data);
        res.status(201).json(result);
      } catch (err) {
        sendErrorResponse(res, err);
      }
    },

    async authenticateAgent(req: Request, res: Response): Promise<void> {
      const parsed = validateAuthenticateAgentBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          error: { code: "VALIDATION_ERROR", message: parsed.message },
        });
        return;
      }

      try {
        const result = await service.authenticateAgent(parsed.data);
        res.status(200).json(result);
      } catch (err) {
        sendErrorResponse(res, err);
      }
    },

    async refreshAgentToken(req: Request, res: Response): Promise<void> {
      const parsed = validateRefreshAgentTokenBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          error: { code: "VALIDATION_ERROR", message: parsed.message },
        });
        return;
      }

      try {
        const result = await service.refreshAgentToken(parsed.data);
        res.status(200).json(result);
      } catch (err) {
        sendErrorResponse(res, err);
      }
    },

    async heartbeat(req: Request, res: Response): Promise<void> {
      const deviceId = req.agent?.deviceId;
      if (!deviceId) {
        res.status(401).json({
          error: { code: "UNAUTHORIZED", message: "Agent authentication required" },
        });
        return;
      }

      const parsed = validateHeartbeatBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({
          error: { code: "VALIDATION_ERROR", message: parsed.message },
        });
        return;
      }

      try {
        const result = await service.recordHeartbeat(deviceId, parsed.data);
        res.status(200).json(result);
      } catch (err) {
        sendErrorResponse(res, err);
      }
    },
  };
}
