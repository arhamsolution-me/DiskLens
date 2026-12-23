import express from 'express';
import { supabaseAdmin } from './config/supabase.ts';
import { errorHandler, notFoundHandler } from './middleware/error-handler.ts';
import { attachCorrelationId } from './middleware/security-logger.ts';
import { requireUser } from './middleware/user-auth.middleware.ts';
import { createAgentRouter } from './modules/agents/agent.routes.ts';
import { createPairingRouter } from './modules/agents/pairing.routes.ts';
import { createAgentAuthMiddleware } from './modules/agents/agent-auth.middleware.ts';
import {
  createAgentService,
  createSupabaseAgentRepository,
} from './modules/agents/agent.service.ts';
import { JobController } from './modules/jobs/job.controller.ts';
import { createJobRouter } from './modules/jobs/job.routes.ts';
import { createSupabaseJobsClient, JobService } from './modules/jobs/job.service.ts';
import { ResultController } from './modules/results/result.controller.ts';
import { createResultRouter } from './modules/results/result.routes.ts';
import {
  ResultService,
  createSupabaseResultsClient,
} from './modules/results/result.service.ts';
import { TrashController } from './modules/trash/trash.controller.ts';
import { createTrashRouter } from './modules/trash/trash.routes.ts';
import { TrashService } from './modules/trash/trash.service.ts';

export const app = express();

app.disable('x-powered-by');
app.use(attachCorrelationId);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok' });
});
app.get('/api/health', (_request, response) => {
  response.status(200).json({ status: 'ok' });
});

const agentService = createAgentService(createSupabaseAgentRepository(supabaseAdmin));
const requireAgentAuth = createAgentAuthMiddleware((token) =>
  agentService.validateAccessToken(token),
);

const jobService = new JobService(createSupabaseJobsClient(supabaseAdmin));
const resultService = new ResultService(createSupabaseResultsClient(supabaseAdmin));
app.use(
  '/api',
  createAgentRouter({
    service: agentService,
    userAuthMiddleware: requireUser,
  }),
);
app.use('/api', createPairingRouter(requireUser));
app.use(
  '/api',
  createJobRouter(new JobController(jobService), {
    requireUserAuth: requireUser,
    requireAgentAuth,
  }),
);
const resultController = new ResultController(resultService);
app.use(
  '/api',
  createResultRouter(resultController, {
    requireUserAuth: requireUser,
    requireAgentAuth,
  }),
);
const trashService = new TrashService(supabaseAdmin);
app.use(
  '/api',
  createTrashRouter(new TrashController(trashService), {
    requireUserAuth: requireUser,
    requireAgentAuth,
  }),
);

app.use(notFoundHandler);
app.use(errorHandler);
