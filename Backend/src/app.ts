import express from 'express';
import { errorHandler, notFoundHandler } from './middleware/error-handler.ts';

export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok' });
});

app.use(notFoundHandler);
app.use(errorHandler);
