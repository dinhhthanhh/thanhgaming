import { randomUUID } from 'node:crypto';
import type { PlatformRole, PlayerIdentity } from '@thanhgaming/contracts';
import type { NextFunction, Request, Response } from 'express';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface AuthenticatedActor {
  readonly player: PlayerIdentity;
  readonly authUserId: string | null;
  readonly platformRoles: readonly PlatformRole[];
}

export interface RequestWithContext extends Request {
  requestId?: string;
  actor?: AuthenticatedActor;
}

export function getOrCreateRequestId(req: RequestWithContext): string {
  if (req.requestId && UUID_REGEX.test(req.requestId)) {
    return req.requestId;
  }
  const incoming = req.header('x-request-id');
  const resolved = incoming && UUID_REGEX.test(incoming) ? incoming : randomUUID();
  req.requestId = resolved;
  return resolved;
}

export function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function parseCookieHeader(
  cookieHeader: string | undefined,
  targetName: string,
): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const name = part.slice(0, eqIndex).trim();
    if (name === targetName) {
      const rawValue = part.slice(eqIndex + 1).trim();
      try {
        return decodeURIComponent(rawValue);
      } catch {
        return rawValue;
      }
    }
  }
  return undefined;
}

export function requestIdMiddleware(
  req: RequestWithContext,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader('x-request-id', getOrCreateRequestId(req));
  next();
}
