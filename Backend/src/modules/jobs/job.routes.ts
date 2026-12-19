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

  // Agent route
  router.get('/agents/jobs/next', middleware.requireAgentAuth, controller.claimNextJob);

  return router;
}
