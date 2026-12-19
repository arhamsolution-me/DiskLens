import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { ApiError } from './api-error.ts';

export function validateBody<T>(schema: ZodType<T>): RequestHandler {
  return (request, response, next) => {
    const result = schema.safeParse(request.body);

    if (!result.success) {
      next(
        new ApiError(
          400,
          'invalid_request',
          'Request validation failed',
          result.error.issues.map((issue) => ({
            path: issue.path.map(String).join('.'),
            message: issue.message,
          })),
        ),
      );
      return;
    }

    response.locals.validatedBody = result.data;
    next();
  };
}
