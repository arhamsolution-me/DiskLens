import { Router } from 'express';
import type { RequestHandler } from 'express';
import { ResultController } from './result.controller.ts';

export interface ResultRouteMiddleware {
  requireUserAuth: RequestHandler;
  requireAgentAuth: RequestHandler;
}

export function createResultRouter(
  controller: ResultController,
  middleware: ResultRouteMiddleware,
): Router {
  const router = Router();

  // Agent reporting routes
  router.post(
    '/jobs/:jobId/progress',
    middleware.requireAgentAuth,
    controller.reportProgress,
  );
  router.post(
    '/jobs/:jobId/results',
    middleware.requireAgentAuth,
    controller.reportResults,
  );
  router.post(
    '/jobs/:jobId/error',
    middleware.requireAgentAuth,
    controller.reportError,
  );

  // User result retrieval route
  router.get(
    '/jobs/:jobId/results',
    middleware.requireUserAuth,
    controller.getJobResults,
  );

  return router;
}
