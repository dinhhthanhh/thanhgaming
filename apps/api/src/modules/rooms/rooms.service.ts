import { randomInt } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Prisma, RoomMemberRole } from '@prisma/client';
import type {
  AssignableRoomRole,
  CreateRoomRequest,
  JoinRoomRequest,
  PlayerIdentity,
  RoomMemberPublic,
  RoomMembersQuery,
  RoomSnapshot,
  RoomSummary,
  StageBrief,
  TournamentBrief,
} from '@thanhgaming/contracts';
import { DomainException } from '../../common/errors/domain.exception.js';
import type { AuthenticatedActor } from '../../common/http/request-context.js';
import { PasswordHasherService } from '../../common/security/password-hasher.js';
import { RateLimiterService } from '../../common/security/rate-limiter.service.js';
import { PrismaService } from '../../database/prisma.module.js';
import { AuditService } from '../audit/audit.module.js';
import { AuthService, generateRandomUserName } from '../auth/auth.service.js';
import { RealtimeEventsBus } from '../realtime/realtime-bus.service.js';

const ROOM_TTL_MS = 3 * 60 * 60 * 1000;
const EPHEMERAL_SWEEP_INTERVAL_MS = 5 * 60 * 1000;

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 8;
const UUID_FORMAT_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

function assertValidUuid(value: string, notFoundCode: 'ROOM_NOT_FOUND' | 'MEMBER_NOT_FOUND'): void {
  if (!UUID_FORMAT_REGEX.test(value)) {
    throw new DomainException(
      notFoundCode,
      notFoundCode === 'ROOM_NOT_FOUND' ? 'Không tìm thấy phòng.' : 'Không tìm thấy thành viên.',
      HttpStatus.NOT_FOUND,
    );
  }
}

function isPlatformAdmin(actor: AuthenticatedActor | null): boolean {
  return Boolean(
    actor && (actor.platformRoles.includes('admin') || actor.platformRoles.includes('super_admin')),
  );
}

interface LockedRoomRow {
  readonly id: string;
  readonly room_code: string;
  readonly name: string;
  readonly description: string | null;
  readonly visibility: 'private' | 'unlisted' | 'public';
  readonly password_hash: string | null;
  readonly owner_player_id: string;
  readonly play_mode: 'head_to_head' | 'elimination' | 'score_attack';
  readonly status: 'draft' | 'waiting' | 'running' | 'finished' | 'cancelled' | 'expired';
  readonly max_players: number;
  readonly allow_guests: boolean;
  readonly allow_spectators: boolean;
  readonly created_at: Date;
}

@Injectable()
export class RoomsService {
  private lastSweepAtMs = 0;

  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
    @Inject(PasswordHasherService) private readonly passwordHasher: PasswordHasherService,
    @Inject(RateLimiterService) private readonly rateLimiter: RateLimiterService,
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(RealtimeEventsBus) private readonly realtimeBus: RealtimeEventsBus,
  ) {}

  private triggerBackgroundSweep(): void {
    const nowMs = Date.now();
    if (nowMs - this.lastSweepAtMs < EPHEMERAL_SWEEP_INTERVAL_MS) {
      return;
    }
    this.lastSweepAtMs = nowMs;
    void this.purgeStaleEphemeralData().catch(() => undefined);
  }

  async purgeStaleEphemeralData(): Promise<void> {
    const now = new Date();
    const guestCutoff = new Date(now.getTime() - 4 * 60 * 60 * 1000);

    await this.prismaService.db.room.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { status: { in: ['cancelled', 'expired'] } }],
      },
    });

    await this.prismaService.db.player.deleteMany({
      where: {
        authUserId: null,
        createdAt: { lt: guestCutoff },
        ownedRooms: { none: {} },
        roomMemberships: { none: {} },
      },
    });
  }

  async createRoom(params: {
    readonly existingActor: AuthenticatedActor | null;
    readonly input: CreateRoomRequest;
    readonly clientIp: string;
    readonly requestId: string;
  }): Promise<{
    readonly room: RoomSummary;
    readonly player: PlayerIdentity;
    readonly issuedGuestJwt: string | null;
  }> {
    const { existingActor, input, clientIp, requestId } = params;

    this.triggerBackgroundSweep();
    this.rateLimiter.consumeOrThrow(
      `room:create:ip:${clientIp}`,
      15,
      5 * 60_000,
      'Bạn đã tạo quá nhiều phòng trong thời gian ngắn, vui lòng đợi ít phút.',
    );
    if (existingActor) {
      this.rateLimiter.consumeOrThrow(
        `room:create:${existingActor.player.id}`,
        10,
        5 * 60_000,
        'Bạn đã tạo quá nhiều phòng trong thời gian ngắn.',
      );
    }

    // Hash password BEFORE opening DB transaction so Argon2id never holds a DB connection
    const passwordHash = input.password
      ? await this.passwordHasher.hashPassword(input.password)
      : null;

    const expiresAt = new Date(Date.now() + ROOM_TTL_MS);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const roomCode = generateRoomCode();
      try {
        return await this.prismaService.db.$transaction(async (tx) => {
          let resolvedPlayer: PlayerIdentity;
          let issuedGuestJwt: string | null = null;

          if (existingActor) {
            if (
              existingActor.player.isGuest &&
              input.hostDisplayName &&
              input.hostDisplayName !== existingActor.player.displayName
            ) {
              const updatedGuest = await tx.player.update({
                where: { id: existingActor.player.id },
                data: { displayName: input.hostDisplayName },
                select: { id: true, displayName: true, avatarUrl: true },
              });
              resolvedPlayer = {
                id: updatedGuest.id,
                displayName: updatedGuest.displayName,
                avatarUrl: updatedGuest.avatarUrl,
                isGuest: true,
                platformRoles: [],
              };
            } else {
              resolvedPlayer = existingActor.player;
            }
          } else {
            const chosenName = input.hostDisplayName ?? generateRandomUserName();
            const createdGuest = await this.authService.createGuestPlayerInTransaction(
              tx,
              chosenName,
            );
            resolvedPlayer = createdGuest.player;
            issuedGuestJwt = createdGuest.signedJwt;
          }

          const room = await tx.room.create({
            data: {
              roomCode,
              name: input.name,
              description: input.description ?? null,
              visibility: input.visibility,
              passwordHash,
              ownerPlayerId: resolvedPlayer.id,
              playMode: input.playMode,
              status: 'waiting',
              maxPlayers: input.maxPlayers,
              allowGuests: input.allowGuests,
              allowSpectators: input.allowSpectators,
              expiresAt,
            },
          });

          await tx.roomMember.create({
            data: {
              roomId: room.id,
              playerId: resolvedPlayer.id,
              role: 'owner',
              status: 'active',
              isReady: true,
            },
          });

          const tournament = await tx.tournament.create({
            data: {
              roomId: room.id,
              title: input.name,
              description: input.description ?? null,
              playMode: input.playMode,
              status: 'draft',
              createdByPlayerId: resolvedPlayer.id,
            },
            select: { id: true },
          });

          if (!resolvedPlayer.isGuest) {
            await this.auditService.record(
              {
                actorPlayerId: resolvedPlayer.id,
                actorAuthUserId: existingActor?.authUserId ?? null,
                actorType: isPlatformAdmin(existingActor) ? 'admin' : 'player',
                roomId: room.id,
                tournamentId: tournament.id,
                action: 'ROOM_CREATED',
                metadata: {
                  playMode: room.playMode,
                  visibility: room.visibility,
                  maxPlayers: room.maxPlayers,
                },
                requestId,
              },
              tx,
            );
          }

          return {
            issuedGuestJwt,
            player: resolvedPlayer,
            room: {
              id: room.id,
              roomCode: room.roomCode,
              name: room.name,
              description: room.description,
              playMode: room.playMode,
              visibility: room.visibility,
              hasPassword: Boolean(room.passwordHash),
              status: room.status,
              maxPlayers: room.maxPlayers,
              activePlayers: 1,
              allowGuests: room.allowGuests,
              allowSpectators: room.allowSpectators,
              ownerPlayerId: room.ownerPlayerId,
              tournamentId: tournament.id,
              viewerRole: 'owner',
              createdAt: room.createdAt.toISOString(),
            },
          };
        });
      } catch (err) {
        const isUniqueCollision =
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: string }).code === 'P2002';
        if (!isUniqueCollision || attempt === 4) {
          throw err;
        }
      }
    }

    throw new DomainException(
      'INTERNAL_ERROR',
      'Không thể cấp mã phòng duy nhất, vui lòng thử lại.',
      HttpStatus.INTERNAL_SERVER_ERROR,
    );
  }

  async joinRoom(params: {
    readonly existingActor: AuthenticatedActor | null;
    readonly input: JoinRoomRequest;
    readonly clientIp: string;
  }): Promise<{
    readonly room: RoomSummary;
    readonly player: PlayerIdentity;
    readonly membership: RoomMemberPublic;
    readonly issuedGuestJwt: string | null;
    readonly autoSeatedAsSpectator: boolean;
  }> {
    const { existingActor, input, clientIp } = params;

    this.rateLimiter.consumeOrThrow(`room:join:ip:${clientIp}`, 20, 60_000);
    this.rateLimiter.consumeOrThrow(
      `room:join:code:${clientIp}:${input.roomCode}`,
      8,
      60_000,
      'Quá nhiều lần thử tham gia mã phòng này, vui lòng chờ 1 phút.',
    );

    const preflightRoom = await this.prismaService.db.room.findUnique({
      where: { roomCode: input.roomCode },
      select: { id: true, passwordHash: true, status: true },
    });

    if (!preflightRoom) {
      throw new DomainException(
        'ROOM_NOT_FOUND',
        'Không tìm thấy phòng với mã này.',
        HttpStatus.NOT_FOUND,
      );
    }

    // Verify Argon2id password OUTSIDE the row-lock transaction to keep lock hold time < 5ms
    if (preflightRoom.passwordHash) {
      if (!input.password) {
        throw new DomainException(
          'ROOM_PASSWORD_INVALID',
          'Phòng yêu cầu mật khẩu hợp lệ để tham gia.',
          HttpStatus.FORBIDDEN,
        );
      }
      const passwordValid = await this.passwordHasher.verifyPassword(
        preflightRoom.passwordHash,
        input.password,
      );
      if (!passwordValid) {
        throw new DomainException(
          'ROOM_PASSWORD_INVALID',
          'Mật khẩu phòng không chính xác.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const joinedResult = await this.prismaService.db.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<LockedRoomRow[]>`
        SELECT id, room_code, name, description, visibility, password_hash,
               owner_player_id, play_mode, status, max_players,
               allow_guests, allow_spectators, created_at
        FROM rooms
        WHERE id = ${preflightRoom.id}::uuid
        FOR UPDATE
      `;
      const lockedRoom = lockedRows[0];
      if (!lockedRoom) {
        throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
      }

      if (lockedRoom.status === 'cancelled' || lockedRoom.status === 'expired') {
        throw new DomainException(
          'ROOM_CLOSED',
          'Phòng chơi này đã kết thúc hoặc đã đóng.',
          HttpStatus.CONFLICT,
        );
      }

      if (input.asSpectator && !lockedRoom.allow_spectators) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Phòng này không bật chế độ Khán giả vào xem.',
          HttpStatus.FORBIDDEN,
        );
      }

      let resolvedPlayer: PlayerIdentity;
      let issuedGuestJwt: string | null = null;

      if (existingActor) {
        if (existingActor.player.isGuest && !lockedRoom.allow_guests) {
          throw new DomainException(
            'ROLE_FORBIDDEN',
            'Phòng này yêu cầu đăng nhập tài khoản để tham gia.',
            HttpStatus.FORBIDDEN,
          );
        }
        if (
          existingActor.player.isGuest &&
          input.displayName &&
          input.displayName !== existingActor.player.displayName
        ) {
          const updatedGuest = await tx.player.update({
            where: { id: existingActor.player.id },
            data: { displayName: input.displayName },
            select: { id: true, displayName: true, avatarUrl: true },
          });
          resolvedPlayer = {
            id: updatedGuest.id,
            displayName: updatedGuest.displayName,
            avatarUrl: updatedGuest.avatarUrl,
            isGuest: true,
            platformRoles: [],
          };
        } else {
          resolvedPlayer = existingActor.player;
        }
      } else {
        if (!lockedRoom.allow_guests) {
          throw new DomainException(
            'ROLE_FORBIDDEN',
            'Phòng này yêu cầu đăng nhập tài khoản để vào.',
            HttpStatus.FORBIDDEN,
          );
        }
        const chosenGuestName = input.displayName ?? generateRandomUserName();
        const createdGuest = await this.authService.createGuestPlayerInTransaction(
          tx,
          chosenGuestName,
        );
        resolvedPlayer = createdGuest.player;
        issuedGuestJwt = createdGuest.signedJwt;
      }

      const existingMember = await tx.roomMember.findUnique({
        where: {
          roomId_playerId: {
            roomId: lockedRoom.id,
            playerId: resolvedPlayer.id,
          },
        },
      });

      if (existingMember?.status === 'banned') {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Bạn đã bị chặn khỏi phòng chơi này.',
          HttpStatus.FORBIDDEN,
        );
      }

      const isAlreadyCompetitor =
        existingMember?.status === 'active' && existingMember.role !== 'spectator';

      const currentActivePlayers = await tx.roomMember.count({
        where: {
          roomId: lockedRoom.id,
          status: 'active',
          role: { not: 'spectator' },
        },
      });

      let targetRole: RoomMemberRole = isAlreadyCompetitor
        ? existingMember.role
        : input.asSpectator
          ? 'spectator'
          : 'player';
      let autoSeatedAsSpectator = false;

      if (!isAlreadyCompetitor && targetRole !== 'spectator') {
        const cannotSitNow =
          lockedRoom.status !== 'waiting' || currentActivePlayers >= lockedRoom.max_players;

        if (
          cannotSitNow &&
          lockedRoom.play_mode === 'head_to_head' &&
          lockedRoom.allow_spectators
        ) {
          // Auto-bench latecomers in head_to_head so they watch live and can jump into a seat after the match!
          targetRole = 'spectator';
          autoSeatedAsSpectator = true;
        } else if (lockedRoom.status !== 'waiting') {
          throw new DomainException(
            'ROOM_CLOSED',
            lockedRoom.allow_spectators
              ? 'Trận đấu đã bắt đầu — bạn hãy chọn "Vào xem cổ vũ" để xem trực tiếp nhé!'
              : 'Trận đấu đã bắt đầu nên không nhận thêm người chơi mới.',
            HttpStatus.CONFLICT,
          );
        } else if (currentActivePlayers >= lockedRoom.max_players) {
          throw new DomainException(
            'ROOM_FULL',
            lockedRoom.allow_spectators
              ? 'Phòng đã đủ người thi đấu — bạn vẫn có thể chọn "Vào xem cổ vũ" để xem trực tiếp nhé!'
              : 'Phòng đã đủ số lượng người chơi tối đa.',
            HttpStatus.CONFLICT,
          );
        }
      }

      const memberRow = existingMember
        ? await tx.roomMember.update({
            where: { id: existingMember.id },
            data: {
              status: 'active',
              role: targetRole,
              leftAt: null,
            },
          })
        : await tx.roomMember.create({
            data: {
              roomId: lockedRoom.id,
              playerId: resolvedPlayer.id,
              role: targetRole,
              status: 'active',
              isReady: false,
            },
          });

      const tournament = await tx.tournament.findUnique({
        where: { roomId: lockedRoom.id },
        select: { id: true },
      });

      const finalActivePlayers =
        !isAlreadyCompetitor && targetRole !== 'spectator'
          ? currentActivePlayers + 1
          : currentActivePlayers;

      return {
        issuedGuestJwt,
        autoSeatedAsSpectator,
        player: resolvedPlayer,
        room: {
          id: lockedRoom.id,
          roomCode: lockedRoom.room_code,
          name: lockedRoom.name,
          description: lockedRoom.description,
          playMode: lockedRoom.play_mode,
          visibility: lockedRoom.visibility,
          hasPassword: Boolean(lockedRoom.password_hash),
          status: lockedRoom.status,
          maxPlayers: lockedRoom.max_players,
          activePlayers: finalActivePlayers,
          allowGuests: lockedRoom.allow_guests,
          allowSpectators: lockedRoom.allow_spectators,
          ownerPlayerId: lockedRoom.owner_player_id,
          tournamentId: tournament?.id ?? null,
          viewerRole: memberRow.role,
          createdAt: lockedRoom.created_at.toISOString(),
        },
        membership: {
          memberId: memberRow.id,
          playerId: resolvedPlayer.id,
          displayName: resolvedPlayer.displayName,
          avatarUrl: resolvedPlayer.avatarUrl,
          isGuest: resolvedPlayer.isGuest,
          role: memberRow.role,
          status: memberRow.status,
          isReady: memberRow.isReady,
          joinedAt: memberRow.joinedAt.toISOString(),
        },
      };
    });

    this.realtimeBus.emitToRoom(
      joinedResult.room.id,
      'room:member:joined',
      joinedResult.membership,
    );
    return joinedResult;
  }

  async getRoomSummary(roomId: string, viewer: AuthenticatedActor | null): Promise<RoomSummary> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');

    const room = await this.prismaService.db.room.findUnique({
      where: { id: roomId },
      include: {
        tournament: { select: { id: true } },
      },
    });

    if (!room) {
      throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
    }

    const viewerMembership = viewer
      ? await this.prismaService.db.roomMember.findUnique({
          where: {
            roomId_playerId: { roomId: room.id, playerId: viewer.player.id },
          },
          select: { role: true, status: true },
        })
      : null;

    const isActiveMember = viewerMembership?.status === 'active';
    if (room.visibility !== 'public' && !isActiveMember && !isPlatformAdmin(viewer)) {
      throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
    }

    const activePlayers = await this.prismaService.db.roomMember.count({
      where: { roomId: room.id, status: 'active', role: { not: 'spectator' } },
    });

    return {
      id: room.id,
      roomCode: room.roomCode,
      name: room.name,
      description: room.description,
      playMode: room.playMode,
      visibility: room.visibility,
      hasPassword: Boolean(room.passwordHash),
      status: room.status,
      maxPlayers: room.maxPlayers,
      activePlayers,
      allowGuests: room.allowGuests,
      allowSpectators: room.allowSpectators,
      ownerPlayerId: room.ownerPlayerId,
      tournamentId: room.tournament?.id ?? null,
      viewerRole: isActiveMember ? (viewerMembership?.role ?? null) : null,
      createdAt: room.createdAt.toISOString(),
    };
  }

  async listRoomMembers(
    roomId: string,
    viewer: AuthenticatedActor | null,
    query: RoomMembersQuery,
  ): Promise<{ readonly items: RoomMemberPublic[]; readonly nextCursor: string | null }> {
    await this.getRoomSummary(roomId, viewer);

    const rows = await this.prismaService.db.roomMember.findMany({
      where: { roomId, status: 'active' },
      include: {
        player: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
            authUserId: true,
          },
        },
      },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > query.limit;
    const slice = hasMore ? rows.slice(0, query.limit) : rows;
    const nextCursor = hasMore ? (slice[slice.length - 1]?.id ?? null) : null;

    return {
      nextCursor,
      items: slice.map((m) => ({
        memberId: m.id,
        playerId: m.player.id,
        displayName: m.player.displayName,
        avatarUrl: m.player.avatarUrl,
        isGuest: m.player.authUserId === null,
        role: m.role,
        status: m.status,
        isReady: m.isReady,
        joinedAt: m.joinedAt.toISOString(),
      })),
    };
  }

  async leaveRoom(roomId: string, actor: AuthenticatedActor): Promise<RoomMemberPublic> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');

    const membership = await this.prismaService.db.roomMember.findUnique({
      where: { roomId_playerId: { roomId, playerId: actor.player.id } },
      include: {
        player: { select: { id: true, displayName: true, avatarUrl: true, authUserId: true } },
      },
    });

    if (!membership || membership.status !== 'active') {
      throw new DomainException(
        'MEMBER_NOT_FOUND',
        'Bạn hiện không ở trong phòng này.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (membership.role === 'owner') {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Chủ phòng (Owner) không thể rời phòng trực tiếp; vui lòng đóng phòng.',
        HttpStatus.CONFLICT,
      );
    }

    const updated = await this.prismaService.db.roomMember.update({
      where: { id: membership.id },
      data: { status: 'left', isReady: false, leftAt: new Date() },
    });

    const leftMember: RoomMemberPublic = {
      memberId: updated.id,
      playerId: membership.player.id,
      displayName: membership.player.displayName,
      avatarUrl: membership.player.avatarUrl,
      isGuest: membership.player.authUserId === null,
      role: updated.role,
      status: updated.status,
      isReady: updated.isReady,
      joinedAt: updated.joinedAt.toISOString(),
    };

    this.realtimeBus.emitToRoom(roomId, 'room:member:left', {
      roomId,
      playerId: actor.player.id,
      reason: 'left',
    });

    return leftMember;
  }

  async closeRoom(
    roomId: string,
    actor: AuthenticatedActor,
    reason: string | undefined,
    requestId: string,
  ): Promise<RoomSummary> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');

    const room = await this.prismaService.db.room.findUnique({
      where: { id: roomId },
      include: { tournament: { select: { id: true, status: true } } },
    });

    if (!room) {
      throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
    }

    const isOwner = room.ownerPlayerId === actor.player.id;
    const isAdmin = isPlatformAdmin(actor);
    if (!isOwner && !isAdmin) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Chỉ Chủ phòng (Owner) hoặc Admin mới có quyền đóng phòng.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (room.status === 'cancelled' || room.status === 'finished') {
      return this.getRoomSummary(room.id, actor);
    }

    await this.prismaService.db.$transaction(async (tx) => {
      await tx.room.update({
        where: { id: room.id },
        data: { status: 'cancelled', closedAt: new Date() },
      });

      if (room.tournament) {
        if (room.tournament.status !== 'completed') {
          await tx.tournament.update({
            where: { id: room.tournament.id },
            data: { status: 'cancelled' },
          });
        }
        // Purge heavy session/match/attempt rows immediately to keep DB lightweight
        await tx.tournamentStage.deleteMany({
          where: { tournamentId: room.tournament.id },
        });
        await tx.tournamentParticipant.deleteMany({
          where: { tournamentId: room.tournament.id },
        });
      }

      if (!actor.player.isGuest) {
        await this.auditService.record(
          {
            actorPlayerId: actor.player.id,
            actorAuthUserId: actor.authUserId,
            actorType: isAdmin && !isOwner ? 'admin' : 'player',
            roomId: room.id,
            tournamentId: room.tournament?.id ?? null,
            action: 'ROOM_CLOSED',
            reason: reason ?? 'Closed by host/admin',
            requestId,
          },
          tx,
        );
      }
    });

    const closedSummary = await this.getRoomSummary(room.id, actor);

    // For ephemeral Guest-hosted rooms, delete the room record completely so 0 bytes remain in DB
    if (actor.player.isGuest) {
      await this.prismaService.db.room.delete({ where: { id: room.id } }).catch(() => undefined);
    }

    this.realtimeBus.emitToRoom(room.id, 'tournament:updated', {
      roomId: room.id,
      status: 'cancelled',
    });
    return closedSummary;
  }

  async switchSeat(
    roomId: string,
    actor: AuthenticatedActor,
    seat: 'player' | 'spectator',
  ): Promise<RoomMemberPublic> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');

    const switched = await this.prismaService.db.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<LockedRoomRow[]>`
        SELECT id, room_code, name, description, visibility, password_hash,
               owner_player_id, play_mode, status, max_players,
               allow_guests, allow_spectators, created_at
        FROM rooms
        WHERE id = ${roomId}::uuid
        FOR UPDATE
      `;
      const lockedRoom = lockedRows[0];
      if (!lockedRoom) {
        throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
      }

      if (lockedRoom.status !== 'waiting') {
        throw new DomainException(
          'STAGE_INVALID_STATE',
          'Ván đấu đang diễn ra — hãy đợi hết ván để đổi ghế nhé!',
          HttpStatus.CONFLICT,
        );
      }

      const member = await tx.roomMember.findUnique({
        where: { roomId_playerId: { roomId, playerId: actor.player.id } },
        include: {
          player: { select: { id: true, displayName: true, avatarUrl: true, authUserId: true } },
        },
      });

      if (!member || member.status !== 'active') {
        throw new DomainException(
          'MEMBER_NOT_FOUND',
          'Bạn hiện không ở trong phòng này.',
          HttpStatus.NOT_FOUND,
        );
      }

      const desiredRole: RoomMemberRole =
        seat === 'spectator'
          ? 'spectator'
          : lockedRoom.owner_player_id === actor.player.id
            ? 'owner'
            : 'player';

      if (member.role === desiredRole) {
        return {
          memberId: member.id,
          playerId: member.player.id,
          displayName: member.player.displayName,
          avatarUrl: member.player.avatarUrl,
          isGuest: member.player.authUserId === null,
          role: member.role,
          status: member.status,
          isReady: member.isReady,
          joinedAt: member.joinedAt.toISOString(),
        };
      }

      if (seat === 'spectator' && !lockedRoom.allow_spectators) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Phòng này không bật chế độ ngồi xem.',
          HttpStatus.FORBIDDEN,
        );
      }

      if (seat === 'player' && member.role === 'spectator') {
        const currentPlayers = await tx.roomMember.count({
          where: {
            roomId: lockedRoom.id,
            status: 'active',
            role: { not: 'spectator' },
          },
        });
        if (currentPlayers >= lockedRoom.max_players) {
          throw new DomainException(
            'ROOM_FULL',
            'Ghế thi đấu vừa đầy mất rồi — bạn đợi lượt sau nhé!',
            HttpStatus.CONFLICT,
          );
        }
      }

      const updated = await tx.roomMember.update({
        where: { id: member.id },
        data: {
          role: desiredRole,
          isReady: desiredRole === 'owner',
        },
      });

      return {
        memberId: updated.id,
        playerId: member.player.id,
        displayName: member.player.displayName,
        avatarUrl: member.player.avatarUrl,
        isGuest: member.player.authUserId === null,
        role: updated.role,
        status: updated.status,
        isReady: updated.isReady,
        joinedAt: updated.joinedAt.toISOString(),
      };
    });

    this.realtimeBus.emitToRoom(roomId, 'room:member:updated', switched);
    this.realtimeBus.emitToRoom(roomId, 'tournament:updated', { roomId });
    return switched;
  }

  async moderateMember(params: {
    readonly roomId: string;
    readonly targetPlayerId: string;
    readonly actor: AuthenticatedActor;
    readonly action: 'kick' | 'ban';
    readonly reason: string | undefined;
    readonly requestId: string;
  }): Promise<RoomMemberPublic> {
    const { roomId, targetPlayerId, actor, action, reason, requestId } = params;
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');
    assertValidUuid(targetPlayerId, 'MEMBER_NOT_FOUND');

    const moderated = await this.prismaService.db.$transaction(async (tx) => {
      const [room, actorMember, targetMember] = await Promise.all([
        tx.room.findUnique({ where: { id: roomId }, select: { id: true, ownerPlayerId: true } }),
        tx.roomMember.findUnique({
          where: { roomId_playerId: { roomId, playerId: actor.player.id } },
          select: { role: true, status: true },
        }),
        tx.roomMember.findUnique({
          where: { roomId_playerId: { roomId, playerId: targetPlayerId } },
          include: {
            player: { select: { id: true, displayName: true, avatarUrl: true, authUserId: true } },
          },
        }),
      ]);

      if (!room) {
        throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
      }

      const isAdmin = isPlatformAdmin(actor);
      const actorRole = actorMember?.status === 'active' ? actorMember.role : null;

      if (action === 'ban') {
        if (actorRole !== 'owner' && !isAdmin) {
          throw new DomainException(
            'ROLE_FORBIDDEN',
            'Chỉ Chủ phòng (Owner) hoặc Admin mới có quyền cấm (ban) thành viên.',
            HttpStatus.FORBIDDEN,
          );
        }
      } else if (actorRole !== 'owner' && actorRole !== 'co_host' && !isAdmin) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Bạn không có quyền mời thành viên rời phòng.',
          HttpStatus.FORBIDDEN,
        );
      }

      if (!targetMember) {
        throw new DomainException(
          'MEMBER_NOT_FOUND',
          'Không tìm thấy thành viên trong phòng.',
          HttpStatus.NOT_FOUND,
        );
      }

      if (targetMember.role === 'owner') {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Không thể kick hoặc ban Chủ phòng (Owner).',
          HttpStatus.FORBIDDEN,
        );
      }

      if (actorRole === 'co_host' && targetMember.role === 'co_host' && !isAdmin) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Co-host không được phép tác động lên Co-host khác.',
          HttpStatus.FORBIDDEN,
        );
      }

      const nextStatus = action === 'ban' ? 'banned' : 'kicked';
      const updated = await tx.roomMember.update({
        where: { id: targetMember.id },
        data: {
          status: nextStatus,
          isReady: false,
          leftAt: new Date(),
        },
      });

      await this.auditService.record(
        {
          actorPlayerId: actor.player.id,
          actorAuthUserId: actor.authUserId,
          actorType: isAdmin && !actorRole ? 'admin' : 'player',
          roomId: room.id,
          action: action === 'ban' ? 'ROOM_MEMBER_BANNED' : 'ROOM_MEMBER_KICKED',
          reason: reason ?? null,
          metadata: {
            targetPlayerId: targetMember.playerId,
            previousRole: targetMember.role,
          } satisfies Prisma.InputJsonObject,
          requestId,
        },
        tx,
      );

      return {
        memberId: updated.id,
        playerId: targetMember.player.id,
        displayName: targetMember.player.displayName,
        avatarUrl: targetMember.player.avatarUrl,
        isGuest: targetMember.player.authUserId === null,
        role: updated.role,
        status: updated.status,
        isReady: updated.isReady,
        joinedAt: updated.joinedAt.toISOString(),
      };
    });

    this.realtimeBus.emitToRoom(roomId, 'room:member:left', {
      roomId,
      playerId: targetPlayerId,
      reason: action === 'ban' ? 'banned' : 'kicked',
    });
    return moderated;
  }

  async updateMemberRole(params: {
    readonly roomId: string;
    readonly targetPlayerId: string;
    readonly newRole: AssignableRoomRole;
    readonly actor: AuthenticatedActor;
    readonly requestId: string;
  }): Promise<RoomMemberPublic> {
    const { roomId, targetPlayerId, newRole, actor, requestId } = params;
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');
    assertValidUuid(targetPlayerId, 'MEMBER_NOT_FOUND');

    const roleUpdated = await this.prismaService.db.$transaction(async (tx) => {
      const [room, targetMember] = await Promise.all([
        tx.room.findUnique({ where: { id: roomId }, select: { id: true, ownerPlayerId: true } }),
        tx.roomMember.findUnique({
          where: { roomId_playerId: { roomId, playerId: targetPlayerId } },
          include: {
            player: { select: { id: true, displayName: true, avatarUrl: true, authUserId: true } },
          },
        }),
      ]);

      if (!room) {
        throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
      }

      const isOwner = room.ownerPlayerId === actor.player.id;
      const isSuperAdmin = actor.platformRoles.includes('super_admin');
      if (!isOwner && !isSuperAdmin) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Chỉ Chủ phòng (Owner) mới được cấp hoặc thu hồi vai trò trong phòng.',
          HttpStatus.FORBIDDEN,
        );
      }

      if (!targetMember || targetMember.status !== 'active') {
        throw new DomainException(
          'MEMBER_NOT_FOUND',
          'Không tìm thấy thành viên đang hoạt động trong phòng.',
          HttpStatus.NOT_FOUND,
        );
      }

      if (targetMember.role === 'owner') {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Không thể thay đổi vai trò của Chủ phòng (Owner).',
          HttpStatus.FORBIDDEN,
        );
      }

      if (newRole === 'co_host' && targetMember.player.authUserId === null) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Không thể cấp quyền Co-host cho người chơi Khách (Guest); thành viên phải có tài khoản.',
          HttpStatus.FORBIDDEN,
        );
      }

      const updated = await tx.roomMember.update({
        where: { id: targetMember.id },
        data: { role: newRole },
      });

      await this.auditService.record(
        {
          actorPlayerId: actor.player.id,
          actorAuthUserId: actor.authUserId,
          actorType: isSuperAdmin && !isOwner ? 'admin' : 'player',
          roomId: room.id,
          action: 'ROOM_MEMBER_ROLE_UPDATED',
          metadata: {
            targetPlayerId: targetMember.playerId,
            previousRole: targetMember.role,
            newRole,
          } satisfies Prisma.InputJsonObject,
          requestId,
        },
        tx,
      );

      return {
        memberId: updated.id,
        playerId: targetMember.player.id,
        displayName: targetMember.player.displayName,
        avatarUrl: targetMember.player.avatarUrl,
        isGuest: targetMember.player.authUserId === null,
        role: updated.role,
        status: updated.status,
        isReady: updated.isReady,
        joinedAt: updated.joinedAt.toISOString(),
      };
    });

    this.realtimeBus.emitToRoom(roomId, 'room:member:updated', roleUpdated);
    return roleUpdated;
  }

  async setMemberReady(
    roomId: string,
    actor: AuthenticatedActor,
    ready: boolean,
  ): Promise<RoomMemberPublic> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');

    const [room, membership] = await Promise.all([
      this.prismaService.db.room.findUnique({
        where: { id: roomId },
        select: { id: true, status: true },
      }),
      this.prismaService.db.roomMember.findUnique({
        where: { roomId_playerId: { roomId, playerId: actor.player.id } },
        include: {
          player: { select: { id: true, displayName: true, avatarUrl: true, authUserId: true } },
        },
      }),
    ]);

    if (!room) {
      throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
    }
    if (room.status === 'cancelled' || room.status === 'finished' || room.status === 'expired') {
      throw new DomainException('ROOM_CLOSED', 'Phòng đã đóng.', HttpStatus.CONFLICT);
    }
    if (!membership || membership.status !== 'active') {
      throw new DomainException(
        'MEMBER_NOT_FOUND',
        'Bạn hiện không ở trong phòng này.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (membership.role === 'spectator') {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Khán giả không tham gia điểm danh sẵn sàng thi đấu.',
        HttpStatus.FORBIDDEN,
      );
    }

    const updated = await this.prismaService.db.roomMember.update({
      where: { id: membership.id },
      data: { isReady: ready },
    });

    const memberPublic: RoomMemberPublic = {
      memberId: updated.id,
      playerId: membership.player.id,
      displayName: membership.player.displayName,
      avatarUrl: membership.player.avatarUrl,
      isGuest: membership.player.authUserId === null,
      role: updated.role,
      status: updated.status,
      isReady: updated.isReady,
      joinedAt: updated.joinedAt.toISOString(),
    };

    this.realtimeBus.emitToRoom(roomId, 'room:member:updated', memberPublic);
    return memberPublic;
  }

  async getRoomSnapshot(
    target: { readonly roomId?: string; readonly roomCode?: string },
    viewer: AuthenticatedActor | null,
  ): Promise<RoomSnapshot> {
    let resolvedRoomId = target.roomId;
    if (!resolvedRoomId && target.roomCode) {
      const byCode = await this.prismaService.db.room.findUnique({
        where: { roomCode: target.roomCode },
        select: { id: true },
      });
      if (!byCode) {
        throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
      }
      resolvedRoomId = byCode.id;
    }

    if (!resolvedRoomId) {
      throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
    }
    assertValidUuid(resolvedRoomId, 'ROOM_NOT_FOUND');

    // Single parallel DB round-trip instead of sequential getRoomSummary + listRoomMembers waterfalls
    const [room, memberRows, tournamentRow] = await Promise.all([
      this.prismaService.db.room.findUnique({
        where: { id: resolvedRoomId },
      }),
      this.prismaService.db.roomMember.findMany({
        where: { roomId: resolvedRoomId, status: 'active' },
        include: {
          player: {
            select: {
              id: true,
              displayName: true,
              avatarUrl: true,
              authUserId: true,
            },
          },
        },
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        take: 100,
      }),
      this.prismaService.db.tournament.findUnique({
        where: { roomId: resolvedRoomId },
        include: {
          stages: {
            orderBy: { stageNumber: 'asc' },
            include: {
              gameVersion: {
                include: {
                  game: { select: { gameKey: true, name: true } },
                },
              },
            },
          },
          participants: {
            where: { finalRank: 1 },
            take: 1,
            include: { player: { select: { id: true, displayName: true } } },
          },
        },
      }),
    ]);

    if (!room) {
      throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
    }

    let viewerRole: RoomMemberRole | null = null;
    if (viewer) {
      const inSlice = memberRows.find((m) => m.playerId === viewer.player.id);
      if (inSlice) {
        viewerRole = inSlice.role;
      } else if (memberRows.length === 100) {
        const extraLookup = await this.prismaService.db.roomMember.findUnique({
          where: { roomId_playerId: { roomId: room.id, playerId: viewer.player.id } },
          select: { role: true, status: true },
        });
        if (extraLookup?.status === 'active') {
          viewerRole = extraLookup.role;
        }
      }
    }

    if (room.visibility !== 'public' && viewerRole === null && !isPlatformAdmin(viewer)) {
      throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
    }

    const activePlayers =
      memberRows.length < 100
        ? memberRows.filter((m) => m.role !== 'spectator').length
        : await this.prismaService.db.roomMember.count({
            where: { roomId: room.id, status: 'active', role: { not: 'spectator' } },
          });

    const members: RoomMemberPublic[] = memberRows.map((m) => ({
      memberId: m.id,
      playerId: m.player.id,
      displayName: m.player.displayName,
      avatarUrl: m.player.avatarUrl,
      isGuest: m.player.authUserId === null,
      role: m.role,
      status: m.status,
      isReady: m.isReady,
      joinedAt: m.joinedAt.toISOString(),
    }));

    const roomSummary: RoomSummary = {
      id: room.id,
      roomCode: room.roomCode,
      name: room.name,
      description: room.description,
      playMode: room.playMode,
      visibility: room.visibility,
      hasPassword: Boolean(room.passwordHash),
      status: room.status,
      maxPlayers: room.maxPlayers,
      activePlayers,
      allowGuests: room.allowGuests,
      allowSpectators: room.allowSpectators,
      ownerPlayerId: room.ownerPlayerId,
      tournamentId: tournamentRow?.id ?? null,
      viewerRole,
      createdAt: room.createdAt.toISOString(),
    };

    let tournamentBrief: TournamentBrief | null = null;
    let currentStage: StageBrief | null = null;

    if (tournamentRow) {
      const stages: StageBrief[] = tournamentRow.stages.map((s) => ({
        id: s.id,
        stageNumber: s.stageNumber,
        name: s.name,
        stageType: s.stageType,
        participantFormat: s.participantFormat,
        status: s.status,
        gameVersionId: s.gameVersionId,
        gameKey: s.gameVersion.game.gameKey,
        gameName: s.gameVersion.game.name,
        gameVersion: s.gameVersion.version,
        durationSeconds: s.durationSeconds,
        maxAttempts: s.maxAttempts,
        scheduledStartAt: s.scheduledStartAt ? s.scheduledStartAt.toISOString() : null,
        startedAt: s.startedAt ? s.startedAt.toISOString() : null,
        deadlineAt: s.deadlineAt ? s.deadlineAt.toISOString() : null,
        completedAt: s.completedAt ? s.completedAt.toISOString() : null,
      }));

      currentStage =
        stages.find(
          (s) =>
            s.status === 'countdown' ||
            s.status === 'running' ||
            s.status === 'paused' ||
            s.status === 'closing',
        ) ??
        stages.find((s) => s.status === 'ready' || s.status === 'draft') ??
        stages[stages.length - 1] ??
        null;

      const champion = tournamentRow.participants[0]?.player ?? null;
      tournamentBrief = {
        id: tournamentRow.id,
        title: tournamentRow.title,
        playMode: tournamentRow.playMode,
        status: tournamentRow.status,
        currentStageNumber: currentStage?.stageNumber ?? null,
        winnerPlayerId: champion?.id ?? null,
        winnerDisplayName: champion?.displayName ?? null,
        stages,
      };
    }

    return {
      room: roomSummary,
      members,
      onlinePlayerIds: this.realtimeBus.getOnlinePlayerIds(resolvedRoomId),
      tournament: tournamentBrief,
      currentStage,
      serverNow: new Date().toISOString(),
    };
  }
}
