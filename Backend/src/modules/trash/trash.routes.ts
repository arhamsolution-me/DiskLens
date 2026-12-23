import { Router } from 'express';
import type { RequestHandler } from 'express';
import { TrashController } from './trash.controller.ts';

export interface TrashRouteMiddleware {
  requireUserAuth: RequestHandler;
  requireAgentAuth: RequestHandler;
}

export function createTrashRouter(
  controller: TrashController,
  middleware: TrashRouteMiddleware,
): Router {
  const router = Router();

  // User routes
  router.post('/duplicates/trash', middleware.requireUserAuth, controller.createRequest);
  router.get('/duplicates/trash', middleware.requireUserAuth, controller.listRequests);

  // Agent routes
  router.get('/agents/trash/next', middleware.requireAgentAuth, controller.claimNext);
  router.post(
    '/agents/trash/:requestId/result',
    middleware.requireAgentAuth,
    controller.reportResult,
  );

  return router;
}
