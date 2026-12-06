import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { stripForbiddenTextChars } from '@thanhgaming/contracts';
import type { Request, Response } from 'express';
import { SignJWT, createRemoteJWKSet, jwtVerify } from 'jose';
import { DomainException } from '../../common/errors/domain.exception.js';
import { API_ENV_CONFIG, type ApiEnvConfig } from '../../config/env.config.js';

export const GUEST_COOKIE_NAME = 'tg_guest_session';
const GUEST_JWT_ISSUER = 'thanhgaming-guest';
const SOCKET_TICKET_ISSUER = 'thanhgaming-ws-ticket';
export const SOCKET_TICKET_TTL_SECONDS = 60;

export interface VerifiedSocketTicketClaims {
  readonly playerId: string;
  readonly authUserId: string | null;
}

export interface VerifiedSupabaseClaims {
  readonly authUserId: string;
  readonly suggestedDisplayName: string;
  readonly avatarUrl: string | null;
}

export interface VerifiedGuestClaims {
  readonly playerId: string;
  readonly sessionTokenHash: string;
}

function sanitizeSuggestedName(raw: unknown): string {
  if (typeof raw !== 'string') {
    return 'Player';
  }
  const cleaned = stripForbiddenTextChars(raw).trim().replace(/\s+/g, ' ').slice(0, 32);
  return cleaned.length > 0 ? cleaned : 'Player';
}

export function hashGuestSessionSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

@Injectable()
export class TokenService {
  private readonly guestSigningKey: Uint8Array;
  private jwksVerifier: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor(@Inject(API_ENV_CONFIG) private readonly envConfig: ApiEnvConfig) {
    this.guestSigningKey = new TextEncoder().encode(envConfig.guestJwtSecret);
  }

  private getJwks(): ReturnType<typeof createRemoteJWKSet> {
    if (!this.envConfig.supabaseJwksUrl) {
      throw new DomainException(
        'SERVICE_UNAVAILABLE',
        'Chưa cấu hình SUPABASE_JWKS_URL trên máy chủ.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (!this.jwksVerifier) {
      this.jwksVerifier = createRemoteJWKSet(new URL(this.envConfig.supabaseJwksUrl), {
        cooldownDuration: 30_000,
        cacheMaxAge: 600_000,
      });
    }
    return this.jwksVerifier;
  }

  async verifySupabaseAccessToken(token: string): Promise<VerifiedSupabaseClaims> {
    try {
      const { payload } = await jwtVerify(token, this.getJwks(), {
        ...(this.envConfig.supabaseJwtIssuer ? { issuer: this.envConfig.supabaseJwtIssuer } : {}),
        audience: 'authenticated',
        algorithms: ['ES256', 'RS256'],
      });

      if (typeof payload.sub !== 'string' || payload.sub.length < 32) {
        throw new Error('Missing sub claim');
      }

      const meta =
        typeof payload['user_metadata'] === 'object' && payload['user_metadata'] !== null
          ? (payload['user_metadata'] as Record<string, unknown>)
          : undefined;

      const emailPrefix =
        typeof payload['email'] === 'string' ? payload['email'].split('@')[0] : undefined;

      const nameCandidate =
        meta?.['display_name'] ?? meta?.['full_name'] ?? meta?.['name'] ?? emailPrefix;
      const avatarRaw = meta?.['avatar_url'];
      const avatarUrl =
        typeof avatarRaw === 'string' && avatarRaw.startsWith('https://') && avatarRaw.length <= 512
          ? avatarRaw
          : null;

      return {
        authUserId: payload.sub,
        suggestedDisplayName: sanitizeSuggestedName(nameCandidate),
        avatarUrl,
      };
    } catch (err) {
      if (err instanceof DomainException) {
        throw err;
      }
      throw new DomainException(
        'AUTH_TOKEN_INVALID',
        'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }

  async createGuestSessionCredentials(playerId: string): Promise<{
    readonly signedJwt: string;
    readonly tokenHash: string;
  }> {
    const rawSecret = randomBytes(32).toString('base64url');
    const signedJwt = await new SignJWT({ sid: rawSecret, typ: 'guest' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(playerId)
      .setIssuer(GUEST_JWT_ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${this.envConfig.guestSessionTtlSeconds}s`)
      .sign(this.guestSigningKey);

    return {
      signedJwt,
      tokenHash: hashGuestSessionSecret(rawSecret),
    };
  }

  async verifyGuestSessionJwt(token: string): Promise<VerifiedGuestClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.guestSigningKey, {
        issuer: GUEST_JWT_ISSUER,
        algorithms: ['HS256'],
      });
      const sid = payload['sid'];
      if (
        typeof payload.sub !== 'string' ||
        typeof sid !== 'string' ||
        payload['typ'] !== 'guest'
      ) {
        return null;
      }
      return {
        playerId: payload.sub,
        sessionTokenHash: hashGuestSessionSecret(sid),
      };
    } catch {
      return null;
    }
  }

  async createSocketTicket(params: {
    readonly playerId: string;
    readonly authUserId: string | null;
  }): Promise<string> {
    return new SignJWT({
      typ: 'socket_ticket',
      uid: params.authUserId,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(params.playerId)
      .setIssuer(SOCKET_TICKET_ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${SOCKET_TICKET_TTL_SECONDS}s`)
      .sign(this.guestSigningKey);
  }

  async verifySocketTicket(token: string): Promise<VerifiedSocketTicketClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.guestSigningKey, {
        issuer: SOCKET_TICKET_ISSUER,
        algorithms: ['HS256'],
      });
      if (typeof payload.sub !== 'string' || payload['typ'] !== 'socket_ticket') {
        return null;
      }
      const uid = payload['uid'];
      return {
        playerId: payload.sub,
        authUserId: typeof uid === 'string' ? uid : null,
      };
    } catch {
      return null;
    }
  }

  setGuestCookie(res: Response, signedJwt: string, req: Request): void {
    const isSecure = this.envConfig.nodeEnv === 'production' || req.secure;
    res.cookie(GUEST_COOKIE_NAME, signedJwt, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: this.envConfig.guestSessionTtlSeconds * 1000,
    });
  }

  clearGuestCookie(res: Response, req: Request): void {
    const isSecure = this.envConfig.nodeEnv === 'production' || req.secure;
    res.cookie(GUEST_COOKIE_NAME, '', {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
  }
}
