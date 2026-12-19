import express from 'express';
import { supabase } from './config/supabase.ts';
import { errorHandler, notFoundHandler } from './middleware/error-handler.ts';
import { requireUser } from './middleware/user-auth.middleware.ts';
import { createAgentAuthMiddleware } from './modules/agents/agent-auth.middleware.ts';
import {
  createAgentService,
  createSupabaseAgentRepository,
} from './modules/agents/agent.service.ts';
import { ResultController } from './modules/results/result.controller.ts';
import { createResultRouter } from './modules/results/result.routes.ts';
import {
  ResultService,
  createSupabaseResultsClient,
} from './modules/results/result.service.ts';

export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok' });
});

const agentService = createAgentService(createSupabaseAgentRepository(supabase));
const requireAgentAuth = createAgentAuthMiddleware((token) =>
  agentService.validateAccessToken(token),
);

const resultService = new ResultService(createSupabaseResultsClient(supabase));
const resultController = new ResultController(resultService);
app.use(
  '/api',
  createResultRouter(resultController, {
    requireUserAuth: requireUser,
    requireAgentAuth,
  }),
);

app.use(notFoundHandler);
app.use(errorHandler);
