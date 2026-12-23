import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  agentTrashResultSchema,
  createTrashRequestSchema,
  listTrashQuerySchema,
  trashRequestIdParamSchema,
} from './trash.schemas.ts';
import { TrashService, TrashServiceError } from './trash.service.ts';

export class TrashController {
  private readonly service: TrashService;

  constructor(service: TrashService) {
    this.service = service;
  }

  createRequest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User authentication required' } });
        return;
      }
      const input = createTrashRequestSchema.parse(req.body);
      const request = await this.service.createTrashRequest(userId, input);
      res.status(201).json({ request });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  listRequests = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User authentication required' } });
        return;
      }
      const query = listTrashQuerySchema.parse(req.query);
      const data = await this.service.listTrashRequests(userId, query);
      res.status(200).json(data);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  claimNext = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deviceId = req.agent?.deviceId;
      if (!deviceId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Agent authentication required' } });
        return;
      }
      const payload = await this.service.claimNextTrashRequest(deviceId);
      if (!payload) {
        res.status(204).send();
        return;
      }
      res.status(200).json(payload);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  reportResult = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deviceId = req.agent?.deviceId;
      if (!deviceId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Agent authentication required' } });
        return;
      }
      const { requestId } = trashRequestIdParamSchema.parse(req.params);
      const input = agentTrashResultSchema.parse(req.body);
      const request = await this.service.reportTrashResult(deviceId, requestId, input);
      res.status(200).json({ request });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  private handleError(err: unknown, res: Response, next: NextFunction): void {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: err.issues[0]?.message ?? 'Invalid request',
        },
      });
      return;
    }
    if (err instanceof TrashServiceError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
        },
      });
      return;
    }
    next(err);
  }
}
