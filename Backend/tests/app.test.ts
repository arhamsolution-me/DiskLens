import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { app } from '../src/app.ts';
import { errorHandler } from '../src/middleware/error-handler.ts';
import { requireUser } from '../src/middleware/user-auth.middleware.ts';
import { ApiError } from '../src/utils/api-error.ts';

test('health endpoint returns an OK response', async () => {
  const response = await request(app).get('/health');

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { status: 'ok' });
});

test('agent and job API routes are mounted in the live app', async () => {
  const invalidRegistration = await request(app)
    .post('/api/agents/register')
    .send({});
  assert.equal(invalidRegistration.status, 400);

  const unauthenticatedHeartbeat = await request(app)
    .post('/api/agents/heartbeat')
    .send({ agentId: 'device-1', status: 'online' });
  assert.equal(unauthenticatedHeartbeat.status, 401);

  const unauthenticatedJobList = await request(app).get('/api/jobs');
  assert.equal(unauthenticatedJobList.status, 401);

  const unauthenticatedClaim = await request(app).get('/api/agents/jobs/next');
  assert.equal(unauthenticatedClaim.status, 401);

  const unauthenticatedProgress = await request(app)
    .post('/api/jobs/44444444-4444-4444-8444-444444444444/progress')
    .send({ status: 'started', progress: 0 });
  assert.equal(unauthenticatedProgress.status, 401);

  const unauthenticatedResults = await request(app).get(
    '/api/jobs/44444444-4444-4444-8444-444444444444/results',
  );
  assert.equal(unauthenticatedResults.status, 401);
});

test('unknown routes use the standard not-found error shape', async () => {
  const response = await request(app).get('/missing');

  assert.equal(response.status, 404);
  assert.deepEqual(response.body, {
    error: {
      code: 'not_found',
      message: 'The requested resource was not found',
    },
  });
});

test('protected routes reject requests without a bearer token', async () => {
  const protectedApp = express();
  protectedApp.get('/protected', requireUser, (_request, response) => {
    response.sendStatus(204);
  });
  protectedApp.use(errorHandler);

  const response = await request(protectedApp).get('/protected');

  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, 'unauthorized');
});

test('known API errors return their status and safe error envelope', async () => {
  const errorApp = express();
  errorApp.get('/forbidden', (_request, _response, next) => {
    next(new ApiError(403, 'forbidden', 'Access denied'));
  });
  errorApp.use(errorHandler);

  const response = await request(errorApp).get('/forbidden');

  assert.equal(response.status, 403);
  assert.deepEqual(response.body, {
    error: {
      code: 'forbidden',
      message: 'Access denied',
    },
  });
});

test('database timeouts and socket resets return a retryable response', async () => {
  const errorApp = express();
  errorApp.get('/temporary/:code', (request, _response, next) => {
    next(Object.assign(new Error('Database connection interrupted'), { code: request.params.code }));
  });
  errorApp.use(errorHandler);

  for (const code of ['57014', 'ECONNRESET']) {
    const response = await request(errorApp).get('/temporary/' + code);
    assert.equal(response.status, 503);
    assert.equal(response.headers['retry-after'], '5');
    assert.equal(response.body.error.code, 'database_temporarily_unavailable');
  }
});
