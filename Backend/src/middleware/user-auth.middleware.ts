import type { RequestHandler } from 'express';
import { ApiError } from '../utils/api-error.ts';
import { supabase } from '../config/supabase.ts';

export const requireUser: RequestHandler = async (
  request,
  _response,
  next,
) => {
  const authorization = request.header('authorization');
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);

  if (!match) {
    next(new ApiError(401, 'unauthorized', 'A bearer access token is required'));
    return;
  }

  const accessToken = match[1];

  try {
    const { data, error } = await supabase.auth.getUser(accessToken);

    if (error) {
      const isInvalidToken = [400, 401, 403].includes(error.status ?? 0);
      next(
        new ApiError(
          isInvalidToken ? 401 : 503,
          isInvalidToken ? 'unauthorized' : 'auth_service_unavailable',
          isInvalidToken
            ? 'The access token is invalid or expired'
            : 'Could not verify the access token',
        ),
      );
      return;
    }

    if (!data.user) {
      next(new ApiError(401, 'unauthorized', 'The access token is invalid'));
      return;
    }

    request.auth = {
      userId: data.user.id,
      accessToken,
    };
    next();
  } catch (error) {
    console.error(
      'Supabase user verification failed:',
      error instanceof Error ? error.name : 'UnknownError',
    );
    next(
      new ApiError(
        503,
        'auth_service_unavailable',
        'Could not verify the access token',
      ),
    );
  }
};
