import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface SecurityEvent {
  timestamp: string;
  eventType: string;
  userOrDeviceRef: string;
  result: 'success' | 'failure' | 'refused';
  correlationId: string;
  detail?: string;
}

export function logSecurityEvent(event: Omit<SecurityEvent, 'timestamp' | 'correlationId'> & { correlationId?: string }) {
  const entry: SecurityEvent = {
    timestamp: new Date().toISOString(),
    eventType: event.eventType,
    userOrDeviceRef: event.userOrDeviceRef,
    result: event.result,
    correlationId: event.correlationId || crypto.randomUUID(),
    ...(event.detail ? { detail: event.detail } : {}),
  };
  // Never log passwords, tokens, pairing codes, or file contents
  console.info(JSON.stringify({ security_audit: entry }));
}

export function attachCorrelationId(req: Request, res: Response, next: NextFunction) {
  const id = (req.headers['x-correlation-id'] as string) || crypto.randomUUID();
  res.setHeader('x-correlation-id', id);
  (req as Request & { correlationId?: string }).correlationId = id;
  next();
}
