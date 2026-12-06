import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PlatformRole, PlayerIdentity, UpdateProfileRequest } from '@thanhgaming/contracts';
import type { Response } from 'express';
import { DomainException } from '../../common/errors/domain.exception.js';
import {
  type AuthenticatedActor,
  type RequestWithContext,
  parseCookieHeader,
} from '../../common/http/request-context.js';
import { PrismaService } from '../../database/prisma.module.js';
import { GUEST_COOKIE_NAME, TokenService } from './token.service.js';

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
  ) {}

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
      select: { id: true, displayName: true, avatarUrl: true },
    });

    if (!guestPlayer) {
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
