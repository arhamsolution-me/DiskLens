import { trackUpload } from './upload-progress.ts';
import { orderedFallback } from './bulk.ts';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  errorReportSchema,
  getJobResultsQuerySchema,
  jobIdParamSchema,
  progressReportSchema,
  resultsReportSchema,
} from './result.schemas.ts';
import { ResultService, ResultServiceError } from './result.service.ts';

export class ResultController {
  private readonly resultService: ResultService;

  constructor(resultService: ResultService) {
    this.resultService = resultService;
  }

  reportProgress = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const deviceId = req.agent?.deviceId;
      if (!deviceId) {
        res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Agent authentication required',
          },
        });
        return;
      }

      const { jobId } = jobIdParamSchema.parse(req.params);
      const input = progressReportSchema.parse(req.body);
      const result = await this.resultService.reportProgress(deviceId, jobId, input);
      trackUpload(jobId, input);
      res.status(200).json(result);
    } catch (err) {
      console.error('[reportProgress] failed:', err instanceof Error ? err.message : err);
      this.handleError(err, res, next);
    }
  };

  reportResults = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const deviceId = req.agent?.deviceId;
      if (!deviceId) {
        res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Agent authentication required',
          },
        });
        return;
      }

      const { jobId } = jobIdParamSchema.parse(req.params);
      const input = resultsReportSchema.parse(req.body);
      const result = await orderedFallback(jobId, () => this.resultService.reportResults(deviceId, jobId, input));
      res.status(200).json(result);
    } catch (err) {
      console.error('[reportResults] failed:', err instanceof Error ? err.message : err);
      this.handleError(err, res, next);
    }
  };

  reportError = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const deviceId = req.agent?.deviceId;
      if (!deviceId) {
        res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Agent authentication required',
          },
        });
        return;
      }

      const { jobId } = jobIdParamSchema.parse(req.params);
      const input = errorReportSchema.parse(req.body);
      const result = await this.resultService.reportError(deviceId, jobId, input);
      res.status(200).json(result);
    } catch (err) {
      console.error('[reportError] failed:', err instanceof Error ? err.message : err);
      this.handleError(err, res, next);
    }
  };

  getJobResults = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'User authentication required',
          },
        });
        return;
      }

      const { jobId } = jobIdParamSchema.parse(req.params);
      const query = getJobResultsQuerySchema.parse(req.query);
      if (query.dashboard) {
        const chunk = await this.resultService.dashboardChunk(userId, jobId, query.cursor);
        if (chunk) {
          res.set('Cache-Control', 'private, no-store').json(chunk);
          return;
        }
      }
      const result = await this.resultService.getJobResults(userId, jobId, query);
      res.status(200).json(result);
    } catch (err) {
      console.error('[getJobResults] failed:', err instanceof Error ? err.message : err);
      this.handleError(err, res, next);
    }
  };

  private handleError(err: unknown, res: Response, next: NextFunction): void {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: err.issues[0]?.message ?? 'Invalid request',
          details: err.issues.map((issue) => ({
            path: issue.path.map(String).join('.'),
            message: issue.message,
          })),
        },
      });
      return;
    }

    if (err instanceof ResultServiceError) {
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
