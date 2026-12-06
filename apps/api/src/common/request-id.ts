import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface RequestWithContext extends Request {
  requestId?: string;
}

export function getOrCreateRequestId(req: RequestWithContext): string {
  if (req.requestId && UUID_REGEX.test(req.requestId)) {
    return req.requestId;
  }

  const headerValue = req.header('x-request-id');
  const resolved = headerValue && UUID_REGEX.test(headerValue) ? headerValue : randomUUID();
  req.requestId = resolved;
  return resolved;
}

export function requestIdMiddleware(
  req: RequestWithContext,
  res: Response,
  next: NextFunction,
): void {
  const requestId = getOrCreateRequestId(req);
  res.setHeader('x-request-id', requestId);
  next();
}
