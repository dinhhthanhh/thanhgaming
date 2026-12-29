import { randomInt, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  PlatformRole,
  PlayHistoryItem,
  PlayerIdentity,
  RegisterAccountRequest,
  UpdateProfileRequest,
} from '@thanhgaming/contracts';
import type { Response } from 'express';
import { DomainException } from '../../common/errors/domain.exception.js';
import {
  type AuthenticatedActor,
  type RequestWithContext,
  parseCookieHeader,
} from '../../common/http/request-context.js';
import { RateLimiterService } from '../../common/security/rate-limiter.service.js';
import { API_ENV_CONFIG, type ApiEnvConfig } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.module.js';
import { GUEST_COOKIE_NAME, TokenService } from './token.service.js';

export function generateRandomUserName(): string {
  return `User${randomInt(1000, 10_000)}`;
}

export function isBotTokenHash(hash: string | null | undefined): boolean {
  return Boolean(hash?.startsWith('bot:'));
}

function extractBearerToken(authorizationHeader: string | undefined): string | undefined {
  if (!authorizationHeader) {
    return undefined;
  }
  const trimmed = authorizationHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ')) {
    throw new DomainException(
      'AUTH_TOKEN_INVALID',
      'Định dạng Authorization header không hợp lệ.',
      HttpStatus.UNAUTHORIZED,
    );
  }
  const token = trimmed.slice(7).trim();
  if (!token) {
    throw new DomainException(
      'AUTH_TOKEN_INVALID',
      'Thiếu access token trong Authorization header.',
      HttpStatus.UNAUTHORIZED,
    );
  }
  return token;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
    @Inject(API_ENV_CONFIG) private readonly envConfig: ApiEnvConfig,
  ) {}

  async registerHostAccount(
    input: RegisterAccountRequest,
    clientIp: string,
  ): Promise<{
    readonly registered: true;
    readonly email: string;
    readonly instantSignInReady: boolean;
  }> {
    this.rateLimiter.consumeOrThrow(
      `auth:register:ip:${clientIp}`,
      6,
      10 * 60_000,
      'Bạn thao tác đăng ký quá nhanh, vui lòng thử lại sau ít phút.',
    );

    const supabaseUrl = this.envConfig.supabaseUrl;
    const secretKey = this.envConfig.supabaseSecretKey;
    const publishableKey = this.envConfig.supabasePublishableKey;

    if (!supabaseUrl || (!secretKey && !publishableKey)) {
      throw new DomainException(
        'INTERNAL_ERROR',
        'Dịch vụ tài khoản hiện chưa được cấu hình đầy đủ.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    // Never bypass email confirmation in production (prevents pre-account takeover via Google OAuth linking)
    if (secretKey && this.envConfig.nodeEnv !== 'production') {
      const adminHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        apikey: secretKey,
      };
      if (!secretKey.startsWith('sb_secret_')) {
        adminHeaders['Authorization'] = `Bearer ${secretKey}`;
      }
      const response = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          email: input.email,
          password: input.password,
          email_confirm: true,
          user_metadata: {
            display_name: input.displayName,
          },
        }),
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({}))) as {
          readonly msg?: string;
          readonly message?: string;
          readonly error_code?: string;
        };
        const rawMsg = (errBody.msg ?? errBody.message ?? '').toLowerCase();
        if (
          response.status === 422 ||
          errBody.error_code === 'email_exists' ||
          rawMsg.includes('already')
        ) {
          throw new DomainException(
            'VALIDATION_ERROR',
            'Email này đã được đăng ký trước đó — bạn hãy chuyển sang mục Đăng nhập nhé!',
            HttpStatus.CONFLICT,
          );
        }
        throw new DomainException(
          'VALIDATION_ERROR',
          'Không thể tạo tài khoản với thông tin này, bạn kiểm tra lại email/mật khẩu nhé.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const createdUser = (await response.json()) as { readonly id?: string };
      if (createdUser.id) {
        await this.findOrCreateAccountPlayer(createdUser.id, input.displayName, null);
      }

      return {
        registered: true,
        email: input.email,
        instantSignInReady: true,
      };
    }

    // Fallback when only publishable key is present
    const signupRes = await fetch(`${supabaseUrl}/auth/v1/signup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: publishableKey!,
      },
      body: JSON.stringify({
        email: input.email,
        password: input.password,
        data: {
          display_name: input.displayName,
        },
      }),
    });

    if (!signupRes.ok) {
      throw new DomainException(
        'VALIDATION_ERROR',
        'Không thể đăng ký tài khoản lúc này, vui lòng kiểm tra lại email hoặc thử đăng nhập.',
        HttpStatus.BAD_REQUEST,
      );
    }

    return {
      registered: true,
      email: input.email,
      instantSignInReady: false,
    };
  }

  async resolveOptionalActor(req: RequestWithContext): Promise<AuthenticatedActor | null> {
    if (req.actor) {
      return req.actor;
    }

    const bearer = extractBearerToken(req.header('authorization'));
    if (bearer) {
      const claims = await this.tokenService.verifySupabaseAccessToken(bearer);
      const [playerRecord, activeRoles] = await Promise.all([
        this.findOrCreateAccountPlayer(
          claims.authUserId,
          claims.suggestedDisplayName,
          claims.avatarUrl,
        ),
        this.prismaService.db.adminRole.findMany({
          where: { authUserId: claims.authUserId, revokedAt: null },
          select: { role: true },
        }),
      ]);

      const platformRoles: PlatformRole[] = activeRoles.map((r) => r.role);
      const actor: AuthenticatedActor = {
        authUserId: claims.authUserId,
        platformRoles,
        player: {
          id: playerRecord.id,
          displayName: playerRecord.displayName,
          avatarUrl: playerRecord.avatarUrl,
          isGuest: false,
          isBot: false,
          platformRoles,
        },
      };
      req.actor = actor;
      return actor;
    }

    const guestCookie = parseCookieHeader(req.header('cookie'), GUEST_COOKIE_NAME);
    if (!guestCookie) {
      return null;
    }

    const guestClaims = await this.tokenService.verifyGuestSessionJwt(guestCookie);
    if (!guestClaims) {
      return null;
    }

    const guestPlayer = await this.prismaService.db.player.findFirst({
      where: {
        id: guestClaims.playerId,
        authUserId: null,
        guestTokenHash: guestClaims.sessionTokenHash,
      },
      select: { id: true, displayName: true, avatarUrl: true, guestTokenHash: true },
    });

    if (!guestPlayer || isBotTokenHash(guestPlayer.guestTokenHash)) {
      return null;
    }

    const actor: AuthenticatedActor = {
      authUserId: null,
      platformRoles: [],
      player: {
        id: guestPlayer.id,
        displayName: guestPlayer.displayName,
        avatarUrl: guestPlayer.avatarUrl,
        isGuest: true,
        isBot: false,
        platformRoles: [],
      },
    };
    req.actor = actor;
    return actor;
  }

  async requireActor(req: RequestWithContext): Promise<AuthenticatedActor> {
    const actor = await this.resolveOptionalActor(req);
    if (!actor) {
      const hadGuestCookie = Boolean(parseCookieHeader(req.header('cookie'), GUEST_COOKIE_NAME));
      throw new DomainException(
        hadGuestCookie ? 'AUTH_TOKEN_INVALID' : 'AUTH_REQUIRED',
        hadGuestCookie
          ? 'Phiên khách mời đã hết hạn hoặc không hợp lệ.'
          : 'Vui lòng đăng nhập hoặc tham gia phòng để tiếp tục.',
        HttpStatus.UNAUTHORIZED,
      );
    }
    return actor;
  }

  async createGuestPlayerInTransaction(
    tx: Prisma.TransactionClient,
    displayName: string,
  ): Promise<{ readonly player: PlayerIdentity; readonly signedJwt: string }> {
    const playerId = randomUUID();
    const creds = await this.tokenService.createGuestSessionCredentials(playerId);

    const created = await tx.player.create({
      data: {
        id: playerId,
        guestTokenHash: creds.tokenHash,
        displayName,
      },
      select: { id: true, displayName: true, avatarUrl: true },
    });

    return {
      signedJwt: creds.signedJwt,
      player: {
        id: created.id,
        displayName: created.displayName,
        avatarUrl: created.avatarUrl,
        isGuest: true,
        isBot: false,
        platformRoles: [],
      },
    };
  }

  async updateProfile(
    actor: AuthenticatedActor,
    input: UpdateProfileRequest,
  ): Promise<PlayerIdentity> {
    const updated = await this.prismaService.db.player.update({
      where: { id: actor.player.id },
      data: {
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
      },
      select: { id: true, displayName: true, avatarUrl: true, authUserId: true },
    });

    return {
      id: updated.id,
      displayName: updated.displayName,
      avatarUrl: updated.avatarUrl,
      isGuest: updated.authUserId === null,
      isBot: false,
      platformRoles: [...actor.platformRoles],
    };
  }

  async revokeCurrentSession(req: RequestWithContext, res: Response): Promise<void> {
    const guestCookie = parseCookieHeader(req.header('cookie'), GUEST_COOKIE_NAME);
    if (guestCookie) {
      const claims = await this.tokenService.verifyGuestSessionJwt(guestCookie);
      if (claims) {
        // Keep guest_token_hash non-null to satisfy players_identity_check while invalidating the token
        await this.prismaService.db.player.updateMany({
          where: {
            id: claims.playerId,
            authUserId: null,
            guestTokenHash: claims.sessionTokenHash,
          },
          data: {
            guestTokenHash: `revoked:${randomUUID()}`,
          },
        });
      }
    }
    this.tokenService.clearGuestCookie(res, req);
  }

  async getMyPlayHistory(actor: AuthenticatedActor): Promise<PlayHistoryItem[]> {
    // Guests do not persist play history in DB
    if (actor.player.isGuest || !actor.authUserId) {
      return [];
    }

    const rows = await this.prismaService.db.playerPlayHistory.findMany({
      where: { playerId: actor.player.id },
      orderBy: [{ playedAt: 'desc' }, { id: 'desc' }],
      take: 10,
    });

    return rows.map((row) => ({
      id: row.id,
      gameKey: row.gameKey,
      gameName: row.gameName,
      playMode: row.playMode,
      roomName: row.roomName,
      outcomeLabel: row.outcomeLabel,
      isWin: row.isWin,
      scoreValue: row.scoreValue !== null ? Number(row.scoreValue) : null,
      opponentSummary: row.opponentSummary,
      playedAt: row.playedAt.toISOString(),
    }));
  }

  async issueSocketToken(actor: AuthenticatedActor): Promise<string> {
    return this.tokenService.createSocketTicket({
      playerId: actor.player.id,
      authUserId: actor.authUserId,
    });
  }

  async authenticateHandshake(params: {
    readonly rawToken: string | undefined;
    readonly cookieHeader: string | undefined;
  }): Promise<AuthenticatedActor> {
    const token = params.rawToken?.trim();
    if (token) {
      // 1. Check short-lived backend socket ticket first (fast HS256, zero JWKS network call)
      const ticket = await this.tokenService.verifySocketTicket(token);
      if (ticket) {
        const player = await this.prismaService.db.player.findUnique({
          where: { id: ticket.playerId },
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
            authUserId: true,
            guestTokenHash: true,
          },
        });
        if (
          !player ||
          (player.authUserId === null &&
            (!player.guestTokenHash ||
              player.guestTokenHash.startsWith('revoked:') ||
              isBotTokenHash(player.guestTokenHash)))
        ) {
          throw new DomainException(
            'AUTH_TOKEN_INVALID',
            'Phiên chơi đã hết hạn, vui lòng vào lại phòng.',
            HttpStatus.UNAUTHORIZED,
          );
        }
        const activeRoles = player.authUserId
          ? await this.prismaService.db.adminRole.findMany({
              where: { authUserId: player.authUserId, revokedAt: null },
              select: { role: true },
            })
          : [];
        const platformRoles: PlatformRole[] = activeRoles.map((r) => r.role);
        return {
          authUserId: player.authUserId,
          platformRoles,
          player: {
            id: player.id,
            displayName: player.displayName,
            avatarUrl: player.avatarUrl,
            isGuest: player.authUserId === null,
            isBot: false,
            platformRoles,
          },
        };
      }

      // 2. Check Guest JWT passed directly in auth.token (e.g. load tests or direct client)
      const directGuest = await this.tokenService.verifyGuestSessionJwt(token);
      if (directGuest) {
        const guestPlayer = await this.prismaService.db.player.findFirst({
          where: {
            id: directGuest.playerId,
            authUserId: null,
            guestTokenHash: directGuest.sessionTokenHash,
          },
          select: { id: true, displayName: true, avatarUrl: true },
        });
        if (!guestPlayer) {
          throw new DomainException(
            'AUTH_TOKEN_INVALID',
            'Phiên khách mời không hợp lệ.',
            HttpStatus.UNAUTHORIZED,
          );
        }
        return {
          authUserId: null,
          platformRoles: [],
          player: {
            id: guestPlayer.id,
            displayName: guestPlayer.displayName,
            avatarUrl: guestPlayer.avatarUrl,
            isGuest: true,
            isBot: false,
            platformRoles: [],
          },
        };
      }

      // 3. Otherwise verify as Supabase Access Token (ES256 JWKS)
      const claims = await this.tokenService.verifySupabaseAccessToken(token);
      const [playerRecord, activeRoles] = await Promise.all([
        this.findOrCreateAccountPlayer(
          claims.authUserId,
          claims.suggestedDisplayName,
          claims.avatarUrl,
        ),
        this.prismaService.db.adminRole.findMany({
          where: { authUserId: claims.authUserId, revokedAt: null },
          select: { role: true },
        }),
      ]);
      const platformRoles: PlatformRole[] = activeRoles.map((r) => r.role);
      return {
        authUserId: claims.authUserId,
        platformRoles,
        player: {
          id: playerRecord.id,
          displayName: playerRecord.displayName,
          avatarUrl: playerRecord.avatarUrl,
          isGuest: false,
          isBot: false,
          platformRoles,
        },
      };
    }

    // 4. Fallback to same-origin HttpOnly Guest cookie
    const guestCookie = parseCookieHeader(params.cookieHeader, GUEST_COOKIE_NAME);
    if (guestCookie) {
      const guestClaims = await this.tokenService.verifyGuestSessionJwt(guestCookie);
      if (guestClaims) {
        const guestPlayer = await this.prismaService.db.player.findFirst({
          where: {
            id: guestClaims.playerId,
            authUserId: null,
            guestTokenHash: guestClaims.sessionTokenHash,
          },
          select: { id: true, displayName: true, avatarUrl: true, guestTokenHash: true },
        });
        if (guestPlayer && !isBotTokenHash(guestPlayer.guestTokenHash)) {
          return {
            authUserId: null,
            platformRoles: [],
            player: {
              id: guestPlayer.id,
              displayName: guestPlayer.displayName,
              avatarUrl: guestPlayer.avatarUrl,
              isGuest: true,
              isBot: false,
              platformRoles: [],
            },
          };
        }
      }
      throw new DomainException(
        'AUTH_TOKEN_INVALID',
        'Phiên khách mời đã hết hạn.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    throw new DomainException(
      'AUTH_REQUIRED',
      'Vui lòng đăng nhập hoặc vào phòng trước khi kết nối.',
      HttpStatus.UNAUTHORIZED,
    );
  }

  private async findOrCreateAccountPlayer(
    authUserId: string,
    suggestedDisplayName: string,
    avatarUrl: string | null,
  ): Promise<{
    readonly id: string;
    readonly displayName: string;
    readonly avatarUrl: string | null;
  }> {
    const existing = await this.prismaService.db.player.findUnique({
      where: { authUserId },
      select: { id: true, displayName: true, avatarUrl: true },
    });
    if (existing) {
      return existing;
    }

    try {
      return await this.prismaService.db.player.create({
        data: {
          authUserId,
          displayName: suggestedDisplayName,
          avatarUrl,
        },
        select: { id: true, displayName: true, avatarUrl: true },
      });
    } catch {
      const raced = await this.prismaService.db.player.findUnique({
        where: { authUserId },
        select: { id: true, displayName: true, avatarUrl: true },
      });
      if (!raced) {
        throw new DomainException(
          'INTERNAL_ERROR',
          'Không thể khởi tạo hồ sơ người chơi.',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      return raced;
    }
  }
}
