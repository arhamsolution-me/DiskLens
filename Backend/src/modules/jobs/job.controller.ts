import { uploadFor } from '../results/upload-progress.ts';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import {
  createJobSchema,
  listJobsQuerySchema,
} from './job.schemas.ts';
import { JobService, JobServiceError } from './job.service.ts';

export interface AuthenticatedAgentRequest extends Request {
  agent?: { deviceId: string };
}

export class JobController {
  private readonly jobService: JobService;

  constructor(jobService: JobService) {
    this.jobService = jobService;
  }

  createJob = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User authentication required' } });
        return;
      }

      const input = createJobSchema.parse(req.body);
      const job = await this.jobService.createJob(userId, input);
      res.status(201).json({ job });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  listJobs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User authentication required' } });
        return;
      }

      const query = listJobsQuerySchema.parse(req.query);
      const result = await this.jobService.listJobs(userId, query);
      for (const job of result.jobs) {
        if (job.status === 'running') Object.assign(job, { upload: uploadFor(job.id) });
      }
      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  cancelJob = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User authentication required' } });
        return;
      }
      const jobId = String(req.params.jobId || '');
      const job = await this.jobService.cancelJob(userId, jobId);
      res.status(200).json({ job });
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  deleteJob = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User authentication required' } });
        return;
      }
      const jobId = String(req.params.jobId || '');
      const result = await this.jobService.deleteJob(userId, jobId);
      res.status(200).json(result);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  claimNextJob = async (
    req: AuthenticatedAgentRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const deviceId = req.agent?.deviceId;
      if (!deviceId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Agent authentication required' } });
        return;
      }

      const payload = await this.jobService.claimNextJob(deviceId);
      if (!payload) {
        res.status(204).send();
        return;
      }

      res.status(200).json(payload);
    } catch (err) {
      this.handleError(err, res, next);
    }
  };

  getAgentJobStatus = async (
    req: AuthenticatedAgentRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const deviceId = req.agent?.deviceId;
      if (!deviceId) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Agent authentication required' } });
        return;
      }
      const jobId = String(req.params.jobId || '');
      const status = await this.jobService.getAgentJobStatus(deviceId, jobId);
      res.status(200).json(status);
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
          details: err.issues.map((issue) => ({
            path: issue.path.map(String).join('.'),
            message: issue.message,
          })),
        },
      });
      return;
    }

    if (err instanceof JobServiceError) {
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
