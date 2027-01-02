import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  type AdvancementRule,
  AdvancementRuleSchema,
  type CreateStageRequest,
  type DrawAndGuessAuthoritativeState,
  type LeaderboardRow,
  type MatchActionRequest,
  type MatchSidePublic,
  type MatchView,
  type PlayerAttemptView,
  type PlayerStageSessionView,
  type RoomSeriesScoreEntry,
  STAGE_TYPE_BY_PLAY_MODE,
  type ScoreAggregation,
  ScoreAggregationSchema,
  type StageBrief,
  type StageLeaderboardView,
  computeTargetHintCount,
  validateModeCompatibility,
} from '@thanhgaming/contracts';
import { DomainException } from '../../common/errors/domain.exception.js';
import type { AuthenticatedActor } from '../../common/http/request-context.js';
import { PrismaService } from '../../database/prisma.module.js';
import { AuditService } from '../audit/audit.module.js';
import { isBotTokenHash } from '../auth/auth.service.js';
import {
  EliminationEngineService,
  computeAdvancementQuota,
} from '../engines/elimination-engine.service.js';
import { getBotDrawing, prepareBotPrompt } from '../engines/draw-bot.js';
import { GameRegistryService } from '../engines/game-registry.service.js';
import { MatchEngineService } from '../engines/match-engine.service.js';
import { ScoreEngineService } from '../engines/score-engine.service.js';
import { RealtimeEventsBus } from '../realtime/realtime-bus.service.js';
import { parseRoomSettings } from '../rooms/rooms.service.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertUuid(id: string): void {
  if (!UUID_REGEX.test(id)) {
    throw new DomainException('NOT_FOUND', 'Không tìm thấy dữ liệu yêu cầu.', HttpStatus.NOT_FOUND);
  }
}

function asRecord(val: unknown): Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

function isPlatformAdmin(actor: AuthenticatedActor | null | undefined): boolean {
  return Boolean(
    actor && (actor.platformRoles.includes('admin') || actor.platformRoles.includes('super_admin')),
  );
}

@Injectable()
export class TournamentsService implements OnModuleDestroy {
  private readonly leaderboardTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
    @Inject(GameRegistryService) private readonly gameRegistry: GameRegistryService,
    @Inject(MatchEngineService) private readonly matchEngine: MatchEngineService,
    @Inject(EliminationEngineService) private readonly eliminationEngine: EliminationEngineService,
    @Inject(ScoreEngineService) private readonly scoreEngine: ScoreEngineService,
    @Inject(RealtimeEventsBus) private readonly realtimeBus: RealtimeEventsBus,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.leaderboardTimers.values()) {
      clearTimeout(timer);
    }
    this.leaderboardTimers.clear();
  }

  private async assertRoomHostOrAdmin(roomId: string, actor: AuthenticatedActor): Promise<void> {
    if (actor.platformRoles.includes('admin') || actor.platformRoles.includes('super_admin')) {
      return;
    }
    const [room, member] = await Promise.all([
      this.prismaService.db.room.findUnique({
        where: { id: roomId },
        select: { ownerPlayerId: true },
      }),
      this.prismaService.db.roomMember.findUnique({
        where: { roomId_playerId: { roomId, playerId: actor.player.id } },
        select: { role: true, status: true },
      }),
    ]);

    const isRoomCreator = room?.ownerPlayerId === actor.player.id && member?.status === 'active';
    const isCoHostOrOwner =
      member?.status === 'active' && (member.role === 'owner' || member.role === 'co_host');

    if (!isRoomCreator && !isCoHostOrOwner) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Chỉ Chủ phòng hoặc Phó phòng mới được điều khiển bàn đấu.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private async recordAccountPlayHistoryInTx(
    tx: Prisma.TransactionClient,
    params: {
      readonly playerId: string;
      readonly authUserId: string | null;
      readonly gameKey: string;
      readonly gameName: string;
      readonly playMode: 'head_to_head' | 'elimination' | 'score_attack';
      readonly roomName: string;
      readonly outcomeLabel: string;
      readonly isWin: boolean;
      readonly scoreValue: number | null;
      readonly opponentSummary: string | null;
    },
  ): Promise<void> {
    // Guests do not save history in DB
    if (!params.authUserId) {
      return;
    }

    await tx.playerPlayHistory.create({
      data: {
        playerId: params.playerId,
        gameKey: params.gameKey,
        gameName: params.gameName,
        playMode: params.playMode,
        roomName: params.roomName,
        outcomeLabel: params.outcomeLabel,
        isWin: params.isWin,
        scoreValue: params.scoreValue,
        opponentSummary: params.opponentSummary,
      },
    });

    // Strictly retain at most 10 newest records per account to prevent DB bloat
    const overflow = await tx.playerPlayHistory.findMany({
      where: { playerId: params.playerId },
      orderBy: [{ playedAt: 'desc' }, { id: 'desc' }],
      skip: 10,
      select: { id: true },
    });

    if (overflow.length > 0) {
      await tx.playerPlayHistory.deleteMany({
        where: { id: { in: overflow.map((r) => r.id) } },
      });
    }
  }

  async addStage(
    tournamentId: string,
    actor: AuthenticatedActor,
    input: CreateStageRequest,
  ): Promise<StageBrief> {
    assertUuid(tournamentId);

    const tournament = await this.prismaService.db.tournament.findUnique({
      where: { id: tournamentId },
      include: {
        room: { select: { id: true, playMode: true, status: true } },
        stages: { orderBy: { stageNumber: 'asc' }, select: { id: true, stageNumber: true } },
      },
    });

    if (!tournament) {
      throw new DomainException('NOT_FOUND', 'Không tìm thấy giải đấu.', HttpStatus.NOT_FOUND);
    }

    await this.assertRoomHostOrAdmin(tournament.room.id, actor);

    if (tournament.status === 'completed' || tournament.status === 'cancelled') {
      throw new DomainException(
        'STAGE_CONFIG_LOCKED',
        'Giải đấu đã kết thúc, không thể thêm vòng mới.',
        HttpStatus.CONFLICT,
      );
    }

    const gameVersion = await this.prismaService.db.gameVersion.findUnique({
      where: { id: input.gameVersionId },
      include: { game: { select: { gameKey: true, name: true, isActive: true } } },
    });

    if (!gameVersion || !gameVersion.isPublished || !gameVersion.game.isActive) {
      throw new DomainException(
        'NOT_FOUND',
        'Phiên bản trò chơi không khả dụng.',
        HttpStatus.NOT_FOUND,
      );
    }

    const stageType = STAGE_TYPE_BY_PLAY_MODE[tournament.playMode];
    const compat = validateModeCompatibility({
      roomPlayMode: tournament.room.playMode,
      stagePlayMode: tournament.playMode,
      stageType,
      participantFormat: input.participantFormat,
      supportedPlayModes: gameVersion.supportedPlayModes,
      supportedFormats: gameVersion.supportedFormats,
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

    const validatedConfig = this.gameRegistry.validateStageGameConfig(
      gameVersion.game.gameKey,
      gameVersion.version,
      tournament.playMode,
      { ...asRecord(gameVersion.defaultConfig), ...input.gameConfig },
    );

    const nextStageNumber = (tournament.stages[tournament.stages.length - 1]?.stageNumber ?? 0) + 1;

    const defaultAdvancement: AdvancementRule =
      tournament.playMode === 'head_to_head'
        ? { type: 'bracket_winner' }
        : { type: 'top_percent', value: 50 };

    const scoringRule =
      tournament.playMode === 'score_attack'
        ? {
            primaryMetric: 'score',
            direction: 'desc',
            aggregation: input.scoreAggregation ?? 'best',
          }
        : tournament.playMode === 'elimination'
          ? { primaryMetric: 'elapsedMs', direction: 'asc' }
          : { primaryMetric: 'match_win', direction: 'desc' };

    const created = await this.prismaService.db.tournamentStage.create({
      data: {
        tournamentId: tournament.id,
        stageNumber: nextStageNumber,
        name: input.name,
        gameVersionId: gameVersion.id,
        stageType,
        playMode: tournament.playMode,
        participantFormat: input.participantFormat,
        durationSeconds: input.durationSeconds,
        maxAttempts: tournament.playMode === 'head_to_head' ? 1 : input.maxAttempts,
        gameConfig: validatedConfig as Prisma.InputJsonObject,
        scoringRule: scoringRule as Prisma.InputJsonObject,
        advancementRule: (input.advancementRule ?? defaultAdvancement) as Prisma.InputJsonObject,
        status: nextStageNumber === 1 ? 'ready' : 'draft',
      },
    });

    const brief: StageBrief = {
      id: created.id,
      stageNumber: created.stageNumber,
      name: created.name,
      stageType: created.stageType,
      participantFormat: created.participantFormat,
      status: created.status,
      gameVersionId: gameVersion.id,
      gameKey: gameVersion.game.gameKey,
      gameName: gameVersion.game.name,
      gameVersion: gameVersion.version,
      durationSeconds: created.durationSeconds,
      maxAttempts: created.maxAttempts,
      scheduledStartAt: null,
      startedAt: null,
      deadlineAt: null,
      completedAt: null,
    };

    this.realtimeBus.emitToRoom(tournament.room.id, 'tournament:updated', {
      roomId: tournament.room.id,
      tournamentId: tournament.id,
    });

    return brief;
  }

  async removeStage(
    tournamentId: string,
    stageId: string,
    actor: AuthenticatedActor,
  ): Promise<{ readonly removed: true }> {
    assertUuid(tournamentId);
    assertUuid(stageId);

    const stage = await this.prismaService.db.tournamentStage.findUnique({
      where: { id: stageId },
      include: { tournament: { select: { id: true, roomId: true } } },
    });

    if (!stage || stage.tournamentId !== tournamentId) {
      throw new DomainException('NOT_FOUND', 'Không tìm thấy vòng đấu.', HttpStatus.NOT_FOUND);
    }

    await this.assertRoomHostOrAdmin(stage.tournament.roomId, actor);

    if (stage.status !== 'draft' && stage.status !== 'ready') {
      throw new DomainException(
        'STAGE_CONFIG_LOCKED',
        'Vòng đấu đã bắt đầu nên không thể xóa.',
        HttpStatus.CONFLICT,
      );
    }

    await this.prismaService.db.tournamentStage.delete({ where: { id: stage.id } });
    // If the deleted stage was 'ready', promote the next earliest 'draft' stage so the room never bricks!
    if (stage.status === 'ready') {
      const remaining = await this.prismaService.db.tournamentStage.findMany({
        where: { tournamentId, status: 'draft' },
        orderBy: { stageNumber: 'asc' },
        take: 1,
      });
      if (remaining[0]) {
        await this.prismaService.db.tournamentStage.update({
          where: { id: remaining[0].id },
          data: { status: 'ready' },
        });
      }
    }
    this.realtimeBus.emitToRoom(stage.tournament.roomId, 'tournament:updated', {
      roomId: stage.tournament.roomId,
      tournamentId,
    });
    return { removed: true };
  }

  async startStage(
    stageId: string,
    actor: AuthenticatedActor,
    requestId: string,
    countdownSeconds = 0,
  ): Promise<StageBrief> {
    assertUuid(stageId);

    const stage = await this.prismaService.db.tournamentStage.findUnique({
      where: { id: stageId },
      include: {
        tournament: {
          include: {
            room: { select: { id: true, status: true, settings: true } },
            stages: {
              orderBy: { stageNumber: 'asc' },
              select: { id: true, stageNumber: true, status: true },
            },
          },
        },
        gameVersion: { include: { game: { select: { gameKey: true, name: true } } } },
      },
    });

    if (!stage) {
      throw new DomainException('NOT_FOUND', 'Không tìm thấy vòng đấu.', HttpStatus.NOT_FOUND);
    }

    const roomId = stage.tournament.room.id;
    await this.assertRoomHostOrAdmin(roomId, actor);

    if (stage.status === 'running') {
      return this.toStageBrief(stage);
    }
    if (stage.status !== 'draft' && stage.status !== 'ready') {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Vòng đấu này đã kết thúc hoặc không thể bắt đầu lại.',
        HttpStatus.CONFLICT,
      );
    }

    // Ensure all prior stages are completed
    for (const earlier of stage.tournament.stages) {
      if (earlier.stageNumber < stage.stageNumber && earlier.status !== 'completed') {
        throw new DomainException(
          'STAGE_INVALID_STATE',
          `Cần hoàn tất Vòng ${earlier.stageNumber} trước khi mở Vòng ${stage.stageNumber}.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const safeCountdown = Math.min(30, Math.max(0, Math.floor(countdownSeconds)));
    const now = new Date();
    const effectiveStartAt = new Date(now.getTime() + safeCountdown * 1000);
    const deadlineAt = new Date(effectiveStartAt.getTime() + stage.durationSeconds * 1000);
    const stageSeed = `${stage.id}:${randomUUID().slice(0, 8)}`;

    const updatedStage = await this.prismaService.db.$transaction(async (tx) => {
      let stageParticipants = await tx.stageParticipant.findMany({
        where: { stageId: stage.id, status: 'active' },
        orderBy: [{ seed: 'asc' }, { createdAt: 'asc' }],
      });

      const isFirstRemainingStage = stage.id === (stage.tournament.stages[0]?.id ?? stage.id);
      if (isFirstRemainingStage && stageParticipants.length === 0) {
        const allSeatedMembers = await tx.roomMember.findMany({
          where: { roomId, status: 'active', role: { notIn: ['spectator', 'referee'] } },
          orderBy: { joinedAt: 'asc' },
        });
        const readyMembers = allSeatedMembers.filter((m) => m.isReady);

        const minRequired =
          stage.playMode === 'head_to_head' ? Math.max(2, stage.gameVersion.minPlayers) : 1;
        if (readyMembers.length < minRequired) {
          throw new DomainException(
            'PLAYER_COUNT_OUT_OF_RANGE',
            stage.playMode === 'head_to_head'
              ? `Cần ít nhất ${minRequired} người ngồi ghế bấm "Sẵn sàng" để bắt đầu (hiện có ${readyMembers.length}/${allSeatedMembers.length} người sẵn sàng).`
              : `Cần ít nhất 1 người chơi bấm "Sẵn sàng" để bắt đầu vòng đấu (hiện có ${readyMembers.length}/${allSeatedMembers.length} người sẵn sàng).`,
            HttpStatus.UNPROCESSABLE_ENTITY,
          );
        }

        if (
          stage.playMode === 'head_to_head' &&
          stage.participantFormat === 'free_for_all' &&
          readyMembers.length > stage.gameVersion.maxPlayers
        ) {
          throw new DomainException(
            'PLAYER_COUNT_OUT_OF_RANGE',
            `Trò chơi này tối đa ${stage.gameVersion.maxPlayers} người chơi trên bàn.`,
            HttpStatus.UNPROCESSABLE_ENTITY,
          );
        }

        const createdStageParticipants = [];
        let seedIdx = 1;
        for (const m of readyMembers) {
          const tp = await tx.tournamentParticipant.upsert({
            where: {
              tournamentId_playerId: {
                tournamentId: stage.tournamentId,
                playerId: m.playerId,
              },
            },
            update: { status: 'active' },
            create: {
              tournamentId: stage.tournamentId,
              playerId: m.playerId,
              status: 'active',
              seed: seedIdx,
            },
          });

          const sp = await tx.stageParticipant.create({
            data: {
              stageId: stage.id,
              tournamentParticipantId: tp.id,
              status: 'active',
              seed: seedIdx,
            },
          });
          createdStageParticipants.push(sp);
          seedIdx += 1;
        }
        stageParticipants = createdStageParticipants;
      }

      if (stageParticipants.length === 0) {
        throw new DomainException(
          'PLAYER_COUNT_OUT_OF_RANGE',
          'Không có người chơi đủ điều kiện tham gia vòng này.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }

      const roomSettings = parseRoomSettings(stage.tournament.room.settings);

      // Create sessions or table/bracket matches by playMode
      if (stage.playMode === 'head_to_head') {
        if (
          stage.participantFormat === 'free_for_all' ||
          (!roomSettings.isBracket && stageParticipants.length <= 2)
        ) {
          await this.createSingleTableMatchInTx(tx, {
            stageId: stage.id,
            gameVersionId: stage.gameVersionId,
            gameKey: stage.gameVersion.game.gameKey,
            gameConfig: stage.gameConfig,
            participants: stageParticipants,
            seed: stageSeed,
            turnDurationSeconds: roomSettings.turnDurationSeconds,
            now: effectiveStartAt,
            deadlineAt,
          });
        } else {
          await this.createBracketRoundInTx(tx, {
            stageId: stage.id,
            roundNumber: 1,
            gameVersionId: stage.gameVersionId,
            gameKey: stage.gameVersion.game.gameKey,
            gameConfig: stage.gameConfig,
            participants: stageParticipants,
            seed: stageSeed,
            turnDurationSeconds: roomSettings.turnDurationSeconds,
            now: effectiveStartAt,
            deadlineAt,
          });
        }
      } else {
        for (const sp of stageParticipants) {
          const createdSess = await tx.gameSession.create({
            data: {
              stageId: stage.id,
              scope: 'participant',
              stageParticipantId: sp.id,
              gameVersionId: stage.gameVersionId,
              publicSeed: stageSeed,
              publicConfig: stage.gameConfig ?? {},
              status: 'started',
              startedAt: effectiveStartAt,
              deadlineAt,
            },
          });

          if (stage.playMode === 'elimination') {
            await tx.gameAttempt.create({
              data: {
                sessionId: createdSess.id,
                attemptNumber: 1,
                idempotencyKey: randomUUID(),
                status: 'started',
                startedAt: effectiveStartAt,
              },
            });
          }
        }
      }

      await tx.room.update({
        where: { id: roomId },
        data: { status: 'running' },
      });

      await tx.tournament.update({
        where: { id: stage.tournamentId },
        data: { status: 'running', startedAt: stage.tournament.startedAt ?? now },
      });

      const started = await tx.tournamentStage.update({
        where: { id: stage.id },
        data: {
          status: 'running',
          configLockedAt: now,
          scheduledStartAt: effectiveStartAt,
          startedAt: effectiveStartAt,
          deadlineAt,
        },
        include: {
          gameVersion: { include: { game: { select: { gameKey: true, name: true } } } },
        },
      });

      if (!actor.player.isGuest) {
        await this.auditService.record(
          {
            actorPlayerId: actor.player.id,
            actorAuthUserId: actor.authUserId,
            actorType: 'player',
            roomId,
            tournamentId: stage.tournamentId,
            stageId: stage.id,
            action: 'STAGE_STARTED',
            metadata: {
              stageNumber: stage.stageNumber,
              participantsCount: stageParticipants.length,
            },
            requestId,
          },
          tx,
        );
      }

      return started;
    });

    const brief = this.toStageBrief(updatedStage);
    this.realtimeBus.clearAllSeatRequestsForRoom(roomId);
    this.realtimeBus.emitToRoom(roomId, 'room:seat_requests:updated', {
      roomId,
      requests: [],
    });
    if (safeCountdown > 0) {
      this.realtimeBus.emitToRoom(roomId, 'stage:countdown', {
        stageId: updatedStage.id,
        scheduledStartAt: effectiveStartAt.toISOString(),
        serverNow: now.toISOString(),
      });
    }
    this.realtimeBus.emitToRoom(roomId, 'stage:started', brief);
    this.realtimeBus.emitToRoom(roomId, 'tournament:updated', { roomId });
    return brief;
  }

  private async createSingleTableMatchInTx(
    tx: Prisma.TransactionClient,
    params: {
      readonly stageId: string;
      readonly gameVersionId: string;
      readonly gameKey: string;
      readonly gameConfig: unknown;
      readonly participants: readonly { readonly id: string }[];
      readonly seed: string;
      readonly turnDurationSeconds: number;
      readonly now: Date;
      readonly deadlineAt: Date;
    },
  ): Promise<void> {
    const match = await tx.match.create({
      data: {
        stageId: params.stageId,
        roundNumber: 1,
        matchNumber: 1,
        status: 'in_progress',
        startedAt: params.now,
      },
    });

    await tx.matchSide.createMany({
      data: params.participants.map((p, idx) => ({
        matchId: match.id,
        sideNo: idx + 1,
        stageParticipantId: p.id,
        isWinner: false,
      })),
    });

    const initialBoard = this.matchEngine.createInitialState(
      params.gameKey,
      params.gameConfig,
      params.participants.length,
      params.seed,
    );
    const actingSide = this.matchEngine.getActingSideNo(initialBoard) ?? 1;
    const turnParticipant = params.participants[actingSide - 1] ?? params.participants[0] ?? null;
    const initialTurnMs =
      params.gameKey === 'draw-and-guess' || params.gameKey === 'co-ca-ngua'
        ? 15_000
        : params.turnDurationSeconds * 1000;
    const turnDeadlineAt = new Date(params.now.getTime() + initialTurnMs);

    await tx.gameSession.create({
      data: {
        stageId: params.stageId,
        scope: 'match',
        matchId: match.id,
        gameVersionId: params.gameVersionId,
        publicSeed: params.seed,
        privateContext: { afkCounts: {} } as Prisma.InputJsonObject,
        publicConfig: asRecord(params.gameConfig) as Prisma.InputJsonObject,
        status: 'started',
        authoritativeState: initialBoard as Prisma.InputJsonObject,
        stateVersion: 0,
        turnStageParticipantId: turnParticipant?.id ?? null,
        turnDeadlineAt,
        startedAt: params.now,
        deadlineAt: params.deadlineAt,
      },
    });
  }

  private async createBracketRoundInTx(
    tx: Prisma.TransactionClient,
    params: {
      readonly stageId: string;
      readonly roundNumber: number;
      readonly gameVersionId: string;
      readonly gameKey: string;
      readonly gameConfig: unknown;
      readonly participants: readonly { readonly id: string }[];
      readonly seed: string;
      readonly turnDurationSeconds: number;
      readonly now: Date;
      readonly deadlineAt: Date;
    },
  ): Promise<void> {
    const pairings = this.matchEngine.buildRoundPairings(params.participants);
    const turnDeadlineAt = new Date(params.now.getTime() + params.turnDurationSeconds * 1000);

    for (const pair of pairings) {
      if (pair.isBye || !pair.side2) {
        const byeMatch = await tx.match.create({
          data: {
            stageId: params.stageId,
            roundNumber: params.roundNumber,
            matchNumber: pair.matchNumber,
            status: 'bye',
            outcome: 'side_win',
            winnerSideNo: 1,
            startedAt: params.now,
            completedAt: params.now,
          },
        });
        await tx.matchSide.create({
          data: {
            matchId: byeMatch.id,
            sideNo: 1,
            stageParticipantId: pair.side1.id,
            isWinner: true,
          },
        });
      } else {
        const match = await tx.match.create({
          data: {
            stageId: params.stageId,
            roundNumber: params.roundNumber,
            matchNumber: pair.matchNumber,
            status: 'in_progress',
            startedAt: params.now,
          },
        });

        await tx.matchSide.createMany({
          data: [
            {
              matchId: match.id,
              sideNo: 1,
              stageParticipantId: pair.side1.id,
              isWinner: false,
            },
            {
              matchId: match.id,
              sideNo: 2,
              stageParticipantId: pair.side2.id,
              isWinner: false,
            },
          ],
        });

        const matchSeed = `${params.seed}:r${params.roundNumber}:m${pair.matchNumber}`;
        const initialBoard = this.matchEngine.createInitialState(
          params.gameKey,
          params.gameConfig,
          2,
          matchSeed,
        );

        await tx.gameSession.create({
          data: {
            stageId: params.stageId,
            scope: 'match',
            matchId: match.id,
            gameVersionId: params.gameVersionId,
            publicSeed: matchSeed,
            privateContext: { afkCounts: {} } as Prisma.InputJsonObject,
            publicConfig: asRecord(params.gameConfig) as Prisma.InputJsonObject,
            status: 'started',
            authoritativeState: initialBoard as Prisma.InputJsonObject,
            stateVersion: 0,
            turnStageParticipantId: pair.side1.id,
            turnDeadlineAt,
            startedAt: params.now,
            deadlineAt: params.deadlineAt,
          },
        });
      }
    }
  }

  private async assertCanViewStage(
    stageId: string,
    viewer?: AuthenticatedActor | null,
  ): Promise<void> {
    assertUuid(stageId);
    if (viewer === undefined) {
      return;
    }

    const stage = await this.prismaService.db.tournamentStage.findUnique({
      where: { id: stageId },
      select: {
        id: true,
        tournament: {
          select: {
            room: {
              select: { id: true, visibility: true, passwordHash: true, allowSpectators: true },
            },
          },
        },
      },
    });

    if (!stage) {
      throw new DomainException('NOT_FOUND', 'Không tìm thấy vòng đấu.', HttpStatus.NOT_FOUND);
    }

    const room = stage.tournament.room;
    if (isPlatformAdmin(viewer)) {
      return;
    }

    const member = viewer
      ? await this.prismaService.db.roomMember.findUnique({
          where: {
            roomId_playerId: {
              roomId: room.id,
              playerId: viewer.player.id,
            },
          },
          select: { status: true },
        })
      : null;

    if (member?.status === 'banned') {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Bạn đã bị chặn khỏi phòng chơi này.',
        HttpStatus.FORBIDDEN,
      );
    }

    const canPublicView =
      room.visibility === 'public' && !room.passwordHash && room.allowSpectators;
    if (canPublicView) {
      return;
    }

    if (!viewer || member?.status !== 'active') {
      throw new DomainException('ROOM_NOT_FOUND', 'Không tìm thấy phòng.', HttpStatus.NOT_FOUND);
    }
  }

  async listStageMatches(
    stageId: string,
    viewer?: AuthenticatedActor | null,
  ): Promise<MatchView[]> {
    await this.assertCanViewStage(stageId, viewer);

    const [stageMeta, matches] = await Promise.all([
      this.prismaService.db.tournamentStage.findUnique({
        where: { id: stageId },
        select: {
          gameVersion: { select: { game: { select: { gameKey: true } } } },
        },
      }),
      this.prismaService.db.match.findMany({
        where: { stageId },
        orderBy: [{ roundNumber: 'asc' }, { matchNumber: 'asc' }],
        include: {
          sides: {
            orderBy: { sideNo: 'asc' },
            include: {
              stageParticipant: {
                include: {
                  tournamentParticipant: {
                    include: {
                      player: {
                        select: { id: true, displayName: true, guestTokenHash: true },
                      },
                    },
                  },
                },
              },
            },
          },
          sessions: { take: 1 },
        },
      }),
    ]);

    const gameKey = stageMeta?.gameVersion.game.gameKey ?? 'caro';
    const serverNow = new Date().toISOString();
    return matches.map((m) =>
      this.mapMatchToView(m, serverNow, gameKey, viewer?.player.id ?? null),
    );
  }

  private mapMatchToView(
    match: {
      readonly id: string;
      readonly stageId: string;
      readonly roundNumber: number;
      readonly matchNumber: number;
      readonly status: MatchView['status'];
      readonly outcome: MatchView['outcome'];
      readonly winnerSideNo: number | null;
      readonly sides: readonly {
        readonly sideNo: number;
        readonly isWinner: boolean;
        readonly stageParticipantId: string | null;
        readonly stageParticipant: {
          readonly tournamentParticipant: {
            readonly player: {
              readonly id: string;
              readonly displayName: string;
              readonly guestTokenHash?: string | null;
            };
          };
        } | null;
      }[];
      readonly sessions: readonly {
        readonly id: string;
        readonly stateVersion: number;
        readonly authoritativeState: unknown;
        readonly turnStageParticipantId: string | null;
        readonly turnDeadlineAt?: Date | null;
        readonly deadlineAt: Date | null;
      }[];
    },
    serverNow: string,
    gameKey = 'caro',
    viewerPlayerId: string | null = null,
  ): MatchView {
    const session = match.sessions[0] ?? null;
    const sides: MatchSidePublic[] = match.sides.map((s) => ({
      sideNo: s.sideNo,
      playerId: s.stageParticipant?.tournamentParticipant.player.id ?? null,
      displayName: s.stageParticipant?.tournamentParticipant.player.displayName ?? 'Miễn đấu (BYE)',
      isBot: isBotTokenHash(s.stageParticipant?.tournamentParticipant.player.guestTokenHash),
      isWinner: s.isWinner,
    }));

    const activeSideObj = session?.turnStageParticipantId
      ? match.sides.find((s) => s.stageParticipantId === session.turnStageParticipantId)
      : null;

    const viewerSide = viewerPlayerId
      ? (sides.find((s) => s.playerId === viewerPlayerId) ?? null)
      : null;

    return {
      matchId: match.id,
      stageId: match.stageId,
      roundNumber: match.roundNumber,
      matchNumber: match.matchNumber,
      status: match.status,
      outcome: match.outcome,
      winnerSideNo: match.winnerSideNo,
      sides,
      sessionId: session?.id ?? null,
      stateVersion: session?.stateVersion ?? 0,
      activeSideNo: activeSideObj?.sideNo ?? null,
      activePlayerId: activeSideObj?.stageParticipant?.tournamentParticipant.player.id ?? null,
      publicState: session?.authoritativeState
        ? this.matchEngine.projectPublicState(gameKey, session.authoritativeState)
        : null,
      myPrivateState:
        viewerSide && session?.authoritativeState
          ? this.matchEngine.projectPrivateView(
              gameKey,
              session.authoritativeState,
              viewerSide.sideNo,
            )
          : null,
      turnDeadlineAt: session?.turnDeadlineAt ? session.turnDeadlineAt.toISOString() : null,
      deadlineAt: session?.deadlineAt ? session.deadlineAt.toISOString() : null,
      serverNow,
    };
  }

  private updateSeriesScoresInSettings(
    rawSettings: unknown,
    sides: readonly {
      readonly sideNo: number;
      readonly stageParticipant: {
        readonly tournamentParticipant: {
          readonly player: { readonly id: string; readonly displayName: string };
        };
      } | null;
    }[],
    winnerSideNo: number | null,
  ): Record<string, unknown> {
    const parsed = parseRoomSettings(rawSettings);
    const byPlayer = new Map<string, RoomSeriesScoreEntry>(
      parsed.seriesScores.map((e) => [e.playerId, e]),
    );

    for (const side of sides) {
      const p = side.stageParticipant?.tournamentParticipant.player;
      if (!p) continue;
      const prev = byPlayer.get(p.id);
      const won = winnerSideNo !== null && side.sideNo === winnerSideNo ? 1 : 0;
      byPlayer.set(p.id, {
        playerId: p.id,
        displayName: p.displayName,
        wins: (prev?.wins ?? 0) + won,
        gamesPlayed: (prev?.gamesPlayed ?? 0) + 1,
      });
    }

    const updatedScores = Array.from(byPlayer.values()).sort(
      (a, b) => b.wins - a.wins || a.displayName.localeCompare(b.displayName, 'vi'),
    );

    return {
      ...asRecord(rawSettings),
      isBracket: parsed.isBracket,
      turnDurationSeconds: parsed.turnDurationSeconds,
      seriesScores: updatedScores,
    };
  }

  private async advanceBracketIfRoundCompleteInTx(
    tx: Prisma.TransactionClient,
    params: {
      readonly stageId: string;
      readonly roundNumber: number;
      readonly gameVersionId: string;
      readonly gameKey: string;
      readonly gameConfig: unknown;
      readonly durationSeconds: number;
      readonly turnDurationSeconds: number;
    },
  ): Promise<void> {
    const roundMatches = await tx.match.findMany({
      where: { stageId: params.stageId, roundNumber: params.roundNumber },
      orderBy: { matchNumber: 'asc' },
      include: { sides: true },
    });

    const allFinished = roundMatches.every(
      (rm) => rm.status === 'completed' || rm.status === 'bye',
    );

    if (!allFinished || roundMatches.length <= 1) {
      return;
    }

    const winners: { id: string }[] = [];
    for (const rm of roundMatches) {
      const winSide = rm.sides.find((s) => s.sideNo === rm.winnerSideNo);
      if (winSide?.stageParticipantId) {
        winners.push({ id: winSide.stageParticipantId });
      }
    }
    if (winners.length >= 2) {
      const now = new Date();
      const nextDeadline = new Date(now.getTime() + params.durationSeconds * 1000);
      await this.createBracketRoundInTx(tx, {
        stageId: params.stageId,
        roundNumber: params.roundNumber + 1,
        gameVersionId: params.gameVersionId,
        gameKey: params.gameKey,
        gameConfig: params.gameConfig,
        participants: winners,
        seed: `${params.stageId}:r${params.roundNumber + 1}`,
        turnDurationSeconds: params.turnDurationSeconds,
        now,
        deadlineAt: nextDeadline,
      });
    }
  }

  async assertCanDrawInMatch(
    matchId: string,
    playerId: string,
    turnIndex: number,
  ): Promise<string> {
    assertUuid(matchId);
    const match = await this.prismaService.db.match.findUnique({
      where: { id: matchId },
      include: {
        stage: {
          include: {
            tournament: { select: { roomId: true } },
            gameVersion: { include: { game: { select: { gameKey: true } } } },
          },
        },
        sides: {
          include: {
            stageParticipant: {
              include: { tournamentParticipant: { select: { playerId: true } } },
            },
          },
        },
        sessions: { take: 1 },
      },
    });
    if (
      !match ||
      match.status !== 'in_progress' ||
      match.stage.gameVersion.game.gameKey !== 'draw-and-guess' ||
      !match.sessions[0]
    ) {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Bàn vẽ hiện không hoạt động.',
        HttpStatus.CONFLICT,
      );
    }
    const state = match.sessions[0].authoritativeState as DrawAndGuessAuthoritativeState | null;
    if (
      !state ||
      state.phase !== 'drawing' ||
      state.turnIndex !== turnIndex ||
      (match.sessions[0].turnDeadlineAt && Date.now() >= match.sessions[0].turnDeadlineAt.getTime())
    ) {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Hiện chưa tới lượt vẽ hoặc lượt vẽ đã chuyển.',
        HttpStatus.CONFLICT,
      );
    }
    const drawerSide = match.sides.find((s) => s.sideNo === state.drawerSide);
    if (drawerSide?.stageParticipant?.tournamentParticipant.playerId !== playerId) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Chỉ người vẽ lượt này mới được vẽ lên bảng.',
        HttpStatus.FORBIDDEN,
      );
    }
    return match.stage.tournament.roomId;
  }

  async getDrawCanvasAccess(matchId: string, actor: AuthenticatedActor): Promise<string> {
    assertUuid(matchId);
    const match = await this.prismaService.db.match.findUnique({
      where: { id: matchId },
      include: { stage: { select: { id: true, tournament: { select: { roomId: true } } } } },
    });
    if (!match) {
      throw new DomainException('NOT_FOUND', 'Không tìm thấy bàn vẽ.', HttpStatus.NOT_FOUND);
    }
    await this.assertCanViewStage(match.stage.id, actor);
    return match.stage.tournament.roomId;
  }

  async submitMatchAction(
    matchId: string,
    actor: AuthenticatedActor,
    input: MatchActionRequest,
    options?: { readonly isAutoTimeout?: boolean; readonly isBotMove?: boolean },
  ): Promise<MatchView> {
    assertUuid(matchId);

    const receivedAtMs = Date.now();
    const isGuess = input.action['type'] === 'submit_guess';
    let txResult:
      | {
          roomId: string;
          stageId: string;
          ownerPlayerId: string;
          publicView: MatchView;
          callerView: MatchView;
          privateDeliveries: {
            readonly playerId: string;
            readonly myPrivateState: Record<string, unknown>;
          }[];
          completedNow: boolean;
          shouldAutoFinalizeStage: boolean;
          shouldClearCanvas: boolean;
        }
      | undefined;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        txResult = await this.prismaService.db.$transaction(async (tx) => {
          // Serialize simultaneous guesses on this table before reading its version.
          // Other tables continue independently, including in a multi-instance API.
          if (isGuess) {
            await tx.$queryRaw`SELECT id FROM matches WHERE id = ${matchId}::uuid FOR NO KEY UPDATE`;
          }
          const match = await tx.match.findUnique({
            where: { id: matchId },
            include: {
              stage: {
                include: {
                  tournament: {
                    select: {
                      roomId: true,
                      room: {
                        select: { id: true, name: true, ownerPlayerId: true, settings: true },
                      },
                    },
                  },
                  gameVersion: { include: { game: { select: { gameKey: true, name: true } } } },
                },
              },
              sides: {
                orderBy: { sideNo: 'asc' },
                include: {
                  stageParticipant: {
                    include: {
                      tournamentParticipant: {
                        include: {
                          player: {
                            select: {
                              id: true,
                              displayName: true,
                              authUserId: true,
                              guestTokenHash: true,
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
              sessions: { take: 1 },
            },
          });

          if (!match || !match.sessions[0]) {
            throw new DomainException('NOT_FOUND', 'Không tìm thấy bàn đấu.', HttpStatus.NOT_FOUND);
          }

          const gameKey = match.stage.gameVersion.game.gameKey;
          const roomSettings = parseRoomSettings(match.stage.tournament.room.settings);
          const session = match.sessions[0];
          const existingEvent = await tx.gameActionEvent.findUnique({
            where: {
              sessionId_idempotencyKey: {
                sessionId: session.id,
                idempotencyKey: input.idempotencyKey,
              },
            },
          });

          if (existingEvent) {
            const nowIso = new Date().toISOString();
            return {
              roomId: match.stage.tournament.roomId,
              stageId: match.stageId,
              ownerPlayerId: match.stage.tournament.room.ownerPlayerId,
              publicView: this.mapMatchToView(match, nowIso, gameKey, null),
              callerView: this.mapMatchToView(match, nowIso, gameKey, actor.player.id),
              privateDeliveries: [] as {
                readonly playerId: string;
                readonly myPrivateState: Record<string, unknown>;
              }[],
              completedNow: false,
              shouldAutoFinalizeStage: false,
              shouldClearCanvas: false,
            };
          }

          if (match.status !== 'in_progress') {
            throw new DomainException(
              'STAGE_INVALID_STATE',
              'Ván đấu này đã kết thúc.',
              HttpStatus.CONFLICT,
            );
          }

          if (
            !options?.isAutoTimeout &&
            session.startedAt &&
            Date.now() < session.startedAt.getTime()
          ) {
            throw new DomainException(
              'STAGE_INVALID_STATE',
              'Ván đấu đang đếm ngược 3-2-1, vui lòng chờ giây lát!',
              HttpStatus.CONFLICT,
            );
          }

          const actorSide = match.sides.find(
            (s) => s.stageParticipant?.tournamentParticipant.player.id === actor.player.id,
          );

          if (!actorSide || !actorSide.stageParticipantId) {
            throw new DomainException(
              'ROLE_FORBIDDEN',
              'Bạn không thuộc cặp đấu này.',
              HttpStatus.FORBIDDEN,
            );
          }

          const prevCtx = asRecord(session.privateContext);
          if (gameKey === 'draw-and-guess' && !options?.isAutoTimeout) {
            if (session.turnDeadlineAt && receivedAtMs >= session.turnDeadlineAt.getTime()) {
              throw new DomainException(
                'STAGE_INVALID_STATE',
                'Đã hết giờ. Chờ lượt tiếp theo nhé!',
                HttpStatus.CONFLICT,
              );
            }
            const firstVersion = prevCtx['drawingStartVersion'];
            if (
              isGuess &&
              typeof firstVersion === 'number' &&
              input.expectedStateVersion < firstVersion
            ) {
              throw new DomainException(
                'MATCH_STATE_VERSION_CONFLICT',
                'Đã chuyển sang từ mới. Hãy đoán theo bức tranh hiện tại.',
                HttpStatus.CONFLICT,
              );
            }
          }
          const prevAuthState = session.authoritativeState as {
            phase?: string;
            turnIndex?: number;
            drawDurationSeconds?: number;
          } | null;

          const transition = this.matchEngine.validateAndApplyAction({
            gameKey,
            currentState:
              gameKey === 'draw-and-guess' &&
              actor.player.isBot &&
              prevAuthState?.phase === 'choosing_word'
                ? prepareBotPrompt(
                    session.authoritativeState as unknown as DrawAndGuessAuthoritativeState,
                  )
                : session.authoritativeState,
            currentStateVersion: session.stateVersion,
            expectedStateVersion: input.expectedStateVersion,
            actorSideNo: actorSide.sideNo,
            action: input.action,
            allowServerOnlyActions: options?.isAutoTimeout === true,
            nowMs: isGuess ? receivedAtMs : Date.now(),
          });

          await tx.gameActionEvent.create({
            data: {
              sessionId: session.id,
              sequenceNumber: transition.nextStateVersion,
              actorStageParticipantId: actorSide.stageParticipantId,
              idempotencyKey: input.idempotencyKey,
              expectedStateVersion: input.expectedStateVersion,
              resultingStateVersion: transition.nextStateVersion,
              actionType: String(input.action['type'] ?? 'move'),
              actionPayload: input.action as Prisma.InputJsonObject,
            },
          });

          const nextSide =
            transition.nextActiveSideNo !== null
              ? match.sides.find((s) => s.sideNo === transition.nextActiveSideNo)
              : null;
          const nextTurnParticipantId = transition.finished
            ? null
            : (nextSide?.stageParticipantId ?? null);

          const prevAfk = asRecord(prevCtx['afkCounts']);
          const nextAfk = { ...prevAfk };
          if (!options?.isAutoTimeout && !options?.isBotMove) {
            nextAfk[String(actorSide.sideNo)] = 0;
          }

          const nextPhase = transition.nextState['phase'];
          const nextTurnIndex =
            typeof transition.nextState['turnIndex'] === 'number'
              ? transition.nextState['turnIndex']
              : null;
          const isPendingNope = nextPhase === 'pending_nope';
          const isPassNope = input.action['type'] === 'pass_nope' && isPendingNope;

          let nextTurnDeadlineAt: Date | null = null;
          if (!transition.finished) {
            if (gameKey === 'draw-and-guess') {
              if (nextPhase === 'choosing_word') {
                nextTurnDeadlineAt = new Date(Date.now() + 15_000);
              } else if (nextPhase === 'drawing') {
                if (prevAuthState?.phase === 'drawing' && session.turnDeadlineAt) {
                  nextTurnDeadlineAt = session.turnDeadlineAt;
                } else {
                  const drawSec =
                    typeof transition.nextState['drawDurationSeconds'] === 'number'
                      ? transition.nextState['drawDurationSeconds']
                      : 80;
                  nextTurnDeadlineAt = new Date(Date.now() + drawSec * 1000);
                }
              } else {
                nextTurnDeadlineAt = new Date(Date.now() + 7_000);
              }
            } else if (gameKey === 'co-ca-ngua' && nextPhase === 'choose_color') {
              nextTurnDeadlineAt = new Date(Date.now() + 15_000);
            } else if (isPassNope && session.turnDeadlineAt) {
              nextTurnDeadlineAt = session.turnDeadlineAt;
            } else {
              nextTurnDeadlineAt = new Date(
                Date.now() + (isPendingNope ? 3_200 : roomSettings.turnDurationSeconds * 1000),
              );
            }
          }

          const shouldClearCanvas =
            gameKey === 'draw-and-guess' &&
            (transition.finished ||
              (nextTurnIndex !== null && nextTurnIndex !== prevAuthState?.turnIndex));

          const sessUpdate = await tx.gameSession.updateMany({
            where: { id: session.id, stateVersion: session.stateVersion },
            data: {
              authoritativeState: transition.nextState as Prisma.InputJsonObject,
              privateContext: {
                ...prevCtx,
                afkCounts: nextAfk,
                ...(gameKey === 'draw-and-guess' &&
                prevAuthState?.phase !== 'drawing' &&
                nextPhase === 'drawing'
                  ? { drawingStartVersion: transition.nextStateVersion }
                  : {}),
              } as Prisma.InputJsonObject,
              stateVersion: transition.nextStateVersion,
              turnStageParticipantId: nextTurnParticipantId,
              turnDeadlineAt: nextTurnDeadlineAt,
              status: transition.finished ? 'validated' : 'started',
              submittedAt: transition.finished ? new Date() : null,
            },
          });
          if (sessUpdate.count === 0) {
            throw new DomainException(
              'MATCH_STATE_VERSION_CONFLICT',
              'Bàn chơi vừa có nước đi mới, đang đồng bộ lại trạng thái.',
              HttpStatus.CONFLICT,
            );
          }

          let finalStatus: MatchView['status'] = match.status;
          let finalOutcome: MatchView['outcome'] = match.outcome;
          let finalWinnerSideNo: number | null = match.winnerSideNo;
          let shouldAutoFinalizeStage = false;

          if (transition.finished) {
            let resolvedWinnerSideNo: number | null = transition.winnerSideNo;
            let resolvedOutcome = transition.outcome ?? 'draw';

            // Non-bracket matches preserve true draws! Brackets require a tiebreak winner to advance.
            if (
              roomSettings.isBracket &&
              (resolvedOutcome === 'draw' || resolvedWinnerSideNo === null)
            ) {
              resolvedWinnerSideNo = 1;
              resolvedOutcome = 'side_win';
            }

            finalStatus = 'completed';
            finalOutcome = resolvedOutcome;
            finalWinnerSideNo = resolvedWinnerSideNo;

            await tx.match.update({
              where: { id: match.id },
              data: {
                status: 'completed',
                outcome: resolvedOutcome,
                winnerSideNo: resolvedWinnerSideNo,
                completedAt: new Date(),
              },
            });

            if (resolvedWinnerSideNo !== null) {
              await tx.matchSide.updateMany({
                where: { matchId: match.id, sideNo: resolvedWinnerSideNo },
                data: { isWinner: true },
              });
            }

            await tx.gameActionEvent.deleteMany({
              where: { sessionId: session.id },
            });

            // Update cumulative room seriesScores (wins stay +0 on draws, gamesPlayed +1)
            const updatedSettings = this.updateSeriesScoresInSettings(
              match.stage.tournament.room.settings,
              match.sides,
              resolvedWinnerSideNo,
            );
            await tx.room.update({
              where: { id: match.stage.tournament.roomId },
              data: { settings: updatedSettings as Prisma.InputJsonObject },
            });

            for (const side of match.sides) {
              const p = side.stageParticipant?.tournamentParticipant.player;
              if (!p || !p.authUserId) {
                continue;
              }
              const isDraw = resolvedOutcome === 'draw' || resolvedWinnerSideNo === null;
              const isWinner = !isDraw && side.sideNo === resolvedWinnerSideNo;
              const others = match.sides
                .filter((o) => o.sideNo !== side.sideNo)
                .map((o) => o.stageParticipant?.tournamentParticipant.player.displayName)
                .filter((n): n is string => Boolean(n));
              const opponentSummary =
                others.length === 1
                  ? `Đấu với ${others[0]}`
                  : others.length > 1
                    ? `Cùng bàn: ${others.join(', ')}`
                    : null;

              const dgScore =
                gameKey === 'draw-and-guess'
                  ? Number(
                      (transition.nextState as { scores?: Readonly<Record<string, number>> })
                        .scores?.[String(side.sideNo)] ?? 0,
                    )
                  : isWinner
                    ? 1
                    : 0;

              await this.recordAccountPlayHistoryInTx(tx, {
                playerId: p.id,
                authUserId: p.authUserId,
                gameKey,
                gameName: match.stage.gameVersion.game.name,
                playMode: 'head_to_head',
                roomName: match.stage.tournament.room.name,
                outcomeLabel: isDraw
                  ? 'Hòa bàn cờ'
                  : isWinner
                    ? 'Thắng ván đấu 🏆'
                    : 'Hoàn thành ván đấu',
                isWin: isWinner,
                scoreValue: dgScore,
                opponentSummary,
              });
            }

            await this.advanceBracketIfRoundCompleteInTx(tx, {
              stageId: match.stageId,
              roundNumber: match.roundNumber,
              gameVersionId: match.stage.gameVersionId,
              gameKey,
              gameConfig: match.stage.gameConfig,
              durationSeconds: match.stage.durationSeconds,
              turnDurationSeconds: roomSettings.turnDurationSeconds,
            });

            const remainingInProgress = await tx.match.count({
              where: { stageId: match.stageId, status: 'in_progress' },
            });
            shouldAutoFinalizeStage = remainingInProgress === 0;
          }

          const inMemoryUpdated = {
            ...match,
            status: finalStatus,
            outcome: finalOutcome,
            winnerSideNo: finalWinnerSideNo,
            sides: match.sides.map((s) => ({
              ...s,
              isWinner: finalWinnerSideNo !== null ? s.sideNo === finalWinnerSideNo : s.isWinner,
            })),
            sessions: [
              {
                ...session,
                stateVersion: transition.nextStateVersion,
                authoritativeState: transition.nextState,
                turnStageParticipantId: nextTurnParticipantId,
                turnDeadlineAt: nextTurnDeadlineAt,
              },
            ],
          };

          const nowIso = new Date().toISOString();
          const deliveries: {
            readonly playerId: string;
            readonly myPrivateState: Record<string, unknown>;
          }[] = [];

          for (const s of match.sides) {
            const p = s.stageParticipant?.tournamentParticipant.player;
            if (!p || isBotTokenHash(p.guestTokenHash)) continue;
            const priv = this.matchEngine.projectPrivateView(
              gameKey,
              transition.nextState,
              s.sideNo,
            );
            if (priv !== null) {
              deliveries.push({ playerId: p.id, myPrivateState: priv });
            }
          }

          return {
            roomId: match.stage.tournament.roomId,
            stageId: match.stageId,
            ownerPlayerId: match.stage.tournament.room.ownerPlayerId,
            publicView: this.mapMatchToView(inMemoryUpdated, nowIso, gameKey, null),
            callerView: this.mapMatchToView(inMemoryUpdated, nowIso, gameKey, actor.player.id),
            privateDeliveries: deliveries,
            completedNow: transition.finished,
            shouldAutoFinalizeStage,
            shouldClearCanvas,
          };
        });
        break;
      } catch (err) {
        const isUniqueConflict =
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: unknown }).code === 'P2002';
        const isVersionConflict =
          err instanceof DomainException && err.code === 'MATCH_STATE_VERSION_CONFLICT';
        if (
          input.action['type'] === 'submit_guess' &&
          attempt < 2 &&
          (isUniqueConflict || isVersionConflict)
        ) {
          continue;
        }
        if (isUniqueConflict) {
          throw new DomainException(
            'MATCH_STATE_VERSION_CONFLICT',
            'Bàn chơi vừa có nước đi mới, đang đồng bộ lại trạng thái.',
            HttpStatus.CONFLICT,
          );
        }
        throw err;
      }
    }

    if (!txResult) {
      throw new DomainException(
        'MATCH_STATE_VERSION_CONFLICT',
        'Bàn chơi vừa có nước đi mới, đang đồng bộ lại trạng thái.',
        HttpStatus.CONFLICT,
      );
    }

    const {
      roomId,
      stageId: finishedStageId,
      ownerPlayerId,
      publicView,
      callerView,
      privateDeliveries,
      completedNow,
      shouldAutoFinalizeStage,
      shouldClearCanvas,
    } = txResult;

    if (shouldClearCanvas) {
      this.realtimeBus.clearDrawCanvas(matchId);
      this.realtimeBus.emitToRoom(roomId, 'match:draw:cleared', { matchId });
    }

    this.realtimeBus.emitToRoom(roomId, 'match:state', publicView);
    for (const d of privateDeliveries) {
      this.realtimeBus.emitToPlayer(d.playerId, 'match:private-state', {
        matchId: publicView.matchId,
        stateVersion: publicView.stateVersion,
        myPrivateState: d.myPrivateState,
      });
    }
    if (completedNow) {
      this.realtimeBus.emitToRoom(roomId, 'match:completed', {
        matchId: publicView.matchId,
        stageId: publicView.stageId,
        outcome: publicView.outcome,
        winnerSideNo: publicView.winnerSideNo,
      });
      if (shouldAutoFinalizeStage) {
        const systemActor: AuthenticatedActor = {
          authUserId: null,
          platformRoles: ['admin'],
          player: {
            id: ownerPlayerId,
            displayName: 'System',
            avatarUrl: null,
            isGuest: true,
            isBot: false,
            platformRoles: ['admin'],
          },
        };
        try {
          await this.finalizeStage(finishedStageId, systemActor, randomUUID());
        } catch {
          // Concurrent finalize
        }
      } else {
        this.realtimeBus.emitToRoom(roomId, 'tournament:updated', { roomId });
      }
    }

    return callerView;
  }

  async getPlayerStageSession(
    stageId: string,
    actor: AuthenticatedActor,
  ): Promise<PlayerStageSessionView> {
    assertUuid(stageId);

    const stage = await this.prismaService.db.tournamentStage.findUnique({
      where: { id: stageId },
      include: {
        gameVersion: { include: { game: { select: { gameKey: true, name: true } } } },
      },
    });

    if (!stage || stage.playMode === 'head_to_head') {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Vòng đấu này sử dụng bàn đấu đối kháng trực tiếp.',
        HttpStatus.CONFLICT,
      );
    }

    const sp = await this.prismaService.db.stageParticipant.findFirst({
      where: {
        stageId: stage.id,
        status: { in: ['active', 'qualified', 'eliminated'] },
        tournamentParticipant: { playerId: actor.player.id },
      },
    });

    if (!sp) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Bạn không nằm trong danh sách thi đấu của vòng này.',
        HttpStatus.FORBIDDEN,
      );
    }

    const soloPlayMode: 'elimination' | 'score_attack' =
      stage.playMode === 'elimination' ? 'elimination' : 'score_attack';

    let session = await this.prismaService.db.gameSession.findFirst({
      where: { stageId: stage.id, stageParticipantId: sp.id },
      include: { attempts: { orderBy: { attemptNumber: 'asc' } } },
    });

    if (!session) {
      session = await this.prismaService.db.gameSession.create({
        data: {
          stageId: stage.id,
          scope: 'participant',
          stageParticipantId: sp.id,
          gameVersionId: stage.gameVersionId,
          publicSeed: `${stage.id}:late`,
          publicConfig: asRecord(stage.gameConfig) as Prisma.InputJsonObject,
          status: 'started',
          startedAt: new Date(),
          deadlineAt: stage.deadlineAt,
        },
        include: { attempts: { orderBy: { attemptNumber: 'asc' } } },
      });
    }

    return this.mapPlayerSession({ ...stage, playMode: soloPlayMode }, session);
  }

  private mapPlayerSession(
    stage: {
      readonly id: string;
      readonly playMode: 'elimination' | 'score_attack';
      readonly maxAttempts: number;
      readonly gameVersion: {
        readonly game: { readonly gameKey: string; readonly name: string };
      };
    },
    session: {
      readonly id: string;
      readonly publicSeed: unknown;
      readonly publicConfig: unknown;
      readonly deadlineAt: Date | null;
      readonly attempts: readonly {
        readonly id: string;
        readonly attemptNumber: number;
        readonly status: PlayerAttemptView['status'];
        readonly score: Prisma.Decimal | null;
        readonly elapsedMs: number | null;
        readonly normalizedMetrics: unknown;
        readonly validationMessage: string | null;
      }[];
    },
  ): PlayerStageSessionView {
    const seedStr =
      typeof session.publicSeed === 'string' ? session.publicSeed : String(session.id);

    return {
      sessionId: session.id,
      stageId: stage.id,
      gameKey: stage.gameVersion.game.gameKey,
      gameName: stage.gameVersion.game.name,
      playMode: stage.playMode,
      publicSeed: seedStr,
      publicConfig: asRecord(session.publicConfig),
      maxAttempts: stage.maxAttempts,
      deadlineAt: session.deadlineAt ? session.deadlineAt.toISOString() : null,
      serverNow: new Date().toISOString(),
      attempts: session.attempts.map((a) => {
        const metrics = asRecord(a.normalizedMetrics);
        const movesRaw = metrics['movesCount'];
        return {
          attemptId: a.id,
          attemptNumber: a.attemptNumber,
          status: a.status,
          score: a.score !== null ? Number(a.score) : null,
          elapsedMs: a.elapsedMs,
          movesCount: typeof movesRaw === 'number' ? movesRaw : null,
          validationMessage: a.validationMessage,
        };
      }),
    };
  }

  async startPlayerAttempt(
    stageId: string,
    actor: AuthenticatedActor,
    idempotencyKey: string,
  ): Promise<{
    readonly session: PlayerStageSessionView;
    readonly activeAttempt: PlayerAttemptView;
  }> {
    const stageMeta = await this.prismaService.db.tournamentStage.findUnique({
      where: { id: stageId },
      select: { status: true, startedAt: true },
    });
    if (!stageMeta || stageMeta.status !== 'running') {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Vòng đấu hiện chưa mở hoặc đã kết thúc.',
        HttpStatus.CONFLICT,
      );
    }
    if (stageMeta.startedAt && Date.now() < stageMeta.startedAt.getTime()) {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Vòng đấu đang đếm ngược 3-2-1, vui lòng chờ giây lát!',
        HttpStatus.CONFLICT,
      );
    }

    const sessionView = await this.getPlayerStageSession(stageId, actor);

    const existingByKey = await this.prismaService.db.gameAttempt.findUnique({
      where: { idempotencyKey },
    });

    if (existingByKey && existingByKey.sessionId === sessionView.sessionId) {
      const found = sessionView.attempts.find((a) => a.attemptId === existingByKey.id)!;
      return { session: sessionView, activeAttempt: found };
    }

    const activeUnfinished = sessionView.attempts.find((a) => a.status === 'started');
    if (activeUnfinished) {
      return { session: sessionView, activeAttempt: activeUnfinished };
    }

    if (sessionView.attempts.length >= sessionView.maxAttempts) {
      throw new DomainException(
        'ATTEMPT_ALREADY_SUBMITTED',
        'Bạn đã sử dụng hết số lượt chơi của vòng này.',
        HttpStatus.CONFLICT,
      );
    }

    if (sessionView.deadlineAt && Date.now() > new Date(sessionView.deadlineAt).getTime()) {
      throw new DomainException(
        'SUBMISSION_TOO_LATE',
        'Vòng đấu đã hết thời gian.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    await this.prismaService.db.gameAttempt.create({
      data: {
        sessionId: sessionView.sessionId,
        attemptNumber: sessionView.attempts.length + 1,
        idempotencyKey,
        status: 'started',
        startedAt: new Date(),
      },
    });

    const refreshed = await this.getPlayerStageSession(stageId, actor);
    const activeAttempt = refreshed.attempts[refreshed.attempts.length - 1]!;
    return { session: refreshed, activeAttempt };
  }

  async submitPlayerAttempt(
    attemptId: string,
    actor: AuthenticatedActor,
    idempotencyKey: string,
    rawSubmission: Record<string, unknown>,
  ): Promise<PlayerAttemptView> {
    assertUuid(attemptId);

    const attempt = await this.prismaService.db.gameAttempt.findUnique({
      where: { id: attemptId },
      include: {
        session: {
          include: {
            stageParticipant: {
              include: {
                tournamentParticipant: { select: { playerId: true } },
              },
            },
            stage: {
              include: {
                tournament: { select: { roomId: true } },
                gameVersion: { include: { game: { select: { gameKey: true } } } },
              },
            },
          },
        },
      },
    });

    if (!attempt || !attempt.session.stageParticipant) {
      throw new DomainException('NOT_FOUND', 'Không tìm thấy lượt chơi.', HttpStatus.NOT_FOUND);
    }

    if (attempt.session.stageParticipant.tournamentParticipant.playerId !== actor.player.id) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Bạn không sở hữu lượt chơi này.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (attempt.status === 'validated' || attempt.status === 'submitted') {
      const metrics = asRecord(attempt.normalizedMetrics);
      const savedKey = metrics['submitIdempotencyKey'];
      if (savedKey === idempotencyKey) {
        return {
          attemptId: attempt.id,
          attemptNumber: attempt.attemptNumber,
          status: attempt.status,
          score: attempt.score !== null ? Number(attempt.score) : null,
          elapsedMs: attempt.elapsedMs,
          movesCount: typeof metrics['movesCount'] === 'number' ? metrics['movesCount'] : null,
          validationMessage: attempt.validationMessage,
        };
      }
      throw new DomainException(
        'ATTEMPT_ALREADY_SUBMITTED',
        'Lượt chơi này đã được ghi nhận kết quả trước đó.',
        HttpStatus.CONFLICT,
      );
    }

    const stage = attempt.session.stage;
    if (stage.status !== 'running') {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Vòng đấu hiện đã đóng nhận kết quả.',
        HttpStatus.CONFLICT,
      );
    }

    const now = new Date();
    if (stage.startedAt && now.getTime() < stage.startedAt.getTime()) {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Vòng đấu đang đếm ngược 3-2-1, chưa thể gửi kết quả.',
        HttpStatus.CONFLICT,
      );
    }
    const startedAt =
      stage.playMode === 'elimination'
        ? (stage.startedAt ?? attempt.startedAt ?? attempt.createdAt)
        : (attempt.startedAt ?? attempt.createdAt);
    const gameKey = stage.gameVersion.game.gameKey;
    const seedStr =
      typeof attempt.session.publicSeed === 'string'
        ? attempt.session.publicSeed
        : String(attempt.session.id);

    if (stage.playMode === 'elimination') {
      const verified = this.eliminationEngine.verifyCompletion({
        gameKey,
        seed: seedStr,
        gameConfig: attempt.session.publicConfig,
        rawSubmission,
        startedAt,
        serverReceivedAt: now,
        deadlineAt: attempt.session.deadlineAt,
      });

      const updRes = await this.prismaService.db.gameAttempt.updateMany({
        where: { id: attempt.id, status: 'started' },
        data: {
          status: 'validated',
          validatedResult: { completed: true } as Prisma.InputJsonObject,
          normalizedMetrics: {
            movesCount: verified.movesCount,
            submitIdempotencyKey: idempotencyKey,
          } as Prisma.InputJsonObject,
          elapsedMs: verified.elapsedMs,
          submittedAt: now,
          serverReceivedAt: now,
          validatedAt: now,
        },
      });
      if (updRes.count === 0) {
        throw new DomainException(
          'ATTEMPT_ALREADY_SUBMITTED',
          'Lượt chơi này đã được ghi nhận kết quả trước đó.',
          HttpStatus.CONFLICT,
        );
      }

      this.scheduleDebouncedLeaderboardBroadcast(stage.id, stage.tournament.roomId);
      await this.tryAutoFinalizeIfAllParticipantsDone(stage.id);

      return {
        attemptId: attempt.id,
        attemptNumber: attempt.attemptNumber,
        status: 'validated',
        score: null,
        elapsedMs: verified.elapsedMs,
        movesCount: verified.movesCount,
        validationMessage: null,
      };
    }

    // score_attack
    const verifiedScore = this.scoreEngine.verifyTimedAttempt({
      gameKey,
      rawSubmission,
      startedAt,
      serverReceivedAt: now,
      deadlineAt: attempt.session.deadlineAt,
      seed: seedStr,
      gameConfig: attempt.session.publicConfig,
    });

    const updRes = await this.prismaService.db.gameAttempt.updateMany({
      where: { id: attempt.id, status: 'started' },
      data: {
        status: 'validated',
        validatedResult: {
          score: verifiedScore.verifiedScore,
          flaps: verifiedScore.flaps,
          movesCount: verifiedScore.movesCount,
        } as Prisma.InputJsonObject,
        normalizedMetrics: {
          flaps: verifiedScore.flaps,
          movesCount: verifiedScore.movesCount,
          durationMs: verifiedScore.durationMs,
          submitIdempotencyKey: idempotencyKey,
        } as Prisma.InputJsonObject,
        score: verifiedScore.verifiedScore,
        elapsedMs: verifiedScore.durationMs,
        submittedAt: now,
        serverReceivedAt: now,
        validatedAt: now,
      },
    });
    if (updRes.count === 0) {
      throw new DomainException(
        'ATTEMPT_ALREADY_SUBMITTED',
        'Lượt chơi này đã được ghi nhận kết quả trước đó.',
        HttpStatus.CONFLICT,
      );
    }

    this.scheduleDebouncedLeaderboardBroadcast(stage.id, stage.tournament.roomId);
    await this.tryAutoFinalizeIfAllParticipantsDone(stage.id);

    return {
      attemptId: attempt.id,
      attemptNumber: attempt.attemptNumber,
      status: 'validated',
      score: verifiedScore.verifiedScore,
      elapsedMs: verifiedScore.durationMs,
      movesCount: verifiedScore.movesCount,
      validationMessage: null,
    };
  }

  private scheduleDebouncedLeaderboardBroadcast(stageId: string, roomId: string): void {
    if (this.leaderboardTimers.has(stageId)) {
      return;
    }
    const timer = setTimeout(() => {
      this.leaderboardTimers.delete(stageId);
      void this.getStageLeaderboard(stageId)
        .then((board) => {
          this.realtimeBus.emitToRoom(roomId, 'leaderboard:snapshot', board);
        })
        .catch(() => undefined);
    }, 1_500);
    this.leaderboardTimers.set(stageId, timer);
  }

  async getStageLeaderboard(
    stageId: string,
    viewer?: AuthenticatedActor | null,
  ): Promise<StageLeaderboardView> {
    await this.assertCanViewStage(stageId, viewer);

    const stage = await this.prismaService.db.tournamentStage.findUnique({
      where: { id: stageId },
      include: {
        gameVersion: { include: { game: { select: { gameKey: true } } } },
        results: {
          orderBy: { rank: 'asc' },
          include: {
            stageParticipant: {
              include: {
                tournamentParticipant: {
                  include: {
                    player: {
                      select: { id: true, displayName: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!stage) {
      throw new DomainException('NOT_FOUND', 'Không tìm thấy vòng đấu.', HttpStatus.NOT_FOUND);
    }

    if (stage.status === 'completed' && stage.results.length > 0) {
      const rows: LeaderboardRow[] = stage.results.map((r) => {
        const m = asRecord(r.metrics);
        return {
          rank: r.rank,
          playerId: r.stageParticipant.tournamentParticipant.player.id,
          displayName: r.stageParticipant.tournamentParticipant.player.displayName,
          score: r.score !== null ? Number(r.score) : null,
          elapsedMs: typeof m['elapsedMs'] === 'number' ? m['elapsedMs'] : null,
          movesCount: typeof m['movesCount'] === 'number' ? m['movesCount'] : null,
          qualified: r.qualified,
          resultStatus: r.resultStatus,
        };
      });

      return {
        stageId: stage.id,
        stageStatus: stage.status,
        isFinal: true,
        rows,
        updatedAt: new Date().toISOString(),
      };
    }

    // Provisional live leaderboard
    const computedRows = await this.computeProvisionalRanking(stage);
    return {
      stageId: stage.id,
      stageStatus: stage.status,
      isFinal: false,
      rows: computedRows.map((r) => ({
        rank: r.rank,
        playerId: r.playerId,
        displayName: r.displayName,
        score: r.score,
        elapsedMs: r.elapsedMs,
        movesCount: r.movesCount,
        qualified: r.qualified,
        resultStatus: r.resultStatus,
      })),
      updatedAt: new Date().toISOString(),
    };
  }

  private async computeProvisionalRanking(stage: {
    readonly id: string;
    readonly playMode: 'head_to_head' | 'elimination' | 'score_attack';
    readonly advancementRule: unknown;
    readonly scoringRule: unknown;
    readonly gameVersion?: { readonly game: { readonly gameKey: string } };
  }): Promise<
    {
      readonly rank: number;
      readonly stageParticipantId: string;
      readonly tournamentParticipantId: string;
      readonly playerId: string;
      readonly displayName: string;
      readonly score: number | null;
      readonly elapsedMs: number | null;
      readonly movesCount: number | null;
      readonly qualified: boolean;
      readonly resultStatus: string;
    }[]
  > {
    const parsedAdv = AdvancementRuleSchema.safeParse(stage.advancementRule);
    const advancementRule: AdvancementRule = parsedAdv.success
      ? parsedAdv.data
      : stage.playMode === 'head_to_head'
        ? { type: 'bracket_winner' }
        : { type: 'top_percent', value: 50 };

    const participants = await this.prismaService.db.stageParticipant.findMany({
      where: { stageId: stage.id },
      include: {
        tournamentParticipant: {
          include: { player: { select: { id: true, displayName: true } } },
        },
        ownedSessions: {
          include: {
            attempts: {
              where: { status: 'validated' },
              orderBy: { attemptNumber: 'asc' },
            },
          },
        },
        matchSides: {
          include: {
            match: {
              include: {
                sessions: { take: 1, select: { authoritativeState: true } },
              },
            },
          },
        },
      },
    });

    if (stage.playMode === 'elimination') {
      const candidates = participants.map((sp) => {
        const bestAttempt = sp.ownedSessions[0]?.attempts[0] ?? null;
        const metrics = bestAttempt ? asRecord(bestAttempt.normalizedMetrics) : {};
        return {
          stageParticipantId: sp.id,
          tournamentParticipantId: sp.tournamentParticipantId,
          playerId: sp.tournamentParticipant.player.id,
          displayName: sp.tournamentParticipant.player.displayName,
          completed: Boolean(bestAttempt),
          elapsedMs: bestAttempt?.elapsedMs ?? null,
          movesCount: typeof metrics['movesCount'] === 'number' ? metrics['movesCount'] : null,
          serverReceivedAtMs: bestAttempt?.serverReceivedAt
            ? bestAttempt.serverReceivedAt.getTime()
            : null,
        };
      });

      const ranked = this.eliminationEngine.rankParticipants(candidates, advancementRule);
      const tpMap = new Map(
        candidates.map((c) => [c.stageParticipantId, c.tournamentParticipantId]),
      );
      return ranked.map((r) => ({
        rank: r.rank,
        stageParticipantId: r.stageParticipantId,
        tournamentParticipantId: tpMap.get(r.stageParticipantId)!,
        playerId: r.playerId,
        displayName: r.displayName,
        score: null,
        elapsedMs: r.elapsedMs,
        movesCount: r.movesCount,
        qualified: r.qualified,
        resultStatus: r.resultStatus,
      }));
    }

    if (stage.playMode === 'score_attack') {
      const scoringObj = asRecord(stage.scoringRule);
      const parsedAgg = ScoreAggregationSchema.safeParse(scoringObj['aggregation']);
      const aggregation: ScoreAggregation = parsedAgg.success ? parsedAgg.data : 'best';

      const candidates = participants.map((sp) => {
        const attempts = (sp.ownedSessions[0]?.attempts ?? []).map((a) => ({
          score: a.score !== null ? Number(a.score) : 0,
          durationMs: a.elapsedMs ?? 0,
          serverReceivedAtMs: a.serverReceivedAt ? a.serverReceivedAt.getTime() : 0,
        }));
        return {
          stageParticipantId: sp.id,
          tournamentParticipantId: sp.tournamentParticipantId,
          playerId: sp.tournamentParticipant.player.id,
          displayName: sp.tournamentParticipant.player.displayName,
          attempts,
        };
      });

      const ranked = this.scoreEngine.rankParticipants(candidates, aggregation, advancementRule);
      const tpMap = new Map(
        candidates.map((c) => [c.stageParticipantId, c.tournamentParticipantId]),
      );
      return ranked.map((r) => ({
        rank: r.rank,
        stageParticipantId: r.stageParticipantId,
        tournamentParticipantId: tpMap.get(r.stageParticipantId)!,
        playerId: r.playerId,
        displayName: r.displayName,
        score: r.aggregatedScore,
        elapsedMs: r.bestDurationMs,
        movesCount: null,
        qualified: r.qualified,
        resultStatus: r.resultStatus,
      }));
    }

    // head_to_head ranking (draw-and-guess uses numeric points; others use wins + highest round)
    const isDrawAndGuess = stage.gameVersion?.game.gameKey === 'draw-and-guess';
    const stats = participants.map((sp) => {
      let wins = 0;
      let highestRound = 0;
      let drawGuessPoints = 0;
      for (const ms of sp.matchSides) {
        if (ms.match.roundNumber > highestRound) {
          highestRound = ms.match.roundNumber;
        }
        if (ms.isWinner) {
          wins += 1;
        }
        if (isDrawAndGuess) {
          const authState = ms.match.sessions[0]?.authoritativeState as
            { readonly scores?: Readonly<Record<string, number>> } | null | undefined;
          const pts = Number(authState?.scores?.[String(ms.sideNo)] ?? 0);
          if (Number.isFinite(pts)) {
            drawGuessPoints += pts;
          }
        }
      }
      return {
        stageParticipantId: sp.id,
        tournamentParticipantId: sp.tournamentParticipantId,
        playerId: sp.tournamentParticipant.player.id,
        displayName: sp.tournamentParticipant.player.displayName,
        wins,
        highestRound,
        drawGuessPoints,
      };
    });

    stats.sort((a, b) => {
      if (isDrawAndGuess && b.drawGuessPoints !== a.drawGuessPoints) {
        return b.drawGuessPoints - a.drawGuessPoints;
      }
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.highestRound !== a.highestRound) return b.highestRound - a.highestRound;
      return a.stageParticipantId.localeCompare(b.stageParticipantId);
    });

    const quota = computeAdvancementQuota(stats.length, advancementRule);

    return stats.map((s, idx) => ({
      rank: idx + 1,
      stageParticipantId: s.stageParticipantId,
      tournamentParticipantId: s.tournamentParticipantId,
      playerId: s.playerId,
      displayName: s.displayName,
      score: isDrawAndGuess ? s.drawGuessPoints : s.wins,
      elapsedMs: null,
      movesCount: null,
      qualified:
        idx + 1 <= quota && (isDrawAndGuess ? s.wins > 0 || s.drawGuessPoints > 0 : s.wins > 0),
      resultStatus: 'VALID',
    }));
  }

  async finalizeStage(
    stageId: string,
    actor: AuthenticatedActor,
    requestId: string,
  ): Promise<StageBrief> {
    assertUuid(stageId);

    const stage = await this.prismaService.db.tournamentStage.findUnique({
      where: { id: stageId },
      include: {
        tournament: {
          include: {
            room: { select: { id: true, name: true } },
            stages: { orderBy: { stageNumber: 'asc' } },
          },
        },
        gameVersion: { include: { game: { select: { gameKey: true, name: true } } } },
      },
    });

    if (!stage) {
      throw new DomainException('NOT_FOUND', 'Không tìm thấy vòng đấu.', HttpStatus.NOT_FOUND);
    }

    const roomId = stage.tournament.room.id;
    await this.assertRoomHostOrAdmin(roomId, actor);

    // Idempotent return if already completed
    if (stage.status === 'completed') {
      return this.toStageBrief(stage);
    }

    if (stage.status !== 'running' && stage.status !== 'closing' && stage.status !== 'paused') {
      throw new DomainException(
        'STAGE_INVALID_STATE',
        'Vòng đấu chưa diễn ra nên chưa thể tổng kết.',
        HttpStatus.CONFLICT,
      );
    }

    if (stage.playMode === 'head_to_head') {
      const unfinishedMatches = await this.prismaService.db.match.count({
        where: { stageId: stage.id, status: 'in_progress' },
      });
      if (unfinishedMatches > 0) {
        throw new DomainException(
          'STAGE_INVALID_STATE',
          `Còn ${unfinishedMatches} bàn cờ đang đấu dở, hãy chờ các cặp đánh xong trước khi tổng kết.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const pendingTimer = this.leaderboardTimers.get(stage.id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.leaderboardTimers.delete(stage.id);
    }

    const ranked = await this.computeProvisionalRanking(stage);
    const nextStage =
      stage.tournament.stages.find((s) => s.stageNumber === stage.stageNumber + 1) ?? null;
    const qualifiedEntries = ranked.filter((r) => r.qualified);
    const now = new Date();

    const completedStage = await this.prismaService.db.$transaction(async (tx) => {
      for (const entry of ranked) {
        await tx.stageResult.upsert({
          where: {
            stageId_stageParticipantId: {
              stageId: stage.id,
              stageParticipantId: entry.stageParticipantId,
            },
          },
          update: {},
          create: {
            stageId: stage.id,
            stageParticipantId: entry.stageParticipantId,
            rank: entry.rank,
            score: entry.score,
            metrics: {
              elapsedMs: entry.elapsedMs,
              movesCount: entry.movesCount,
            } as Prisma.InputJsonObject,
            qualified: entry.qualified,
            resultStatus: entry.resultStatus,
            adjudicatedBy: actor.player.id,
            adjudicatedAt: now,
          },
        });

        await tx.stageParticipant.update({
          where: { id: entry.stageParticipantId },
          data: {
            status: entry.qualified ? 'qualified' : 'eliminated',
            qualifiedAt: entry.qualified ? now : null,
            eliminatedAt: entry.qualified ? null : now,
          },
        });
      }

      const canAdvanceToNextStage = nextStage !== null && qualifiedEntries.length >= 2;

      if (canAdvanceToNextStage && nextStage) {
        let seedIdx = 1;
        for (const q of qualifiedEntries) {
          await tx.stageParticipant.upsert({
            where: {
              stageId_tournamentParticipantId: {
                stageId: nextStage.id,
                tournamentParticipantId: q.tournamentParticipantId,
              },
            },
            update: { status: 'active', seed: seedIdx },
            create: {
              stageId: nextStage.id,
              tournamentParticipantId: q.tournamentParticipantId,
              status: 'active',
              seed: seedIdx,
            },
          });
          seedIdx += 1;
        }

        await tx.tournamentStage.update({
          where: { id: nextStage.id },
          data: { status: 'ready' },
        });
      } else {
        // Finalize entire tournament & crown champion!
        for (const entry of ranked) {
          await tx.tournamentParticipant.update({
            where: { id: entry.tournamentParticipantId },
            data: {
              finalRank: entry.rank,
              status:
                entry.rank === 1 && entry.resultStatus === 'VALID' ? 'qualified' : 'eliminated',
            },
          });
        }

        if (nextStage) {
          await tx.tournamentStage.updateMany({
            where: {
              tournamentId: stage.tournamentId,
              stageNumber: { gt: stage.stageNumber },
              status: { in: ['draft', 'ready'] },
            },
            data: { status: 'cancelled' },
          });
        }

        await tx.tournament.update({
          where: { id: stage.tournamentId },
          data: { status: 'completed', completedAt: now },
        });

        await tx.room.update({
          where: { id: roomId },
          data: { status: 'finished' },
        });
      }

      const finalized = await tx.tournamentStage.update({
        where: { id: stage.id },
        data: { status: 'completed', completedAt: now },
        include: {
          gameVersion: { include: { game: { select: { gameKey: true, name: true } } } },
        },
      });

      if (stage.playMode !== 'head_to_head') {
        const playerRecords = await tx.player.findMany({
          where: { id: { in: ranked.map((r) => r.playerId) }, authUserId: { not: null } },
          select: { id: true, authUserId: true },
        });
        const authByPlayerId = new Map(playerRecords.map((p) => [p.id, p.authUserId]));

        for (const entry of ranked) {
          const authUserId = authByPlayerId.get(entry.playerId) ?? null;
          if (!authUserId) continue;
          const isTop1 = entry.rank === 1 && entry.resultStatus === 'VALID';
          await this.recordAccountPlayHistoryInTx(tx, {
            playerId: entry.playerId,
            authUserId,
            gameKey: stage.gameVersion.game.gameKey,
            gameName: stage.gameVersion.game.name,
            playMode: stage.playMode,
            roomName: stage.tournament.room.name,
            outcomeLabel: isTop1 ? 'Hạng #1 🏆' : `Hạng #${entry.rank}`,
            isWin: isTop1,
            scoreValue: entry.score,
            opponentSummary: `${ranked.length} người tham gia`,
          });
        }
      }

      if (!actor.player.isGuest) {
        await this.auditService.record(
          {
            actorPlayerId: actor.player.id,
            actorAuthUserId: actor.authUserId,
            actorType: 'player',
            roomId,
            tournamentId: stage.tournamentId,
            stageId: stage.id,
            action: 'STAGE_FINALIZED',
            metadata: {
              qualifiedCount: qualifiedEntries.length,
              nextStageId: canAdvanceToNextStage ? (nextStage?.id ?? null) : null,
            } as Prisma.InputJsonObject,
            requestId,
          },
          tx,
        );
      }

      return finalized;
    });

    const brief = this.toStageBrief(completedStage);
    const finalBoard: StageLeaderboardView = {
      stageId: stage.id,
      stageStatus: completedStage.status,
      isFinal: true,
      rows: ranked.map((r) => ({
        rank: r.rank,
        playerId: r.playerId,
        displayName: r.displayName,
        score: r.score,
        elapsedMs: r.elapsedMs,
        movesCount: r.movesCount,
        qualified: r.qualified,
        resultStatus: r.resultStatus,
      })),
      updatedAt: new Date().toISOString(),
    };
    this.realtimeBus.emitToRoom(roomId, 'leaderboard:snapshot', finalBoard);
    this.realtimeBus.emitToRoom(roomId, 'stage:completed', {
      stageId: stage.id,
      qualifiedCount: qualifiedEntries.length,
    });
    this.realtimeBus.emitToRoom(roomId, 'tournament:updated', { roomId });

    return brief;
  }

  private async tryAutoFinalizeIfAllParticipantsDone(stageId: string): Promise<void> {
    const stage = await this.prismaService.db.tournamentStage.findUnique({
      where: { id: stageId },
      include: {
        tournament: { select: { room: { select: { ownerPlayerId: true } } } },
      },
    });

    if (!stage || stage.status !== 'running' || stage.playMode === 'head_to_head') {
      return;
    }

    const participants = await this.prismaService.db.stageParticipant.findMany({
      where: { stageId: stage.id, status: 'active' },
      include: {
        ownedSessions: {
          include: {
            attempts: { orderBy: { attemptNumber: 'asc' } },
          },
        },
      },
    });
    if (participants.length === 0) return;

    const allDone =
      stage.playMode === 'elimination'
        ? participants.every((sp) =>
            (sp.ownedSessions[0]?.attempts ?? []).some((a) => a.status === 'validated'),
          )
        : participants.every((sp) => {
            const atts = sp.ownedSessions[0]?.attempts ?? [];
            return atts.length >= stage.maxAttempts && atts.every((a) => a.status !== 'started');
          });

    if (!allDone) return;

    const systemActor: AuthenticatedActor = {
      authUserId: null,
      platformRoles: ['admin'],
      player: {
        id: stage.tournament.room.ownerPlayerId,
        displayName: 'System',
        avatarUrl: null,
        isGuest: true,
        isBot: false,
        platformRoles: ['admin'],
      },
    };
    try {
      await this.finalizeStage(stage.id, systemActor, randomUUID());
    } catch {
      // Already finalized concurrently
    }
  }

  async autoFinalizeDueStages(): Promise<number> {
    const cutoff = new Date(Date.now() - 2_500);
    const expiredStages = await this.prismaService.db.tournamentStage.findMany({
      where: {
        status: 'running',
        playMode: { not: 'head_to_head' },
        deadlineAt: { lte: cutoff },
      },
      include: {
        tournament: {
          select: {
            room: { select: { ownerPlayerId: true } },
          },
        },
      },
      take: 25,
    });

    let finalized = 0;
    for (const st of expiredStages) {
      const systemActor: AuthenticatedActor = {
        authUserId: null,
        platformRoles: ['admin'],
        player: {
          id: st.tournament.room.ownerPlayerId,
          displayName: 'System',
          avatarUrl: null,
          isGuest: true,
          isBot: false,
          platformRoles: ['admin'],
        },
      };
      try {
        await this.finalizeStage(st.id, systemActor, randomUUID());
        finalized += 1;
      } catch {
        // Stage already finalized concurrently
      }
    }
    return finalized;
  }

  async hasActiveScheduledWork(): Promise<boolean> {
    const [activeMatchCount, runningStageCount] = await Promise.all([
      this.prismaService.db.gameSession.count({
        where: { scope: 'match', status: 'started' },
      }),
      this.prismaService.db.tournamentStage.count({
        where: { status: 'running', playMode: { not: 'head_to_head' } },
      }),
    ]);
    return activeMatchCount > 0 || runningStageCount > 0;
  }

  async processPendingBotTurns(): Promise<number> {
    const activeSessions = await this.prismaService.db.gameSession.findMany({
      where: { scope: 'match', status: 'started' },
      include: {
        match: {
          include: {
            stage: {
              include: {
                gameVersion: { include: { game: { select: { gameKey: true } } } },
              },
            },
            sides: {
              orderBy: { sideNo: 'asc' },
              include: {
                stageParticipant: {
                  include: {
                    tournamentParticipant: {
                      include: {
                        player: {
                          select: {
                            id: true,
                            displayName: true,
                            avatarUrl: true,
                            guestTokenHash: true,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      take: 40,
    });

    const nowMs = Date.now();
    let executed = 0;
    for (const sess of activeSessions) {
      if (!sess.match || sess.match.status !== 'in_progress') continue;
      // Do not execute bot moves while players are still in the 3-2-1 countdown window!
      if (sess.startedAt && sess.startedAt.getTime() > nowMs) continue;
      // The timeout worker runs in parallel. It owns expired turns, including overdue drawing hints.
      if (sess.turnDeadlineAt && sess.turnDeadlineAt.getTime() <= nowMs) continue;
      const gameKey = sess.match.stage.gameVersion.game.gameKey;

      // During Mèo Nổ pending_nope, non-active bot seats must react (play_nope or pass_nope) immediately
      const authState = sess.authoritativeState as { phase?: string } | null;
      let targetSideNo: number | null = null;
      let botAction: Record<string, unknown> | null = null;

      if (gameKey === 'exploding-kittens' && authState?.phase === 'pending_nope') {
        for (const side of sess.match.sides) {
          const sidePlayer = side.stageParticipant?.tournamentParticipant.player;
          if (!sidePlayer || !isBotTokenHash(sidePlayer.guestTokenHash)) continue;
          const candidateAction = this.matchEngine.computeBotAction(
            gameKey,
            sess.authoritativeState,
            side.sideNo,
          );
          if (candidateAction) {
            targetSideNo = side.sideNo;
            botAction = candidateAction;
            break;
          }
        }
        if (targetSideNo === null || !botAction) continue;
      } else if (gameKey === 'draw-and-guess' && authState?.phase === 'drawing') {
        const dgState = sess.authoritativeState as unknown as DrawAndGuessAuthoritativeState;
        const totalMs = Math.max(1_000, dgState.drawDurationSeconds * 1000);
        const elapsedRatio = Math.max(0, (nowMs - (dgState.drawStartedAtMs ?? nowMs)) / totalMs);
        const desiredHints = computeTargetHintCount(elapsedRatio, dgState.maxHints);
        if (desiredHints > dgState.revealedIndices.length) {
          const drawerSide = sess.match.sides.find((s) => s.sideNo === dgState.drawerSide);
          const drawerPlayer = drawerSide?.stageParticipant?.tournamentParticipant.player;
          if (drawerPlayer) {
            try {
              await this.submitMatchAction(
                sess.match.id,
                {
                  authUserId: null,
                  platformRoles: [],
                  player: {
                    id: drawerPlayer.id,
                    displayName: drawerPlayer.displayName,
                    avatarUrl: drawerPlayer.avatarUrl,
                    isGuest: false,
                    isBot: isBotTokenHash(drawerPlayer.guestTokenHash),
                    platformRoles: [],
                  },
                },
                {
                  idempotencyKey: randomUUID(),
                  expectedStateVersion: sess.stateVersion,
                  action: { type: 'reveal_hint' },
                },
                { isAutoTimeout: true },
              );
              executed += 1;
              continue;
            } catch {
              // Concurrent advance
            }
          }
        }

        // Replay a matching sketch once per bot turn, using the regular canvas protocol.
        const drawerSide = sess.match.sides.find((s) => s.sideNo === dgState.drawerSide);
        const drawerPlayer = drawerSide?.stageParticipant?.tournamentParticipant.player;
        if (
          drawerPlayer &&
          isBotTokenHash(drawerPlayer.guestTokenHash) &&
          this.realtimeBus.getDrawCanvas(sess.match.id).commands.length === 0
        ) {
          const strokes = getBotDrawing(dgState.secretWord);
          const stageRow = strokes.length
            ? await this.prismaService.db.tournamentStage.findUnique({
                where: { id: sess.match.stageId },
                select: { tournament: { select: { roomId: true } } },
              })
            : null;
          if (stageRow) {
            for (const cmd of strokes) {
              this.realtimeBus.appendDrawCommand(sess.match.id, dgState.turnIndex, cmd);
              this.realtimeBus.emitToRoom(stageRow.tournament.roomId, 'match:draw:command', {
                matchId: sess.match.id,
                turnIndex: dgState.turnIndex,
                command: cmd,
              });
            }
          }
        }

        // Check non-drawer bot guessers
        for (const side of sess.match.sides) {
          const sidePlayer = side.stageParticipant?.tournamentParticipant.player;
          if (!sidePlayer || !isBotTokenHash(sidePlayer.guestTokenHash)) continue;
          const candidateAction = this.matchEngine.computeBotAction(
            gameKey,
            sess.authoritativeState,
            side.sideNo,
          );
          if (candidateAction) {
            targetSideNo = side.sideNo;
            botAction = candidateAction;
            break;
          }
        }
        if (targetSideNo === null || !botAction) continue;
      } else {
        const actingSideNo = this.matchEngine.getActingSideNo(sess.authoritativeState);
        if (actingSideNo === null) continue;
        targetSideNo = actingSideNo;
      }

      const botSide = sess.match.sides.find((s) => s.sideNo === targetSideNo);
      const botPlayer = botSide?.stageParticipant?.tournamentParticipant.player;
      if (!botPlayer || !isBotTokenHash(botPlayer.guestTokenHash)) continue;

      if (!botAction) {
        botAction = this.matchEngine.computeBotAction(
          gameKey,
          sess.authoritativeState,
          targetSideNo,
        );
      }
      if (!botAction) continue;

      const botActor: AuthenticatedActor = {
        authUserId: null,
        platformRoles: [],
        player: {
          id: botPlayer.id,
          displayName: botPlayer.displayName,
          avatarUrl: botPlayer.avatarUrl,
          isGuest: false,
          isBot: true,
          platformRoles: [],
        },
      };

      try {
        await this.submitMatchAction(
          sess.match.id,
          botActor,
          {
            idempotencyKey: randomUUID(),
            expectedStateVersion: sess.stateVersion,
            action: botAction,
          },
          { isBotMove: true },
        );
        executed += 1;
      } catch {
        // Concurrent state version advance; safe to skip
      }
    }
    return executed;
  }

  async processExpiredMatchTurns(): Promise<number> {
    const now = new Date();
    const expiredSessions = await this.prismaService.db.gameSession.findMany({
      where: {
        scope: 'match',
        status: 'started',
        turnDeadlineAt: { lte: now },
      },
      include: {
        match: {
          include: {
            stage: {
              include: {
                tournament: {
                  select: {
                    roomId: true,
                    room: { select: { id: true, name: true, ownerPlayerId: true, settings: true } },
                  },
                },
                gameVersion: { include: { game: { select: { gameKey: true, name: true } } } },
              },
            },
            sides: {
              orderBy: { sideNo: 'asc' },
              include: {
                stageParticipant: {
                  include: {
                    tournamentParticipant: {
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
                    },
                  },
                },
              },
            },
          },
        },
      },
      take: 30,
    });

    let processed = 0;
    for (const sess of expiredSessions) {
      if (!sess.match || sess.match.status !== 'in_progress') continue;
      const gameKey = sess.match.stage.gameVersion.game.gameKey;
      const actingSideNo = this.matchEngine.getActingSideNo(sess.authoritativeState);
      if (actingSideNo === null) continue;

      const side = sess.match.sides.find((s) => s.sideNo === actingSideNo);
      const sidePlayer = side?.stageParticipant?.tournamentParticipant.player;
      if (!sidePlayer) continue;

      const ctxObj = asRecord(sess.privateContext);
      const afkMap = { ...asRecord(ctxObj['afkCounts']) };
      const isPendingNope =
        (sess.authoritativeState as { phase?: string } | null)?.phase === 'pending_nope';
      const skipAfkIncrement = isPendingNope || gameKey === 'draw-and-guess';
      const nextAfkCount = skipAfkIncrement
        ? Number(afkMap[String(actingSideNo)] ?? 0)
        : Number(afkMap[String(actingSideNo)] ?? 0) + 1;
      if (!skipAfkIncrement) {
        afkMap[String(actingSideNo)] = nextAfkCount;
      }

      const resolution = this.matchEngine.computeTimeoutAction(
        gameKey,
        sess.authoritativeState,
        actingSideNo,
        nextAfkCount,
      );
      if (!resolution) continue;

      if (resolution.kind === 'forfeit') {
        try {
          await this.forfeitMatchByTimeout(
            sess.match.id,
            sess.id,
            sess.stateVersion,
            resolution.winnerSideNo,
          );
          processed += 1;
        } catch {
          // Concurrent update
        }
        continue;
      }

      if (!skipAfkIncrement) {
        await this.prismaService.db.gameSession.update({
          where: { id: sess.id },
          data: {
            privateContext: { ...ctxObj, afkCounts: afkMap } as Prisma.InputJsonObject,
          },
        });
      }

      const syntheticActor: AuthenticatedActor = {
        authUserId: sidePlayer.authUserId,
        platformRoles: [],
        player: {
          id: sidePlayer.id,
          displayName: sidePlayer.displayName,
          avatarUrl: sidePlayer.avatarUrl,
          isGuest: sidePlayer.authUserId === null && !isBotTokenHash(sidePlayer.guestTokenHash),
          isBot: isBotTokenHash(sidePlayer.guestTokenHash),
          platformRoles: [],
        },
      };

      try {
        await this.submitMatchAction(
          sess.match.id,
          syntheticActor,
          {
            idempotencyKey: randomUUID(),
            expectedStateVersion: sess.stateVersion,
            action: resolution.action,
          },
          { isAutoTimeout: true },
        );
        processed += 1;
      } catch {
        // Concurrent player move landed just in time
      }
    }
    return processed;
  }

  private async forfeitMatchByTimeout(
    matchId: string,
    sessionId: string,
    expectedStateVersion: number,
    winnerSideNo: number,
  ): Promise<void> {
    const { roomId, stageId, ownerPlayerId, shouldAutoFinalizeStage, publicView } =
      await this.prismaService.db.$transaction(async (tx) => {
        const match = await tx.match.findUnique({
          where: { id: matchId },
          include: {
            stage: {
              include: {
                tournament: {
                  select: {
                    roomId: true,
                    room: { select: { id: true, name: true, ownerPlayerId: true, settings: true } },
                  },
                },
                gameVersion: { include: { game: { select: { gameKey: true, name: true } } } },
              },
            },
            sides: {
              orderBy: { sideNo: 'asc' },
              include: {
                stageParticipant: {
                  include: {
                    tournamentParticipant: {
                      include: {
                        player: {
                          select: {
                            id: true,
                            displayName: true,
                            authUserId: true,
                            guestTokenHash: true,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            sessions: { take: 1 },
          },
        });

        if (!match || match.status !== 'in_progress' || !match.sessions[0]) {
          throw new Error('Match no longer active');
        }
        const sess = match.sessions[0];
        if (sess.stateVersion !== expectedStateVersion) {
          throw new Error('State version changed');
        }

        const now = new Date();
        const sessUpdate = await tx.gameSession.updateMany({
          where: { id: sessionId, stateVersion: expectedStateVersion },
          data: {
            status: 'validated',
            turnStageParticipantId: null,
            turnDeadlineAt: null,
            submittedAt: now,
            stateVersion: sess.stateVersion + 1,
          },
        });
        if (sessUpdate.count === 0) {
          throw new Error('State version changed concurrently');
        }

        await tx.match.update({
          where: { id: match.id },
          data: {
            status: 'completed',
            outcome: 'forfeit',
            winnerSideNo,
            completedAt: now,
          },
        });

        await tx.matchSide.updateMany({
          where: { matchId: match.id, sideNo: winnerSideNo },
          data: { isWinner: true },
        });

        await tx.gameActionEvent.deleteMany({ where: { sessionId } });

        const roomSettings = parseRoomSettings(match.stage.tournament.room.settings);
        const updatedSettings = this.updateSeriesScoresInSettings(
          match.stage.tournament.room.settings,
          match.sides,
          winnerSideNo,
        );
        await tx.room.update({
          where: { id: match.stage.tournament.roomId },
          data: { settings: updatedSettings as Prisma.InputJsonObject },
        });

        for (const side of match.sides) {
          const p = side.stageParticipant?.tournamentParticipant.player;
          if (!p || !p.authUserId) continue;
          const isWinner = side.sideNo === winnerSideNo;
          const others = match.sides
            .filter((o) => o.sideNo !== side.sideNo)
            .map((o) => o.stageParticipant?.tournamentParticipant.player.displayName)
            .filter((n): n is string => Boolean(n));
          await this.recordAccountPlayHistoryInTx(tx, {
            playerId: p.id,
            authUserId: p.authUserId,
            gameKey: match.stage.gameVersion.game.gameKey,
            gameName: match.stage.gameVersion.game.name,
            playMode: 'head_to_head',
            roomName: match.stage.tournament.room.name,
            outcomeLabel: isWinner ? 'Thắng do đối thủ quá giờ 🏆' : 'Xử thua quá giờ (AFK)',
            isWin: isWinner,
            scoreValue: isWinner ? 1 : 0,
            opponentSummary: others.length === 1 ? `Đấu với ${others[0]}` : null,
          });
        }

        await this.advanceBracketIfRoundCompleteInTx(tx, {
          stageId: match.stageId,
          roundNumber: match.roundNumber,
          gameVersionId: match.stage.gameVersionId,
          gameKey: match.stage.gameVersion.game.gameKey,
          gameConfig: match.stage.gameConfig,
          durationSeconds: match.stage.durationSeconds,
          turnDurationSeconds: roomSettings.turnDurationSeconds,
        });

        const inMemory = {
          ...match,
          status: 'completed' as const,
          outcome: 'forfeit' as const,
          winnerSideNo,
          sides: match.sides.map((s) => ({ ...s, isWinner: s.sideNo === winnerSideNo })),
          sessions: [
            {
              ...sess,
              stateVersion: sess.stateVersion + 1,
              turnStageParticipantId: null,
              turnDeadlineAt: null,
            },
          ],
        };

        const remainingInProgress = await tx.match.count({
          where: { stageId: match.stageId, status: 'in_progress' },
        });

        return {
          roomId: match.stage.tournament.roomId,
          stageId: match.stageId,
          ownerPlayerId: match.stage.tournament.room.ownerPlayerId,
          shouldAutoFinalizeStage: remainingInProgress === 0,
          publicView: this.mapMatchToView(
            inMemory,
            now.toISOString(),
            match.stage.gameVersion.game.gameKey,
            null,
          ),
        };
      });

    this.realtimeBus.emitToRoom(roomId, 'match:state', publicView);
    this.realtimeBus.emitToRoom(roomId, 'match:completed', {
      matchId: publicView.matchId,
      stageId: publicView.stageId,
      outcome: 'forfeit',
      winnerSideNo,
    });
    if (shouldAutoFinalizeStage) {
      const systemActor: AuthenticatedActor = {
        authUserId: null,
        platformRoles: ['admin'],
        player: {
          id: ownerPlayerId,
          displayName: 'System',
          avatarUrl: null,
          isGuest: true,
          isBot: false,
          platformRoles: ['admin'],
        },
      };
      try {
        await this.finalizeStage(stageId, systemActor, randomUUID());
      } catch {
        // Concurrent finalize
      }
    } else {
      this.realtimeBus.emitToRoom(roomId, 'tournament:updated', { roomId });
    }
  }

  async resetRoomForRematch(
    roomId: string,
    actor: AuthenticatedActor,
  ): Promise<{ readonly reset: true }> {
    assertUuid(roomId);
    await this.assertRoomHostOrAdmin(roomId, actor);

    const roomRow = await this.prismaService.db.room.findUnique({
      where: { id: roomId },
      select: { status: true, ownerPlayerId: true },
    });
    if (!roomRow || roomRow.status === 'cancelled' || roomRow.status === 'expired') {
      throw new DomainException(
        'ROOM_CLOSED',
        'Phòng này đã đóng hoặc hết hạn, không thể mở ván mới.',
        HttpStatus.CONFLICT,
      );
    }

    const tournament = await this.prismaService.db.tournament.findUnique({
      where: { roomId },
      include: { stages: { orderBy: { stageNumber: 'asc' } } },
    });

    if (!tournament) {
      throw new DomainException('NOT_FOUND', 'Không tìm thấy bàn đấu.', HttpStatus.NOT_FOUND);
    }

    for (const st of tournament.stages) {
      const pending = this.leaderboardTimers.get(st.id);
      if (pending) {
        clearTimeout(pending);
        this.leaderboardTimers.delete(st.id);
      }
    }

    const nextExpires = new Date(Date.now() + 3 * 60 * 60 * 1000);

    await this.prismaService.db.$transaction(async (tx) => {
      const stageIds = tournament.stages.map((s) => s.id);
      if (stageIds.length > 0) {
        await tx.match.deleteMany({ where: { stageId: { in: stageIds } } });
        await tx.gameSession.deleteMany({ where: { stageId: { in: stageIds } } });
        await tx.stageResult.deleteMany({ where: { stageId: { in: stageIds } } });
        await tx.stageParticipant.deleteMany({ where: { stageId: { in: stageIds } } });
      }
      await tx.tournamentParticipant.deleteMany({ where: { tournamentId: tournament.id } });

      const firstStageId = tournament.stages[0]?.id ?? null;
      for (const st of tournament.stages) {
        await tx.tournamentStage.update({
          where: { id: st.id },
          data: {
            status: st.id === firstStageId ? 'ready' : 'draft',
            scheduledStartAt: null,
            configLockedAt: null,
            pausedAt: null,
            startedAt: null,
            deadlineAt: null,
            completedAt: null,
          },
        });
      }

      await tx.tournament.update({
        where: { id: tournament.id },
        data: {
          status: 'draft',
          startedAt: null,
          completedAt: null,
        },
      });

      await tx.room.update({
        where: { id: roomId },
        data: {
          status: 'waiting',
          expiresAt: nextExpires,
        },
      });

      const seatedMembers = await tx.roomMember.findMany({
        where: { roomId, status: 'active', role: { notIn: ['spectator', 'referee'] } },
        include: { player: { select: { guestTokenHash: true } } },
      });
      for (const m of seatedMembers) {
        if (m.playerId !== roomRow.ownerPlayerId && !isBotTokenHash(m.player.guestTokenHash)) {
          await tx.roomMember.update({
            where: { id: m.id },
            data: { isReady: false },
          });
        }
      }
    });

    this.realtimeBus.emitToRoom(roomId, 'tournament:updated', { roomId });
    return { reset: true };
  }

  private toStageBrief(stage: {
    readonly id: string;
    readonly stageNumber: number;
    readonly name: string;
    readonly stageType: StageBrief['stageType'];
    readonly participantFormat: StageBrief['participantFormat'];
    readonly status: StageBrief['status'];
    readonly gameVersionId: string;
    readonly durationSeconds: number;
    readonly maxAttempts: number;
    readonly scheduledStartAt: Date | null;
    readonly startedAt: Date | null;
    readonly deadlineAt: Date | null;
    readonly completedAt: Date | null;
    readonly gameVersion: {
      readonly version: string;
      readonly game: { readonly gameKey: string; readonly name: string };
    };
  }): StageBrief {
    return {
      id: stage.id,
      stageNumber: stage.stageNumber,
      name: stage.name,
      stageType: stage.stageType,
      participantFormat: stage.participantFormat,
      status: stage.status,
      gameVersionId: stage.gameVersionId,
      gameKey: stage.gameVersion.game.gameKey,
      gameName: stage.gameVersion.game.name,
      gameVersion: stage.gameVersion.version,
      durationSeconds: stage.durationSeconds,
      maxAttempts: stage.maxAttempts,
      scheduledStartAt: stage.scheduledStartAt ? stage.scheduledStartAt.toISOString() : null,
      startedAt: stage.startedAt ? stage.startedAt.toISOString() : null,
      deadlineAt: stage.deadlineAt ? stage.deadlineAt.toISOString() : null,
      completedAt: stage.completedAt ? stage.completedAt.toISOString() : null,
    };
  }
}
