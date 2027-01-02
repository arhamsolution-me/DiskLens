import {
  type ErrorRequestHandler,
  type RequestHandler,
} from 'express';
import { ZodError } from 'zod';
import { ApiError } from '../utils/api-error.ts';

export const notFoundHandler: RequestHandler = (_request, _response, next) => {
  next(new ApiError(404, 'not_found', 'The requested resource was not found'));
};

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _request,
  response,
  next,
) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ApiError) {
    response.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    });
    return;
  }

  if (error instanceof ZodError) {
    response.status(400).json({
      error: {
        code: 'invalid_request',
        message: 'Request validation failed',
        details: error.issues.map((issue) => ({
          path: issue.path.map(String).join('.'),
          message: issue.message,
        })),
      },
    });
    return;
  }

  const databaseCode = error instanceof Error && 'code' in error ? String(error.code) : '';
  if (['57014', '57P01', '57P02', '57P03', '53300', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ECONNREFUSED'].includes(databaseCode) ||
      databaseCode.startsWith('08')) {
    console.warn('Temporarily unavailable database connection:', databaseCode);
    response.setHeader('Retry-After', '5');
    response.status(503).json({
      error: {
        code: 'database_temporarily_unavailable',
        message: 'Database is busy or temporarily disconnected. Please retry shortly.',
      },
    });
    return;
  }

  console.error(
    'Unhandled API error:',
    error instanceof Error ? error.name : 'UnknownError',
  );
  response.status(500).json({
    error: {
      code: 'internal_error',
      message: 'An unexpected error occurred',
    },
  });
};
