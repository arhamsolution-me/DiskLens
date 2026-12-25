import { Router } from 'express';
import type { RequestHandler } from 'express';
import { JobController } from './job.controller.ts';

export interface JobRouteMiddleware {
  requireUserAuth: RequestHandler;
  requireAgentAuth: RequestHandler;
}

export function createJobRouter(
  controller: JobController,
  middleware: JobRouteMiddleware
): Router {
  const router = Router();

  // User routes
  router.post('/jobs', middleware.requireUserAuth, controller.createJob);
  router.get('/jobs', middleware.requireUserAuth, controller.listJobs);
  router.delete('/jobs/:jobId', middleware.requireUserAuth, controller.cancelJob);
  router.delete('/jobs/:jobId/delete', middleware.requireUserAuth, controller.deleteJob);

  // Agent routes
  router.get('/agents/jobs/next', middleware.requireAgentAuth, controller.claimNextJob);
  router.get('/agents/jobs/:jobId/status', middleware.requireAgentAuth, controller.getAgentJobStatus);

  return router;
}
