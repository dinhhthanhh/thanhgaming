import { randomInt, randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Prisma, RoomMemberRole } from '@prisma/client';
import {
  type AdvancementRule,
  type AssignableRoomRole,
  type CreateRoomRequest,
  type JoinRoomRequest,
  type PlayerIdentity,
  type PublicRoomListItem,
  type PublicRoomsQuery,
  type RoomMemberPublic,
  type RoomMembersQuery,
  RoomSeriesScoreEntrySchema,
  type RoomSeriesScoreEntry,
  type RoomSnapshot,
  type RoomSummary,
  type SeatChangeRequestKind,
  type SeatChangeRequestPublic,
  STAGE_TYPE_BY_PLAY_MODE,
  type StageBrief,
  type TournamentBrief,
  validateModeCompatibility,
} from '@thanhgaming/contracts';
import { DomainException } from '../../common/errors/domain.exception.js';
import type { AuthenticatedActor } from '../../common/http/request-context.js';
import { PasswordHasherService } from '../../common/security/password-hasher.js';
import { RateLimiterService } from '../../common/security/rate-limiter.service.js';
import { PrismaService } from '../../database/prisma.module.js';
import { AuditService } from '../audit/audit.module.js';
import { AuthService, generateRandomUserName, isBotTokenHash } from '../auth/auth.service.js';
import { GameRegistryService } from '../engines/game-registry.service.js';
import { RealtimeEventsBus } from '../realtime/realtime-bus.service.js';

const ROOM_TTL_MS = 3 * 60 * 60 * 1000;
const EPHEMERAL_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
const SEAT_REQUEST_TTL_MS = 60 * 1000;

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 8;
const BOT_NAME_POOL = [
  'Bot Cáo Tinh Ranh',
  'Bot Mèo Thần Tài',
  'Bot Kỳ Vương',
  'Bot Sấm Chớp',
  'Bot Rồng Nhỏ',
  'Bot Cú Đêm',
] as const;
const UUID_FORMAT_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function generateRoomCode(): string {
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

function asObj(val: unknown): Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

export interface ParsedRoomSettings {
  readonly isBracket: boolean;
  readonly turnDurationSeconds: number;
  readonly seriesScores: RoomSeriesScoreEntry[];
}

export function parseRoomSettings(raw: unknown): ParsedRoomSettings {
  const obj = asObj(raw);
  const isBracket = obj['isBracket'] === true;
  const rawTurn = obj['turnDurationSeconds'];
  const turnDurationSeconds =
    typeof rawTurn === 'number' && Number.isFinite(rawTurn)
      ? Math.min(90, Math.max(10, Math.round(rawTurn)))
      : 25;
  const rawScores = Array.isArray(obj['seriesScores']) ? obj['seriesScores'] : [];
  const seriesScores: RoomSeriesScoreEntry[] = [];
  for (const item of rawScores) {
    const parsed = RoomSeriesScoreEntrySchema.safeParse(item);
    if (parsed.success) {
      seriesScores.push(parsed.data);
    }
  }
  return { isBracket, turnDurationSeconds, seriesScores };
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
  readonly settings?: unknown;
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
    @Inject(GameRegistryService) private readonly gameRegistry: GameRegistryService,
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
    const abandonedWaitingCutoff = new Date(now.getTime() - 20 * 60 * 1000);

    // Auto-expire abandoned waiting rooms idle > 20m with 0 live Socket.IO viewers
    const staleWaitingRooms = await this.prismaService.db.room.findMany({
      where: {
        status: 'waiting',
        createdAt: { lt: abandonedWaitingCutoff },
      },
      include: {
        owner: { select: { authUserId: true } },
      },
      take: 30,
    });
    for (const r of staleWaitingRooms) {
      if (this.realtimeBus.getOnlinePlayerIds(r.id).length > 0) continue;
      if (r.owner.authUserId === null) {
        await this.prismaService.db.room.delete({ where: { id: r.id } }).catch(() => undefined);
      } else {
        await this.prismaService.db.room
          .update({
            where: { id: r.id },
            data: { status: 'expired', closedAt: now },
          })
          .catch(() => undefined);
      }
      this.realtimeBus.clearAllSeatRequestsForRoom(r.id);
    }

    await this.prismaService.db.room.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { status: { in: ['cancelled', 'expired'] } }],
      },
    });

    await this.prismaService.db.player.deleteMany({
      where: {
        authUserId: null,
        OR: [{ createdAt: { lt: guestCutoff } }, { guestTokenHash: { startsWith: 'bot:' } }],
        ownedRooms: { none: {} },
        roomMemberships: { none: {} },
      },
    });
  }

  async getMyActiveHostedRoom(viewer: AuthenticatedActor | null): Promise<RoomSummary | null> {
    if (!viewer) {
      return null;
    }
    const now = new Date();
    const activeRooms = await this.prismaService.db.room.findMany({
      where: {
        ownerPlayerId: viewer.player.id,
        status: { in: ['draft', 'waiting', 'running'] },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });
    const first = activeRooms[0];
    if (!first) {
      return null;
    }
    return this.getRoomSummary(first.id, viewer);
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

      const now = new Date();
      const activeOwnedRooms = await this.prismaService.db.room.findMany({
        where: {
          ownerPlayerId: existingActor.player.id,
          status: { in: ['draft', 'waiting', 'running'] },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });
      if (activeOwnedRooms.length > 0) {
        if (!input.replaceExisting) {
          const first = activeOwnedRooms[0]!;
          throw new DomainException(
            'ROOM_HOST_LIMIT_EXCEEDED',
            `Bạn đang làm Chủ phòng của "${first.name}" (Mã: ${first.roomCode}). Mỗi người chỉ được mở tối đa 1 phòng cùng lúc — hãy vào lại hoặc hủy phòng cũ trước!`,
            HttpStatus.CONFLICT,
            {
              existingRoomId: first.id,
              existingRoomCode: first.roomCode,
              existingRoomName: first.name,
              existingRoomStatus: first.status,
            },
          );
        }
        for (const oldRoom of activeOwnedRooms) {
          await this.closeRoom(oldRoom.id, existingActor, 'Tự động hủy để mở phòng mới', requestId);
        }
      }
    }

    // Pre-validate atomic initialStages & game-specific seat bounds BEFORE opening DB transaction
    const preparedStages: {
      readonly stageNumber: number;
      readonly name: string;
      readonly gameVersionId: string;
      readonly stageType: 'head_to_head_bracket' | 'completion_elimination' | 'score_leaderboard';
      readonly participantFormat:
        'solo' | 'one_vs_one' | 'two_vs_two' | 'free_for_all' | 'team_vs_team';
      readonly durationSeconds: number;
      readonly maxAttempts: number;
      readonly gameConfig: Record<string, unknown>;
      readonly scoringRule: Record<string, unknown>;
      readonly advancementRule: AdvancementRule;
    }[] = [];

    let resolvedMaxPlayers = input.maxPlayers ?? 100;
    const effectiveAllowSpectators =
      input.playMode === 'head_to_head' ? true : input.allowSpectators;

    if (input.initialStages && input.initialStages.length > 0) {
      if (input.playMode === 'head_to_head' && input.initialStages.length > 1) {
        throw new DomainException(
          'VALIDATION_ERROR',
          'Phòng Đối kháng / Bàn nhiều người chỉ cấu hình 1 trò chơi cố định cho bàn đó.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }

      const stageType = STAGE_TYPE_BY_PLAY_MODE[input.playMode];

      for (let idx = 0; idx < input.initialStages.length; idx += 1) {
        const stInput = input.initialStages[idx]!;
        const gv = await this.prismaService.db.gameVersion.findUnique({
          where: { id: stInput.gameVersionId },
          include: { game: { select: { gameKey: true, name: true, isActive: true } } },
        });

        if (!gv || !gv.isPublished || !gv.game.isActive) {
          throw new DomainException(
            'NOT_FOUND',
            'Phiên bản trò chơi đã chọn không khả dụng.',
            HttpStatus.NOT_FOUND,
          );
        }

        const compat = validateModeCompatibility({
          roomPlayMode: input.playMode,
          stagePlayMode: input.playMode,
          stageType,
          participantFormat: stInput.participantFormat,
          supportedPlayModes: gv.supportedPlayModes,
          supportedFormats: gv.supportedFormats,
        });

        if (!compat.valid) {
          throw new DomainException(
            compat.code === 'PARTICIPANT_FORMAT_UNSUPPORTED'
              ? 'PARTICIPANT_FORMAT_UNSUPPORTED'
              : 'GAME_MODE_INCOMPATIBLE',
            compat.message,
            HttpStatus.UNPROCESSABLE_ENTITY,
          );
        }

        if (idx === 0) {
          if (input.maxPlayers === undefined) {
            if (input.playMode === 'head_to_head') {
              resolvedMaxPlayers =
                stInput.participantFormat === 'free_for_all'
                  ? gv.maxPlayers
                  : input.isBracket
                    ? 32
                    : 2;
            } else {
              resolvedMaxPlayers = Math.min(1000, Math.max(1, gv.maxPlayers));
            }
          }

          if (input.playMode === 'head_to_head') {
            if (stInput.participantFormat === 'free_for_all') {
              if (resolvedMaxPlayers < gv.minPlayers || resolvedMaxPlayers > gv.maxPlayers) {
                throw new DomainException(
                  'PLAYER_COUNT_OUT_OF_RANGE',
                  `Trò chơi ${gv.game.name} yêu cầu số ghế tối đa từ ${gv.minPlayers} đến ${gv.maxPlayers} người.`,
                  HttpStatus.UNPROCESSABLE_ENTITY,
                );
              }
            } else if (stInput.participantFormat === 'one_vs_one') {
              if (input.isBracket) {
                if (resolvedMaxPlayers < 4 || resolvedMaxPlayers > 64) {
                  throw new DomainException(
                    'PLAYER_COUNT_OUT_OF_RANGE',
                    'Giải đấu nhánh loại trực tiếp 1v1 yêu cầu từ 4 đến 64 người tham gia.',
                    HttpStatus.UNPROCESSABLE_ENTITY,
                  );
                }
              } else if (resolvedMaxPlayers !== 2) {
                throw new DomainException(
                  'PLAYER_COUNT_OUT_OF_RANGE',
                  `Bàn đấu tay đôi ${gv.game.name} cố định trần 2 ghế chơi (bật Giải đấu nhánh nếu muốn mở tối đa 32 người).`,
                  HttpStatus.UNPROCESSABLE_ENTITY,
                );
              }
            }
          } else if (resolvedMaxPlayers < 1 || resolvedMaxPlayers > 1000) {
            throw new DomainException(
              'PLAYER_COUNT_OUT_OF_RANGE',
              'Số người chơi tối đa của phòng giải đấu phải từ 1 đến 1000.',
              HttpStatus.UNPROCESSABLE_ENTITY,
            );
          }
        }

        const validatedConfig = this.gameRegistry.validateStageGameConfig(
          gv.game.gameKey,
          gv.version,
          input.playMode,
          { ...asObj(gv.defaultConfig), ...stInput.gameConfig },
        );

        const defaultAdvancement: AdvancementRule =
          input.playMode === 'head_to_head'
            ? { type: 'bracket_winner' }
            : idx === input.initialStages.length - 1
              ? { type: 'top_n', value: 1 }
              : { type: 'top_percent', value: 50 };

        const scoringRule =
          input.playMode === 'score_attack'
            ? {
                primaryMetric: 'score',
                direction: 'desc',
                aggregation: stInput.scoreAggregation ?? 'best',
              }
            : input.playMode === 'elimination'
              ? { primaryMetric: 'elapsedMs', direction: 'asc' }
              : { primaryMetric: 'match_win', direction: 'desc' };

        preparedStages.push({
          stageNumber: idx + 1,
          name: stInput.name,
          gameVersionId: gv.id,
          stageType,
          participantFormat: stInput.participantFormat,
          durationSeconds: stInput.durationSeconds,
          maxAttempts: input.playMode === 'head_to_head' ? 1 : stInput.maxAttempts,
          gameConfig: validatedConfig,
          scoringRule,
          advancementRule: stInput.advancementRule ?? defaultAdvancement,
        });
      }
    }

    // Hash password BEFORE opening DB transaction so Argon2id never holds a DB connection
    const passwordHash = input.password
      ? await this.passwordHasher.hashPassword(input.password)
      : null;

    const expiresAt = new Date(Date.now() + ROOM_TTL_MS);
    const roomSettings = {
      isBracket: input.isBracket,
      turnDurationSeconds: input.turnDurationSeconds,
      seriesScores: [] as RoomSeriesScoreEntry[],
    };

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
                isBot: false,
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
              maxPlayers: resolvedMaxPlayers,
              allowGuests: input.allowGuests,
              allowSpectators: effectiveAllowSpectators,
              settings: roomSettings as unknown as Prisma.InputJsonObject,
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

          for (const st of preparedStages) {
            await tx.tournamentStage.create({
              data: {
                tournamentId: tournament.id,
                stageNumber: st.stageNumber,
                name: st.name,
                gameVersionId: st.gameVersionId,
                stageType: st.stageType,
                playMode: input.playMode,
                participantFormat: st.participantFormat,
                durationSeconds: st.durationSeconds,
                maxAttempts: st.maxAttempts,
                gameConfig: st.gameConfig as Prisma.InputJsonObject,
                scoringRule: st.scoringRule as Prisma.InputJsonObject,
                advancementRule: st.advancementRule as Prisma.InputJsonObject,
                status: st.stageNumber === 1 ? 'ready' : 'draft',
              },
            });
          }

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
              isBracket: roomSettings.isBracket,
              turnDurationSeconds: roomSettings.turnDurationSeconds,
              seriesScores: [],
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
    const preflightRoom = await this.prismaService.db.room.findUnique({
      where: { roomCode: input.roomCode },
      select: { id: true, passwordHash: true, maxPlayers: true },
    });

    // Friends on the same Wi-Fi share an IP. Keep password attempts capped.
    const joinLimit =
      preflightRoom && !preflightRoom.passwordHash && preflightRoom.maxPlayers >= 10 ? 10 : 8;
    this.rateLimiter.consumeOrThrow(
      `room:join:code:${clientIp}:${input.roomCode}`,
      joinLimit,
      60_000,
      'Quá nhiều lần thử tham gia mã phòng này, vui lòng chờ 1 phút.',
    );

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
               allow_guests, allow_spectators, settings, created_at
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
            isBot: false,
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
          role: { notIn: ['spectator', 'referee'] },
        },
      });

      const isRoomOwnerPlayer = resolvedPlayer.id === lockedRoom.owner_player_id;
      let targetRole: RoomMemberRole = isAlreadyCompetitor
        ? existingMember.role
        : input.asSpectator
          ? 'spectator'
          : isRoomOwnerPlayer
            ? 'owner'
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

      const parsedSettings = parseRoomSettings(lockedRoom.settings);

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
          isBracket: parsedSettings.isBracket,
          turnDurationSeconds: parsedSettings.turnDurationSeconds,
          seriesScores: parsedSettings.seriesScores,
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
          isBot: false,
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
    const parsedSettings = parseRoomSettings(room.settings);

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
      isBracket: parsedSettings.isBracket,
      turnDurationSeconds: parsedSettings.turnDurationSeconds,
      seriesScores: parsedSettings.seriesScores,
      ownerPlayerId: room.ownerPlayerId,
      tournamentId: room.tournament?.id ?? null,
      viewerRole: isActiveMember ? (viewerMembership?.role ?? null) : null,
      createdAt: room.createdAt.toISOString(),
    };
  }

  async listPublicRooms(query: PublicRoomsQuery): Promise<PublicRoomListItem[]> {
    this.triggerBackgroundSweep();
    const now = new Date();
    const rooms = await this.prismaService.db.room.findMany({
      where: {
        visibility: 'public',
        status: { in: ['waiting', 'running'] },
        ...(query.playMode ? { playMode: query.playMode } : {}),
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      include: {
        owner: { select: { displayName: true } },
        members: {
          where: { status: 'active' },
          orderBy: { joinedAt: 'asc' },
          take: 30,
          select: {
            role: true,
            player: { select: { displayName: true } },
          },
        },
        _count: {
          select: {
            members: {
              where: { status: 'active', role: { notIn: ['spectator', 'referee'] } },
            },
          },
        },
        tournament: {
          include: {
            stages: {
              orderBy: { stageNumber: 'asc' },
              take: 1,
              include: {
                gameVersion: {
                  include: { game: { select: { gameKey: true, name: true } } },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: query.limit,
    });

    return rooms.map((r) => {
      const firstStage = r.tournament?.stages[0] ?? null;
      const seated = r.members.filter((m) => m.role !== 'spectator' && m.role !== 'referee');
      const spectators = r.members.filter((m) => m.role === 'spectator' || m.role === 'referee');
      return {
        id: r.id,
        roomCode: r.roomCode,
        name: r.name,
        playMode: r.playMode,
        participantFormat: firstStage?.participantFormat ?? null,
        gameKey: firstStage?.gameVersion.game.gameKey ?? null,
        gameName: firstStage?.gameVersion.game.name ?? null,
        status: r.status === 'running' ? 'running' : 'waiting',
        hasPassword: Boolean(r.passwordHash),
        activePlayers: r._count.members,
        maxPlayers: r.maxPlayers,
        allowSpectators: r.allowSpectators,
        ownerPlayerId: r.ownerPlayerId,
        hostDisplayName: r.owner.displayName,
        playerNames: seated.slice(0, 8).map((m) => m.player.displayName),
        spectatorCount: spectators.length,
        spectatorNames: spectators.slice(0, 8).map((m) => m.player.displayName),
        createdAt: r.createdAt.toISOString(),
      };
    });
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
            guestTokenHash: true,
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
      items: slice.map((m) => {
        const isBot = isBotTokenHash(m.player.guestTokenHash);
        return {
          memberId: m.id,
          playerId: m.player.id,
          displayName: m.player.displayName,
          avatarUrl: m.player.avatarUrl,
          isGuest: m.player.authUserId === null && !isBot,
          isBot,
          role: m.role,
          status: m.status,
          isReady: m.isReady,
          joinedAt: m.joinedAt.toISOString(),
        };
      }),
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

    const roomOwnerRow = await this.prismaService.db.room.findUnique({
      where: { id: roomId },
      select: { ownerPlayerId: true },
    });
    if (membership.role === 'owner' || roomOwnerRow?.ownerPlayerId === actor.player.id) {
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
      isBot: false,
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
    const remainingReqs = this.realtimeBus.clearSeatRequestsForPlayer(roomId, actor.player.id);
    this.realtimeBus.emitToRoom(roomId, 'room:seat_requests:updated', {
      roomId,
      requests: remainingReqs,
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

    const roomMembersBeforeClose = await this.prismaService.db.roomMember.findMany({
      where: { roomId: room.id, status: 'active' },
      include: {
        player: { select: { id: true, guestTokenHash: true } },
      },
    });
    const botPlayerIds = roomMembersBeforeClose
      .filter((m) => isBotTokenHash(m.player.guestTokenHash))
      .map((m) => m.player.id);

    const closedSummary = await this.getRoomSummary(room.id, actor);

    // For ephemeral Guest-hosted rooms, delete the room record completely so 0 bytes remain in DB
    if (actor.player.isGuest) {
      await this.prismaService.db.room.delete({ where: { id: room.id } }).catch(() => undefined);
    }

    if (botPlayerIds.length > 0) {
      await this.prismaService.db.player
        .deleteMany({ where: { id: { in: botPlayerIds } } })
        .catch(() => undefined);
    }

    this.realtimeBus.clearAllSeatRequestsForRoom(room.id);
    this.realtimeBus.emitToRoom(room.id, 'room:seat_requests:updated', {
      roomId: room.id,
      requests: [],
    });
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
          isBot: false,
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
        isBot: false,
        role: updated.role,
        status: updated.status,
        isReady: updated.isReady,
        joinedAt: updated.joinedAt.toISOString(),
      };
    });

    this.realtimeBus.emitToRoom(roomId, 'room:member:updated', switched);
    const remainingReqs = this.realtimeBus.clearSeatRequestsForPlayer(roomId, actor.player.id);
    this.realtimeBus.emitToRoom(roomId, 'room:seat_requests:updated', {
      roomId,
      requests: remainingReqs,
    });
    this.realtimeBus.emitToRoom(roomId, 'tournament:updated', { roomId });
    return switched;
  }

  async createSeatChangeRequest(
    roomId: string,
    actor: AuthenticatedActor,
    input: { readonly targetPlayerId: string; readonly kind: SeatChangeRequestKind },
  ): Promise<SeatChangeRequestPublic> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');
    assertValidUuid(input.targetPlayerId, 'MEMBER_NOT_FOUND');

    this.rateLimiter.consumeOrThrow(
      `room:seat-req:${actor.player.id}`,
      6,
      30_000,
      'Bạn gửi yêu cầu đổi ghế hơi nhanh, vui lòng đợi ít giây.',
    );

    if (actor.player.id === input.targetPlayerId) {
      throw new DomainException(
        'VALIDATION_ERROR',
        'Bạn không thể tự gửi yêu cầu đổi ghế cho chính mình.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const [room, requester, target] = await Promise.all([
      this.prismaService.db.room.findUnique({
        where: { id: roomId },
        select: { id: true, status: true, allowSpectators: true },
      }),
      this.prismaService.db.roomMember.findUnique({
        where: { roomId_playerId: { roomId, playerId: actor.player.id } },
        include: {
          player: { select: { id: true, displayName: true, guestTokenHash: true } },
        },
      }),
      this.prismaService.db.roomMember.findUnique({
        where: { roomId_playerId: { roomId, playerId: input.targetPlayerId } },
        include: {
          player: { select: { id: true, displayName: true, guestTokenHash: true } },
        },
      }),
    ]);

    if (!room) {
      throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
    }
    if (room.status !== 'waiting') {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Ván đấu đang diễn ra — hãy đợi hết ván mới xin đổi ghế nhé!',
        HttpStatus.CONFLICT,
      );
    }
    if (!room.allowSpectators) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Phòng này không bật chế độ ghế khán giả.',
        HttpStatus.FORBIDDEN,
      );
    }
    if (!requester || requester.status !== 'active') {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Bạn cần ở trong phòng để gửi yêu cầu đổi ghế.',
        HttpStatus.FORBIDDEN,
      );
    }
    if (!target || target.status !== 'active') {
      throw new DomainException(
        'MEMBER_NOT_FOUND',
        'Không tìm thấy thành viên này trong sảnh chờ.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (isBotTokenHash(target.player.guestTokenHash)) {
      throw new DomainException(
        'VALIDATION_ERROR',
        'Không cần xin phép Bot AI — Chủ phòng có thể bấm "Cho Bot nghỉ" trực tiếp!',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const reqIsSeated = requester.role !== 'spectator' && requester.role !== 'referee';
    const targetIsSeated = target.role !== 'spectator' && target.role !== 'referee';

    if (input.kind === 'move_to_spectator') {
      if (!targetIsSeated) {
        throw new DomainException(
          'VALIDATION_ERROR',
          'Thành viên này đang ở ghế khán giả rồi.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    } else {
      if (requester.role === 'referee' || target.role === 'referee') {
        throw new DomainException(
          'VALIDATION_ERROR',
          'Không thể đổi chỗ trực tiếp với Trọng tài.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      if (reqIsSeated === targetIsSeated) {
        throw new DomainException(
          'VALIDATION_ERROR',
          'Chỉ đổi chỗ giữa 1 người đang ngồi ghế chơi và 1 người trên ghế khán giả.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }

    const existing = this.realtimeBus.getPendingSeatRequests(roomId);
    const duplicate = existing.find(
      (r) => r.requesterPlayerId === actor.player.id && r.targetPlayerId === input.targetPlayerId,
    );
    if (duplicate) {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Bạn đã gửi yêu cầu cho người này rồi, đang chờ họ đồng ý.',
        HttpStatus.CONFLICT,
      );
    }

    const outgoingCount = existing.filter((r) => r.requesterPlayerId === actor.player.id).length;
    if (outgoingCount >= 3) {
      throw new DomainException(
        'RATE_LIMITED',
        'Bạn đang có quá nhiều yêu cầu chờ trả lời (tối đa 3 cùng lúc).',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const now = Date.now();
    const requestObj: SeatChangeRequestPublic = {
      id: randomUUID(),
      roomId,
      kind: input.kind,
      requesterPlayerId: requester.player.id,
      requesterDisplayName: requester.player.displayName,
      requesterRole: requester.role,
      targetPlayerId: target.player.id,
      targetDisplayName: target.player.displayName,
      targetRole: target.role,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SEAT_REQUEST_TTL_MS).toISOString(),
    };

    const nextList = this.realtimeBus.addPendingSeatRequest(requestObj);
    this.realtimeBus.emitToRoom(roomId, 'room:seat_requests:updated', {
      roomId,
      requests: nextList,
    });
    return requestObj;
  }

  async respondSeatChangeRequest(
    roomId: string,
    requestId: string,
    actor: AuthenticatedActor,
    decision: 'accept' | 'decline',
  ): Promise<{
    readonly requestId: string;
    readonly decision: 'accept' | 'decline';
    readonly updatedMembers: RoomMemberPublic[];
  }> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');
    assertValidUuid(requestId, 'MEMBER_NOT_FOUND');

    const pending = this.realtimeBus.getPendingSeatRequests(roomId).find((r) => r.id === requestId);
    if (!pending) {
      throw new DomainException(
        'NOT_FOUND',
        'Yêu cầu đổi ghế đã hết hạn hoặc không còn tồn tại.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (pending.targetPlayerId !== actor.player.id) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Chỉ người nhận được yêu cầu mới có quyền đồng ý hoặc từ chối.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (decision === 'decline') {
      const { remaining } = this.realtimeBus.removePendingSeatRequest(roomId, requestId);
      this.realtimeBus.emitToRoom(roomId, 'room:seat_requests:updated', {
        roomId,
        requests: remaining,
      });
      return { requestId, decision: 'decline', updatedMembers: [] };
    }

    const updatedMembers = await this.prismaService.db.$transaction(async (tx) => {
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
          'Ván đấu đã bắt đầu nên không thể đổi ghế lúc này.',
          HttpStatus.CONFLICT,
        );
      }

      const [requesterMember, targetMember] = await Promise.all([
        tx.roomMember.findUnique({
          where: { roomId_playerId: { roomId, playerId: pending.requesterPlayerId } },
          include: {
            player: {
              select: {
                id: true,
                displayName: true,
                avatarUrl: true,
                authUserId: true,
                guestTokenHash: true,
              },
            },
          },
        }),
        tx.roomMember.findUnique({
          where: { roomId_playerId: { roomId, playerId: pending.targetPlayerId } },
          include: {
            player: {
              select: {
                id: true,
                displayName: true,
                avatarUrl: true,
                authUserId: true,
                guestTokenHash: true,
              },
            },
          },
        }),
      ]);

      if (!requesterMember || requesterMember.status !== 'active') {
        throw new DomainException(
          'MEMBER_NOT_FOUND',
          'Người gửi yêu cầu đã rời khỏi phòng.',
          HttpStatus.NOT_FOUND,
        );
      }
      if (!targetMember || targetMember.status !== 'active') {
        throw new DomainException(
          'MEMBER_NOT_FOUND',
          'Bạn hiện không ở trong phòng này.',
          HttpStatus.NOT_FOUND,
        );
      }

      const toPublic = (
        row: {
          id: string;
          role: RoomMemberRole;
          status: RoomMemberPublic['status'];
          isReady: boolean;
          joinedAt: Date;
        },
        player: {
          id: string;
          displayName: string;
          avatarUrl: string | null;
          authUserId: string | null;
          guestTokenHash: string | null;
        },
      ): RoomMemberPublic => {
        const isBot = isBotTokenHash(player.guestTokenHash);
        return {
          memberId: row.id,
          playerId: player.id,
          displayName: player.displayName,
          avatarUrl: player.avatarUrl,
          isGuest: player.authUserId === null && !isBot,
          isBot,
          role: row.role,
          status: row.status,
          isReady: row.isReady,
          joinedAt: row.joinedAt.toISOString(),
        };
      };

      const targetIsSeated = targetMember.role !== 'spectator' && targetMember.role !== 'referee';

      if (pending.kind === 'move_to_spectator') {
        if (!targetIsSeated) {
          throw new DomainException(
            'STAGE_INVALID_STATE',
            'Bạn đã ở ghế khán giả rồi.',
            HttpStatus.CONFLICT,
          );
        }
        const updTarget = await tx.roomMember.update({
          where: { id: targetMember.id },
          data: { role: 'spectator', isReady: false },
        });
        return [toPublic(updTarget, targetMember.player)];
      }

      const reqIsSeated =
        requesterMember.role !== 'spectator' && requesterMember.role !== 'referee';
      if (
        requesterMember.role === 'referee' ||
        targetMember.role === 'referee' ||
        reqIsSeated === targetIsSeated
      ) {
        throw new DomainException(
          'STAGE_INVALID_STATE',
          'Vị trí ghế đã thay đổi, không thể hoán đổi theo yêu cầu cũ.',
          HttpStatus.CONFLICT,
        );
      }

      const nextReqRole: RoomMemberRole = reqIsSeated
        ? 'spectator'
        : requesterMember.playerId === lockedRoom.owner_player_id
          ? 'owner'
          : 'player';
      const nextTargetRole: RoomMemberRole = targetIsSeated
        ? 'spectator'
        : targetMember.playerId === lockedRoom.owner_player_id
          ? 'owner'
          : 'player';

      const updReq = await tx.roomMember.update({
        where: { id: requesterMember.id },
        data: {
          role: nextReqRole,
          isReady: nextReqRole === 'owner',
        },
      });
      const updTarget = await tx.roomMember.update({
        where: { id: targetMember.id },
        data: {
          role: nextTargetRole,
          isReady: nextTargetRole === 'owner',
        },
      });
      return [toPublic(updReq, requesterMember.player), toPublic(updTarget, targetMember.player)];
    });

    this.realtimeBus.clearSeatRequestsForPlayer(roomId, pending.targetPlayerId);
    const remaining =
      pending.kind === 'swap_seat'
        ? this.realtimeBus.clearSeatRequestsForPlayer(roomId, pending.requesterPlayerId)
        : this.realtimeBus.getPendingSeatRequests(roomId);

    for (const member of updatedMembers) {
      this.realtimeBus.emitToRoom(roomId, 'room:member:updated', member);
    }
    this.realtimeBus.emitToRoom(roomId, 'room:seat_requests:updated', {
      roomId,
      requests: remaining,
    });
    this.realtimeBus.emitToRoom(roomId, 'tournament:updated', { roomId });

    return { requestId, decision: 'accept', updatedMembers };
  }

  async cancelSeatChangeRequest(
    roomId: string,
    requestId: string,
    actor: AuthenticatedActor,
  ): Promise<{ readonly cancelled: true; readonly requestId: string }> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');
    assertValidUuid(requestId, 'MEMBER_NOT_FOUND');

    const pending = this.realtimeBus.getPendingSeatRequests(roomId).find((r) => r.id === requestId);
    if (!pending) {
      throw new DomainException(
        'NOT_FOUND',
        'Yêu cầu đổi ghế không còn tồn tại.',
        HttpStatus.NOT_FOUND,
      );
    }

    const room = await this.prismaService.db.room.findUnique({
      where: { id: roomId },
      select: { ownerPlayerId: true },
    });
    const canCancel =
      pending.requesterPlayerId === actor.player.id ||
      room?.ownerPlayerId === actor.player.id ||
      isPlatformAdmin(actor);
    if (!canCancel) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Bạn không có quyền hủy yêu cầu này.',
        HttpStatus.FORBIDDEN,
      );
    }

    const { remaining } = this.realtimeBus.removePendingSeatRequest(roomId, requestId);
    this.realtimeBus.emitToRoom(roomId, 'room:seat_requests:updated', {
      roomId,
      requests: remaining,
    });
    return { cancelled: true, requestId };
  }

  async addBotMember(
    roomId: string,
    actor: AuthenticatedActor,
    customDisplayName?: string,
  ): Promise<RoomMemberPublic> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');

    const added = await this.prismaService.db.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<LockedRoomRow[]>`
        SELECT id, room_code, name, description, visibility, password_hash,
               owner_player_id, play_mode, status, max_players,
               allow_guests, allow_spectators, settings, created_at
        FROM rooms
        WHERE id = ${roomId}::uuid
        FOR UPDATE
      `;
      const lockedRoom = lockedRows[0];
      if (!lockedRoom) {
        throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
      }

      const actorMember = await tx.roomMember.findUnique({
        where: { roomId_playerId: { roomId, playerId: actor.player.id } },
        select: { role: true, status: true },
      });
      const canManage =
        isPlatformAdmin(actor) ||
        lockedRoom.owner_player_id === actor.player.id ||
        (actorMember?.status === 'active' &&
          (actorMember.role === 'owner' || actorMember.role === 'co_host'));

      if (!canManage) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Chỉ Chủ phòng hoặc Phó phòng mới được thêm Bot AI vào bàn.',
          HttpStatus.FORBIDDEN,
        );
      }

      if (lockedRoom.play_mode !== 'head_to_head') {
        throw new DomainException(
          'GAME_MODE_INCOMPATIBLE',
          'Bot AI chỉ áp dụng cho các bàn Đối kháng & Party nhiều người.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }

      if (lockedRoom.status !== 'waiting') {
        throw new DomainException(
          'STAGE_INVALID_STATE',
          'Chỉ có thể thêm Bot AI khi bàn đang ở sảnh chờ.',
          HttpStatus.CONFLICT,
        );
      }

      const existingCompetitors = await tx.roomMember.findMany({
        where: {
          roomId: lockedRoom.id,
          status: 'active',
          role: { not: 'spectator' },
        },
        include: { player: { select: { displayName: true } } },
      });

      if (existingCompetitors.length >= lockedRoom.max_players) {
        throw new DomainException(
          'ROOM_FULL',
          'Bàn chơi đã đủ số ghế tối đa.',
          HttpStatus.CONFLICT,
        );
      }

      const takenNames = new Set(existingCompetitors.map((m) => m.player.displayName));
      const defaultName =
        BOT_NAME_POOL.find((n) => !takenNames.has(n)) ??
        `Bot Đấu Thủ #${existingCompetitors.length + 1}`;
      const chosenName = customDisplayName ?? defaultName;

      const botPlayer = await tx.player.create({
        data: {
          displayName: chosenName,
          guestTokenHash: `bot:${lockedRoom.id}:${randomInt(100_000, 999_999)}`,
        },
      });

      const member = await tx.roomMember.create({
        data: {
          roomId: lockedRoom.id,
          playerId: botPlayer.id,
          role: 'player',
          status: 'active',
          isReady: true,
        },
      });

      return {
        memberId: member.id,
        playerId: botPlayer.id,
        displayName: botPlayer.displayName,
        avatarUrl: null,
        isGuest: false,
        isBot: true,
        role: member.role,
        status: member.status,
        isReady: true,
        joinedAt: member.joinedAt.toISOString(),
      };
    });

    this.realtimeBus.emitToRoom(roomId, 'room:member:joined', added);
    return added;
  }

  async removeBotMember(
    roomId: string,
    botPlayerId: string,
    actor: AuthenticatedActor,
  ): Promise<{ readonly removed: true }> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');
    assertValidUuid(botPlayerId, 'MEMBER_NOT_FOUND');

    await this.prismaService.db.$transaction(async (tx) => {
      const [room, actorMember, targetMember] = await Promise.all([
        tx.room.findUnique({
          where: { id: roomId },
          select: { id: true, ownerPlayerId: true, status: true },
        }),
        tx.roomMember.findUnique({
          where: { roomId_playerId: { roomId, playerId: actor.player.id } },
          select: { role: true, status: true },
        }),
        tx.roomMember.findUnique({
          where: { roomId_playerId: { roomId, playerId: botPlayerId } },
          include: { player: { select: { id: true, guestTokenHash: true } } },
        }),
      ]);

      if (!room) {
        throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
      }

      const canManage =
        isPlatformAdmin(actor) ||
        room.ownerPlayerId === actor.player.id ||
        (actorMember?.status === 'active' &&
          (actorMember.role === 'owner' || actorMember.role === 'co_host'));

      if (!canManage) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Chỉ Chủ phòng hoặc Phó phòng mới được xóa Bot AI.',
          HttpStatus.FORBIDDEN,
        );
      }

      if (room.status !== 'waiting') {
        throw new DomainException(
          'STAGE_INVALID_STATE',
          'Không thể xóa Bot AI khi ván đấu đang diễn ra.',
          HttpStatus.CONFLICT,
        );
      }

      if (!targetMember || !isBotTokenHash(targetMember.player.guestTokenHash)) {
        throw new DomainException(
          'MEMBER_NOT_FOUND',
          'Không tìm thấy Bot AI này trên bàn.',
          HttpStatus.NOT_FOUND,
        );
      }

      await tx.roomMember.delete({ where: { id: targetMember.id } });
      await tx.player.delete({ where: { id: botPlayerId } }).catch(() => undefined);
    });

    this.realtimeBus.emitToRoom(roomId, 'room:member:left', {
      roomId,
      playerId: botPlayerId,
      reason: 'kicked',
    });
    return { removed: true };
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
            player: {
              select: {
                id: true,
                displayName: true,
                avatarUrl: true,
                authUserId: true,
                guestTokenHash: true,
              },
            },
          },
        }),
      ]);

      if (!room) {
        throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
      }

      const isAdmin = isPlatformAdmin(actor);
      const isCanonicalOwner = room.ownerPlayerId === actor.player.id;
      const actorRole = isCanonicalOwner
        ? 'owner'
        : actorMember?.status === 'active'
          ? actorMember.role
          : null;

      if (action === 'ban') {
        if (!isCanonicalOwner && actorRole !== 'owner' && !isAdmin) {
          throw new DomainException(
            'ROLE_FORBIDDEN',
            'Chỉ Chủ phòng (Owner) hoặc Admin mới có quyền cấm (ban) thành viên.',
            HttpStatus.FORBIDDEN,
          );
        }
      } else if (
        !isCanonicalOwner &&
        actorRole !== 'owner' &&
        actorRole !== 'co_host' &&
        !isAdmin
      ) {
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

      if (targetMember.role === 'owner' || targetMember.playerId === room.ownerPlayerId) {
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

      const isTargetBot = isBotTokenHash(targetMember.player.guestTokenHash);
      return {
        memberId: updated.id,
        playerId: targetMember.player.id,
        displayName: targetMember.player.displayName,
        avatarUrl: targetMember.player.avatarUrl,
        isGuest: targetMember.player.authUserId === null && !isTargetBot,
        isBot: isTargetBot,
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
    const remainingReqs = this.realtimeBus.clearSeatRequestsForPlayer(roomId, targetPlayerId);
    this.realtimeBus.emitToRoom(roomId, 'room:seat_requests:updated', {
      roomId,
      requests: remainingReqs,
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
        tx.room.findUnique({
          where: { id: roomId },
          select: { id: true, ownerPlayerId: true, status: true, maxPlayers: true },
        }),
        tx.roomMember.findUnique({
          where: { roomId_playerId: { roomId, playerId: targetPlayerId } },
          include: {
            player: {
              select: {
                id: true,
                displayName: true,
                avatarUrl: true,
                authUserId: true,
                guestTokenHash: true,
              },
            },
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

      if (targetMember.role === 'owner' || targetMember.playerId === room.ownerPlayerId) {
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

      const wasNonCompetitor = targetMember.role === 'spectator' || targetMember.role === 'referee';
      const becomesCompetitor = newRole === 'player' || newRole === 'co_host';
      if (wasNonCompetitor !== !becomesCompetitor && room.status !== 'waiting') {
        throw new DomainException(
          'STAGE_INVALID_STATE',
          'Ván đấu đang diễn ra, chỉ có thể đổi ghế khi phòng ở trạng thái chờ.',
          HttpStatus.CONFLICT,
        );
      }
      if (wasNonCompetitor && becomesCompetitor) {
        const activeCompetitors = await tx.roomMember.count({
          where: {
            roomId: room.id,
            status: 'active',
            role: { notIn: ['spectator', 'referee'] },
          },
        });
        if (activeCompetitors >= room.maxPlayers) {
          throw new DomainException(
            'ROOM_FULL',
            'Ghế thi đấu đã đủ người, hãy nhường ghế trước khi cấp quyền thi đấu.',
            HttpStatus.CONFLICT,
          );
        }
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

      const isTargetBot = isBotTokenHash(targetMember.player.guestTokenHash);
      return {
        memberId: updated.id,
        playerId: targetMember.player.id,
        displayName: targetMember.player.displayName,
        avatarUrl: targetMember.player.avatarUrl,
        isGuest: targetMember.player.authUserId === null && !isTargetBot,
        isBot: isTargetBot,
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
      isBot: false,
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
              guestTokenHash: true,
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
      } else {
        const extraLookup = await this.prismaService.db.roomMember.findUnique({
          where: { roomId_playerId: { roomId: room.id, playerId: viewer.player.id } },
          select: { role: true, status: true },
        });
        if (extraLookup?.status === 'banned' && !isPlatformAdmin(viewer)) {
          throw new DomainException(
            'ROLE_FORBIDDEN',
            'Bạn đã bị chặn khỏi phòng chơi này.',
            HttpStatus.FORBIDDEN,
          );
        }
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
        ? memberRows.filter((m) => m.role !== 'spectator' && m.role !== 'referee').length
        : await this.prismaService.db.roomMember.count({
            where: { roomId: room.id, status: 'active', role: { notIn: ['spectator', 'referee'] } },
          });

    // Redact live room details for unjoined outsiders if public room has a password or disables spectators
    const redactForJoinGate =
      room.visibility === 'public' &&
      viewerRole === null &&
      !isPlatformAdmin(viewer) &&
      (Boolean(room.passwordHash) || !room.allowSpectators);

    const members: RoomMemberPublic[] = redactForJoinGate
      ? []
      : memberRows.map((m) => {
          const isBot = isBotTokenHash(m.player.guestTokenHash);
          return {
            memberId: m.id,
            playerId: m.player.id,
            displayName: m.player.displayName,
            avatarUrl: m.player.avatarUrl,
            isGuest: m.player.authUserId === null && !isBot,
            isBot,
            role: m.role,
            status: m.status,
            isReady: m.isReady,
            joinedAt: m.joinedAt.toISOString(),
          };
        });

    const parsedSettings = parseRoomSettings(room.settings);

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
      isBracket: parsedSettings.isBracket,
      turnDurationSeconds: parsedSettings.turnDurationSeconds,
      seriesScores: parsedSettings.seriesScores,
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
      onlinePlayerIds: redactForJoinGate ? [] : this.realtimeBus.getOnlinePlayerIds(resolvedRoomId),
      pendingSeatRequests: redactForJoinGate
        ? []
        : this.realtimeBus.getPendingSeatRequests(resolvedRoomId),
      tournament: redactForJoinGate ? null : tournamentBrief,
      currentStage: redactForJoinGate ? null : currentStage,
      serverNow: new Date().toISOString(),
    };
  }

  async assertActiveRoomMember(roomId: string, playerId: string): Promise<void> {
    assertValidUuid(roomId, 'ROOM_NOT_FOUND');
    const member = await this.prismaService.db.roomMember.findUnique({
      where: {
        roomId_playerId: {
          roomId,
          playerId,
        },
      },
      select: { status: true },
    });
    if (member?.status !== 'active') {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Bạn cần tham gia phòng này để thả biểu cảm.',
        HttpStatus.FORBIDDEN,
      );
    }
  }
}
