import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  BUILTIN_GAME_MANIFESTS,
  type MatchView,
  type ParticipantFormat,
  type PlayMode,
  type PlatformRole,
  type RoomMemberRole,
  type RoomMemberStatus,
  type RoomStatus,
  type RoomVisibility,
  type StageStatus,
  type StageType,
  type TournamentStatus,
} from '@thanhgaming/contracts';
import type { VerifiedSupabaseClaims } from '../../modules/auth/token.service.js';

export const MOCK_ACCOUNTS: Readonly<Record<string, VerifiedSupabaseClaims>> = {
  'host-token': {
    authUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    suggestedDisplayName: 'Host Minh',
    avatarUrl: null,
  },
  'cohost-token': {
    authUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    suggestedDisplayName: 'CoHost Lan',
    avatarUrl: null,
  },
  'player3-token': {
    authUserId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    suggestedDisplayName: 'Player Tuấn',
    avatarUrl: null,
  },
};

export function extractSetCookieValue(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie'];
  const first = Array.isArray(raw) ? String(raw[0] ?? '') : String(raw ?? '');
  return first.split(';')[0] ?? '';
}

interface MemoryPlayer {
  id: string;
  authUserId: string | null;
  guestTokenHash: string | null;
  displayName: string;
  avatarUrl: string | null;
}

interface MemoryRoom {
  id: string;
  roomCode: string;
  name: string;
  description: string | null;
  visibility: RoomVisibility;
  passwordHash: string | null;
  ownerPlayerId: string;
  playMode: PlayMode;
  status: RoomStatus;
  maxPlayers: number;
  allowGuests: boolean;
  allowSpectators: boolean;
  settings?: unknown;
  expiresAt?: Date | null;
  createdAt: Date;
  closedAt: Date | null;
}

interface MemoryPlayHistory {
  id: string;
  playerId: string;
  gameKey: string;
  gameName: string;
  playMode: PlayMode;
  roomName: string;
  outcomeLabel: string;
  isWin: boolean;
  scoreValue: Prisma.Decimal | null;
  opponentSummary: string | null;
  playedAt: Date;
}

interface MemoryRoomMember {
  id: string;
  roomId: string;
  playerId: string;
  role: RoomMemberRole;
  status: RoomMemberStatus;
  isReady: boolean;
  joinedAt: Date;
  leftAt: Date | null;
}

interface MemoryTournament {
  id: string;
  roomId: string;
  title: string;
  description: string | null;
  playMode: PlayMode;
  status: TournamentStatus;
  startedAt: Date | null;
  completedAt: Date | null;
  createdByPlayerId: string;
}

interface MemoryStage {
  id: string;
  tournamentId: string;
  stageNumber: number;
  name: string;
  gameVersionId: string;
  stageType: StageType;
  playMode: PlayMode;
  participantFormat: ParticipantFormat;
  durationSeconds: number;
  maxAttempts: number;
  gameConfig: Record<string, unknown>;
  scoringRule: Record<string, unknown>;
  advancementRule: Record<string, unknown>;
  status: StageStatus;
  configLockedAt: Date | null;
  scheduledStartAt: Date | null;
  startedAt: Date | null;
  deadlineAt: Date | null;
  completedAt: Date | null;
}

interface MemoryTournamentParticipant {
  id: string;
  tournamentId: string;
  playerId: string;
  status: 'registered' | 'active' | 'qualified' | 'eliminated';
  seed: number | null;
  finalRank: number | null;
}

interface MemoryStageParticipant {
  id: string;
  stageId: string;
  tournamentParticipantId: string;
  status: 'registered' | 'active' | 'qualified' | 'eliminated';
  seed: number | null;
  qualifiedAt: Date | null;
  eliminatedAt: Date | null;
  createdAt: Date;
}

interface MemoryMatch {
  id: string;
  stageId: string;
  roundNumber: number;
  matchNumber: number;
  status: MatchView['status'];
  outcome: MatchView['outcome'];
  winnerSideNo: number | null;
  startedAt: Date | null;
  completedAt: Date | null;
}

interface MemoryMatchSide {
  id: string;
  matchId: string;
  sideNo: number;
  stageParticipantId: string | null;
  isWinner: boolean;
}

interface MemoryGameSession {
  id: string;
  stageId: string;
  scope: 'participant' | 'team' | 'match';
  stageParticipantId: string | null;
  matchId: string | null;
  gameVersionId: string;
  publicSeed: unknown;
  privateContext: Record<string, unknown>;
  publicConfig: Record<string, unknown>;
  status: string;
  authoritativeState: unknown;
  stateVersion: number;
  turnStageParticipantId: string | null;
  turnDeadlineAt: Date | null;
  startedAt: Date | null;
  deadlineAt: Date | null;
  submittedAt: Date | null;
}

interface MemoryActionEvent {
  id: string;
  sessionId: string;
  sequenceNumber: number;
  actorStageParticipantId: string;
  idempotencyKey: string;
  expectedStateVersion: number;
  resultingStateVersion: number;
  actionType: string;
  actionPayload: Record<string, unknown>;
}

interface MemoryGameAttempt {
  id: string;
  sessionId: string;
  attemptNumber: number;
  idempotencyKey: string;
  status: 'created' | 'started' | 'submitted' | 'validated' | 'rejected';
  rawSubmission: unknown;
  validatedResult: unknown;
  normalizedMetrics: unknown;
  score: Prisma.Decimal | null;
  elapsedMs: number | null;
  validationMessage: string | null;
  startedAt: Date | null;
  submittedAt: Date | null;
  serverReceivedAt: Date | null;
  validatedAt: Date | null;
  createdAt: Date;
}

interface MemoryStageResult {
  id: string;
  stageId: string;
  stageParticipantId: string;
  rank: number;
  score: Prisma.Decimal | null;
  metrics: Record<string, unknown>;
  qualified: boolean;
  resultStatus: string;
}

interface MemoryAuditLog {
  id: string;
  action: string;
  roomId: string | null;
  actorPlayerId: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
}

export class InMemoryPrismaStore {
  readonly players = new Map<string, MemoryPlayer>();
  readonly rooms = new Map<string, MemoryRoom>();
  readonly roomMembers = new Map<string, MemoryRoomMember>();
  readonly tournaments = new Map<string, MemoryTournament>();
  readonly stages = new Map<string, MemoryStage>();
  readonly tournamentParticipants = new Map<string, MemoryTournamentParticipant>();
  readonly stageParticipants = new Map<string, MemoryStageParticipant>();
  readonly matches = new Map<string, MemoryMatch>();
  readonly matchSides = new Map<string, MemoryMatchSide>();
  readonly sessions = new Map<string, MemoryGameSession>();
  readonly actionEvents = new Map<string, MemoryActionEvent>();
  readonly attempts = new Map<string, MemoryGameAttempt>();
  readonly stageResults = new Map<string, MemoryStageResult>();
  readonly playHistories = new Map<string, MemoryPlayHistory>();
  readonly auditLogs: MemoryAuditLog[] = [];
  readonly adminRoles = new Map<string, PlatformRole[]>();

  readonly gameVersions = BUILTIN_GAME_MANIFESTS.map((m, idx) => ({
    id: `${idx + 1}1111111-1111-4111-8111-111111111111`,
    version: m.version,
    isPublished: true,
    publishedAt: new Date('2026-12-06T00:00:00.000Z'),
    supportedPlayModes: [...m.supportedPlayModes],
    supportedFormats: [...m.supportedFormats],
    minPlayers: m.minPlayers,
    maxPlayers: m.maxPlayers,
    executionModel: m.executionModel,
    validationStrategy: m.validationStrategy,
    configSchema: m.configSchema,
    defaultConfig: m.defaultConfig,
    game: {
      isActive: true,
      gameKey: m.gameKey,
      name: m.name,
      description: m.description,
      category: m.category,
      thumbnailUrl: null,
    },
  }));

  private hydrateMatch(m: MemoryMatch) {
    const sides = Array.from(this.matchSides.values())
      .filter((s) => s.matchId === m.id)
      .sort((a, b) => a.sideNo - b.sideNo)
      .map((s) => {
        const sp = s.stageParticipantId
          ? (this.stageParticipants.get(s.stageParticipantId) ?? null)
          : null;
        const tp = sp
          ? (this.tournamentParticipants.get(sp.tournamentParticipantId) ?? null)
          : null;
        const player = tp ? (this.players.get(tp.playerId) ?? null) : null;
        return {
          ...s,
          stageParticipant:
            sp && tp && player ? { ...sp, tournamentParticipant: { ...tp, player } } : null,
        };
      });

    const sessions = Array.from(this.sessions.values()).filter((sess) => sess.matchId === m.id);
    const stage = this.stages.get(m.stageId)!;
    const tournament = this.tournaments.get(stage.tournamentId)!;
    const room = this.rooms.get(tournament.roomId)!;
    const gameVersion = this.gameVersions.find((gv) => gv.id === stage.gameVersionId)!;

    return {
      ...m,
      sides,
      sessions,
      stage: {
        ...stage,
        tournament: {
          ...tournament,
          room,
        },
        gameVersion,
      },
    };
  }

  createDbClient() {
    const baseDb = {
      adminRole: {
        findMany: async ({ where }: { where: { authUserId: string } }) => {
          const roles = this.adminRoles.get(where.authUserId) ?? [];
          return roles.map((role) => ({ role }));
        },
      },
      player: {
        findUnique: async ({ where }: { where: { authUserId?: string; id?: string } }) => {
          for (const p of this.players.values()) {
            if (where.id && p.id === where.id) return p;
            if (where.authUserId && p.authUserId === where.authUserId) return p;
          }
          return null;
        },
        findFirst: async ({
          where,
        }: {
          where: { id: string; authUserId: null; guestTokenHash: string };
        }) => {
          const p = this.players.get(where.id);
          if (p && p.authUserId === null && p.guestTokenHash === where.guestTokenHash) {
            return p;
          }
          return null;
        },
        create: async ({
          data,
        }: {
          data: {
            id?: string;
            authUserId?: string | null;
            guestTokenHash?: string | null;
            displayName: string;
            avatarUrl?: string | null;
          };
        }) => {
          const record: MemoryPlayer = {
            id: data.id ?? randomUUID(),
            authUserId: data.authUserId ?? null,
            guestTokenHash: data.guestTokenHash ?? null,
            displayName: data.displayName,
            avatarUrl: data.avatarUrl ?? null,
          };
          this.players.set(record.id, record);
          return record;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { displayName?: string; avatarUrl?: string | null };
        }) => {
          const existing = this.players.get(where.id);
          if (!existing) throw new Error('Player not found');
          if (data.displayName !== undefined) existing.displayName = data.displayName;
          if (data.avatarUrl !== undefined) existing.avatarUrl = data.avatarUrl;
          return existing;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { id: string; authUserId: null; guestTokenHash: string };
          data: { guestTokenHash: string };
        }) => {
          const p = this.players.get(where.id);
          if (p && p.authUserId === null && p.guestTokenHash === where.guestTokenHash) {
            p.guestTokenHash = data.guestTokenHash;
            return { count: 1 };
          }
          return { count: 0 };
        },
        findMany: async ({
          where,
        }: {
          where?: { id?: { in: string[] }; authUserId?: { not: null } };
        }) => {
          return Array.from(this.players.values()).filter((p) => {
            if (where?.id?.in && !where.id.in.includes(p.id)) return false;
            if (where?.authUserId && p.authUserId === null) return false;
            return true;
          });
        },
        delete: async ({ where }: { where: { id: string } }) => {
          this.players.delete(where.id);
        },
        deleteMany: async () => ({ count: 0 }),
      },
      gameVersion: {
        findMany: async ({
          where,
          take,
        }: {
          where: { isPublished: boolean; supportedPlayModes: { has: PlayMode } };
          take: number;
        }) => {
          return this.gameVersions
            .filter(
              (gv) =>
                gv.isPublished === where.isPublished &&
                gv.supportedPlayModes.includes(where.supportedPlayModes.has),
            )
            .slice(0, take);
        },
        findFirst: async ({
          where,
        }: {
          where: { version: string; isPublished: boolean; game: { gameKey: string } };
        }) => {
          return (
            this.gameVersions.find(
              (gv) =>
                gv.version === where.version &&
                gv.isPublished === where.isPublished &&
                gv.game.gameKey === where.game.gameKey,
            ) ?? null
          );
        },
        findUnique: async ({ where }: { where: { id: string } }) => {
          return this.gameVersions.find((gv) => gv.id === where.id) ?? null;
        },
      },
      room: {
        create: async ({ data }: { data: Omit<MemoryRoom, 'id' | 'createdAt' | 'closedAt'> }) => {
          const room: MemoryRoom = {
            ...data,
            id: randomUUID(),
            createdAt: new Date(),
            closedAt: null,
          };
          this.rooms.set(room.id, room);
          return room;
        },
        findUnique: async ({
          where,
          include,
        }: {
          where: { id?: string; roomCode?: string };
          include?: { tournament?: boolean | object };
        }) => {
          let found: MemoryRoom | null = null;
          for (const r of this.rooms.values()) {
            if (where.id && r.id === where.id) found = r;
            if (where.roomCode && r.roomCode === where.roomCode) found = r;
          }
          if (!found) return null;
          if (include?.tournament) {
            const tournament =
              Array.from(this.tournaments.values()).find((t) => t.roomId === found.id) ?? null;
            return { ...found, tournament };
          }
          return found;
        },
        findMany: async ({
          where,
          take,
        }: {
          where: {
            visibility?: RoomVisibility;
            ownerPlayerId?: string;
            createdAt?: { lt: Date };
            status?: { in: RoomStatus[] };
            playMode?: PlayMode;
            OR?: { expiresAt?: null | { gt: Date } }[];
          };
          take?: number;
        }) => {
          const filtered = Array.from(this.rooms.values())
            .filter((r) => {
              if (where.visibility && r.visibility !== where.visibility) return false;
              if (where.ownerPlayerId && r.ownerPlayerId !== where.ownerPlayerId) return false;
              if (where.createdAt?.lt && r.createdAt.getTime() >= where.createdAt.lt.getTime()) {
                return false;
              }
              if (where.status?.in && !where.status.in.includes(r.status)) return false;
              if (where.playMode && r.playMode !== where.playMode) return false;
              if (where.OR) {
                const ok = where.OR.some((clause) => {
                  if (clause.expiresAt === null) return !r.expiresAt;
                  if (clause.expiresAt && 'gt' in clause.expiresAt) {
                    return Boolean(
                      r.expiresAt && r.expiresAt.getTime() > clause.expiresAt.gt.getTime(),
                    );
                  }
                  return false;
                });
                if (!ok) return false;
              }
              return true;
            })
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
          const sliced = take !== undefined ? filtered.slice(0, take) : filtered;
          return sliced.map((r) => {
            const owner = this.players.get(r.ownerPlayerId) ?? { displayName: 'Chủ phòng' };
            const activeMembers = Array.from(this.roomMembers.values())
              .filter((m) => m.roomId === r.id && m.status === 'active')
              .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime())
              .map((m) => ({
                ...m,
                player: {
                  displayName: this.players.get(m.playerId)?.displayName ?? 'Người chơi',
                },
              }));
            const seatedMembers = activeMembers.filter(
              (m) => m.role !== 'spectator' && m.role !== 'referee',
            );
            const tRow = Array.from(this.tournaments.values()).find((t) => t.roomId === r.id);
            const stages = tRow
              ? Array.from(this.stages.values())
                  .filter((s) => s.tournamentId === tRow.id)
                  .sort((a, b) => a.stageNumber - b.stageNumber)
                  .slice(0, 1)
                  .map((s) => ({
                    ...s,
                    gameVersion: this.gameVersions.find((gv) => gv.id === s.gameVersionId)!,
                  }))
              : [];
            return {
              ...r,
              owner,
              members: activeMembers,
              tournament: tRow ? { ...tRow, stages } : null,
              _count: { members: seatedMembers.length },
            };
          });
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { status?: RoomStatus; closedAt?: Date; expiresAt?: Date; settings?: unknown };
        }) => {
          const r = this.rooms.get(where.id);
          if (!r) throw new Error('Room not found');
          if (data.status !== undefined) r.status = data.status;
          if (data.closedAt !== undefined) r.closedAt = data.closedAt;
          if (data.expiresAt !== undefined) r.expiresAt = data.expiresAt;
          if (data.settings !== undefined) r.settings = data.settings;
          return r;
        },
        delete: async ({ where }: { where: { id: string } }) => {
          this.rooms.delete(where.id);
        },
        deleteMany: async () => ({ count: 0 }),
      },
      roomMember: {
        create: async ({
          data,
        }: {
          data: {
            roomId: string;
            playerId: string;
            role: RoomMemberRole;
            status: RoomMemberStatus;
            isReady: boolean;
          };
        }) => {
          const m: MemoryRoomMember = {
            id: randomUUID(),
            roomId: data.roomId,
            playerId: data.playerId,
            role: data.role,
            status: data.status,
            isReady: data.isReady,
            joinedAt: new Date(),
            leftAt: null,
          };
          this.roomMembers.set(m.id, m);
          return m;
        },
        findUnique: async ({
          where,
          include,
        }: {
          where: { id?: string; roomId_playerId?: { roomId: string; playerId: string } };
          include?: { player?: object };
        }) => {
          let found: MemoryRoomMember | null = null;
          for (const m of this.roomMembers.values()) {
            if (where.id && m.id === where.id) found = m;
            if (
              where.roomId_playerId &&
              m.roomId === where.roomId_playerId.roomId &&
              m.playerId === where.roomId_playerId.playerId
            ) {
              found = m;
            }
          }
          if (!found) return null;
          if (include?.player) {
            const player = this.players.get(found.playerId)!;
            return { ...found, player };
          }
          return found;
        },
        count: async ({
          where,
        }: {
          where: {
            roomId: string;
            status: RoomMemberStatus;
            role: { not?: RoomMemberRole; notIn?: RoomMemberRole[] };
          };
        }) => {
          let total = 0;
          for (const m of this.roomMembers.values()) {
            const roleOk = where.role.notIn
              ? !where.role.notIn.includes(m.role)
              : where.role.not
                ? m.role !== where.role.not
                : true;
            if (m.roomId === where.roomId && m.status === where.status && roleOk) {
              total += 1;
            }
          }
          return total;
        },
        findMany: async ({
          where,
          take,
        }: {
          where: {
            roomId: string;
            status: RoomMemberStatus;
            role?: { not?: RoomMemberRole; notIn?: RoomMemberRole[] };
          };
          take?: number;
        }) => {
          const filtered = Array.from(this.roomMembers.values()).filter((m) => {
            if (m.roomId !== where.roomId || m.status !== where.status) return false;
            if (where.role?.notIn) return !where.role.notIn.includes(m.role);
            if (where.role?.not) return m.role !== where.role.not;
            return true;
          });
          const sliced = take !== undefined ? filtered.slice(0, take) : filtered;
          return sliced.map((m) => ({
            ...m,
            player: this.players.get(m.playerId)!,
          }));
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: {
            status?: RoomMemberStatus;
            role?: RoomMemberRole;
            isReady?: boolean;
            leftAt?: Date | null;
          };
        }) => {
          const m = this.roomMembers.get(where.id);
          if (!m) throw new Error('RoomMember not found');
          if (data.status !== undefined) m.status = data.status;
          if (data.role !== undefined) m.role = data.role;
          if (data.isReady !== undefined) m.isReady = data.isReady;
          if (data.leftAt !== undefined) m.leftAt = data.leftAt;
          return m;
        },
        delete: async ({ where }: { where: { id: string } }) => {
          this.roomMembers.delete(where.id);
        },
      },
      tournament: {
        create: async ({
          data,
        }: {
          data: {
            roomId: string;
            title: string;
            description: string | null;
            playMode: PlayMode;
            status: TournamentStatus;
            createdByPlayerId: string;
          };
        }) => {
          const t: MemoryTournament = {
            ...data,
            id: randomUUID(),
            startedAt: null,
            completedAt: null,
          };
          this.tournaments.set(t.id, t);
          return t;
        },
        findUnique: async ({
          where,
          include,
        }: {
          where: { id?: string; roomId?: string };
          include?: { room?: object; stages?: object; participants?: object };
        }) => {
          const found =
            Array.from(this.tournaments.values()).find(
              (t) => (where.id && t.id === where.id) || (where.roomId && t.roomId === where.roomId),
            ) ?? null;
          if (!found) return null;
          if (!include) return found;

          const room = this.rooms.get(found.roomId)!;
          const stages = Array.from(this.stages.values())
            .filter((s) => s.tournamentId === found.id)
            .sort((a, b) => a.stageNumber - b.stageNumber)
            .map((s) => ({
              ...s,
              gameVersion: this.gameVersions.find((gv) => gv.id === s.gameVersionId)!,
            }));
          const participants = Array.from(this.tournamentParticipants.values())
            .filter((tp) => tp.tournamentId === found.id && tp.finalRank === 1)
            .map((tp) => ({
              ...tp,
              player: this.players.get(tp.playerId)!,
            }));
          return { ...found, room, stages, participants };
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { status?: TournamentStatus; startedAt?: Date; completedAt?: Date };
        }) => {
          const t = this.tournaments.get(where.id);
          if (!t) throw new Error('Tournament not found');
          if (data.status !== undefined) t.status = data.status;
          if (data.startedAt !== undefined) t.startedAt = data.startedAt;
          if (data.completedAt !== undefined) t.completedAt = data.completedAt;
          return t;
        },
      },
      tournamentStage: {
        create: async ({
          data,
        }: {
          data: Omit<
            MemoryStage,
            | 'id'
            | 'configLockedAt'
            | 'scheduledStartAt'
            | 'startedAt'
            | 'deadlineAt'
            | 'completedAt'
          >;
        }) => {
          const s: MemoryStage = {
            ...data,
            id: randomUUID(),
            configLockedAt: null,
            scheduledStartAt: null,
            startedAt: null,
            deadlineAt: null,
            completedAt: null,
          };
          this.stages.set(s.id, s);
          return s;
        },
        findUnique: async ({ where }: { where: { id: string } }) => {
          const s = this.stages.get(where.id);
          if (!s) return null;
          const tournament = this.tournaments.get(s.tournamentId)!;
          const room = this.rooms.get(tournament.roomId)!;
          const siblingStages = Array.from(this.stages.values())
            .filter((st) => st.tournamentId === tournament.id)
            .sort((a, b) => a.stageNumber - b.stageNumber);
          const gameVersion = this.gameVersions.find((gv) => gv.id === s.gameVersionId)!;
          const results = Array.from(this.stageResults.values())
            .filter((r) => r.stageId === s.id)
            .sort((a, b) => a.rank - b.rank)
            .map((r) => {
              const sp = this.stageParticipants.get(r.stageParticipantId)!;
              const tp = this.tournamentParticipants.get(sp.tournamentParticipantId)!;
              const player = this.players.get(tp.playerId)!;
              return {
                ...r,
                stageParticipant: {
                  ...sp,
                  tournamentParticipant: { ...tp, player },
                },
              };
            });

          return {
            ...s,
            gameVersion,
            results,
            tournament: {
              ...tournament,
              room,
              stages: siblingStages,
            },
          };
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<MemoryStage> }) => {
          const s = this.stages.get(where.id)!;
          Object.assign(s, data);
          const gameVersion = this.gameVersions.find((gv) => gv.id === s.gameVersionId)!;
          return { ...s, gameVersion };
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { tournamentId: string; stageNumber: { gt: number } };
          data: { status: StageStatus };
        }) => {
          let count = 0;
          for (const s of this.stages.values()) {
            if (s.tournamentId === where.tournamentId && s.stageNumber > where.stageNumber.gt) {
              s.status = data.status;
              count += 1;
            }
          }
          return { count };
        },
        delete: async ({ where }: { where: { id: string } }) => {
          this.stages.delete(where.id);
        },
        deleteMany: async ({ where }: { where: { tournamentId: string } }) => {
          const deletedStageIds = new Set<string>();
          for (const [id, st] of this.stages.entries()) {
            if (st.tournamentId === where.tournamentId) {
              deletedStageIds.add(id);
              this.stages.delete(id);
            }
          }
          if (deletedStageIds.size > 0) {
            for (const [id, m] of this.matches.entries()) {
              if (deletedStageIds.has(m.stageId)) {
                this.matches.delete(id);
                for (const [msId, ms] of this.matchSides.entries()) {
                  if (ms.matchId === id) this.matchSides.delete(msId);
                }
              }
            }
            for (const [id, sess] of this.sessions.entries()) {
              if (deletedStageIds.has(sess.stageId)) {
                this.sessions.delete(id);
                for (const [aId, a] of this.attempts.entries()) {
                  if (a.sessionId === id) this.attempts.delete(aId);
                }
                for (const [eId, ev] of this.actionEvents.entries()) {
                  if (ev.sessionId === id) this.actionEvents.delete(eId);
                }
              }
            }
            for (const [id, r] of this.stageResults.entries()) {
              if (deletedStageIds.has(r.stageId)) this.stageResults.delete(id);
            }
            for (const [id, sp] of this.stageParticipants.entries()) {
              if (deletedStageIds.has(sp.stageId)) this.stageParticipants.delete(id);
            }
          }
          return { count: deletedStageIds.size };
        },
        findMany: async ({
          where,
          take,
        }: {
          where: {
            status?: StageStatus;
            playMode?: { not: PlayMode };
            deadlineAt?: { lte: Date };
          };
          take?: number;
        }) => {
          const filtered = Array.from(this.stages.values()).filter((s) => {
            if (where.status && s.status !== where.status) return false;
            if (where.playMode?.not && s.playMode === where.playMode.not) return false;
            if (
              where.deadlineAt?.lte &&
              (!s.deadlineAt || s.deadlineAt.getTime() > where.deadlineAt.lte.getTime())
            ) {
              return false;
            }
            return true;
          });
          const sliced = take !== undefined ? filtered.slice(0, take) : filtered;
          return sliced.map((s) => {
            const tournament = this.tournaments.get(s.tournamentId)!;
            const room = this.rooms.get(tournament.roomId)!;
            return {
              ...s,
              tournament: {
                ...tournament,
                room,
              },
            };
          });
        },
      },
      tournamentParticipant: {
        upsert: async ({
          where,
          create,
          update,
        }: {
          where: { tournamentId_playerId: { tournamentId: string; playerId: string } };
          create: Omit<MemoryTournamentParticipant, 'id' | 'finalRank'>;
          update: Partial<MemoryTournamentParticipant>;
        }) => {
          const existing = Array.from(this.tournamentParticipants.values()).find(
            (tp) =>
              tp.tournamentId === where.tournamentId_playerId.tournamentId &&
              tp.playerId === where.tournamentId_playerId.playerId,
          );
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const created: MemoryTournamentParticipant = {
            ...create,
            id: randomUUID(),
            finalRank: null,
          };
          this.tournamentParticipants.set(created.id, created);
          return created;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<MemoryTournamentParticipant>;
        }) => {
          const tp = this.tournamentParticipants.get(where.id)!;
          Object.assign(tp, data);
          return tp;
        },
        deleteMany: async ({ where }: { where: { tournamentId: string } }) => {
          for (const [id, tp] of this.tournamentParticipants.entries()) {
            if (tp.tournamentId === where.tournamentId) {
              this.tournamentParticipants.delete(id);
            }
          }
          return { count: 1 };
        },
      },
      stageParticipant: {
        findMany: async ({ where }: { where: { stageId: string; status?: string } }) => {
          return Array.from(this.stageParticipants.values())
            .filter(
              (sp) => sp.stageId === where.stageId && (!where.status || sp.status === where.status),
            )
            .sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999))
            .map((sp) => {
              const tp = this.tournamentParticipants.get(sp.tournamentParticipantId)!;
              const player = this.players.get(tp.playerId)!;
              const ownedSessions = Array.from(this.sessions.values())
                .filter((sess) => sess.stageParticipantId === sp.id)
                .map((sess) => ({
                  ...sess,
                  attempts: Array.from(this.attempts.values())
                    .filter((a) => a.sessionId === sess.id && a.status === 'validated')
                    .sort((a, b) => a.attemptNumber - b.attemptNumber),
                }));
              const matchSides = Array.from(this.matchSides.values())
                .filter((ms) => ms.stageParticipantId === sp.id)
                .map((ms) => ({
                  ...ms,
                  match: {
                    ...this.matches.get(ms.matchId)!,
                    sessions: Array.from(this.sessions.values()).filter(
                      (sess) => sess.matchId === ms.matchId,
                    ),
                  },
                }));

              return {
                ...sp,
                tournamentParticipant: { ...tp, player },
                ownedSessions,
                matchSides,
              };
            });
        },
        findFirst: async ({
          where,
        }: {
          where: { stageId: string; tournamentParticipant: { playerId: string } };
        }) => {
          for (const sp of this.stageParticipants.values()) {
            if (sp.stageId !== where.stageId) continue;
            const tp = this.tournamentParticipants.get(sp.tournamentParticipantId);
            if (tp?.playerId === where.tournamentParticipant.playerId) {
              return sp;
            }
          }
          return null;
        },
        create: async ({
          data,
        }: {
          data: {
            stageId: string;
            tournamentParticipantId: string;
            status: MemoryStageParticipant['status'];
            seed?: number | null;
          };
        }) => {
          const sp: MemoryStageParticipant = {
            id: randomUUID(),
            stageId: data.stageId,
            tournamentParticipantId: data.tournamentParticipantId,
            status: data.status,
            seed: data.seed ?? null,
            qualifiedAt: null,
            eliminatedAt: null,
            createdAt: new Date(),
          };
          this.stageParticipants.set(sp.id, sp);
          return sp;
        },
        upsert: async ({
          where,
          create,
          update,
        }: {
          where: {
            stageId_tournamentParticipantId: { stageId: string; tournamentParticipantId: string };
          };
          create: {
            stageId: string;
            tournamentParticipantId: string;
            status: MemoryStageParticipant['status'];
            seed: number;
          };
          update: Partial<MemoryStageParticipant>;
        }) => {
          const existing = Array.from(this.stageParticipants.values()).find(
            (sp) =>
              sp.stageId === where.stageId_tournamentParticipantId.stageId &&
              sp.tournamentParticipantId ===
                where.stageId_tournamentParticipantId.tournamentParticipantId,
          );
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const created: MemoryStageParticipant = {
            id: randomUUID(),
            ...create,
            qualifiedAt: null,
            eliminatedAt: null,
            createdAt: new Date(),
          };
          this.stageParticipants.set(created.id, created);
          return created;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<MemoryStageParticipant>;
        }) => {
          const sp = this.stageParticipants.get(where.id)!;
          Object.assign(sp, data);
          return sp;
        },
        deleteMany: async ({ where }: { where: { stageId: { in: string[] } } }) => {
          for (const [id, sp] of this.stageParticipants.entries()) {
            if (where.stageId.in.includes(sp.stageId)) {
              this.stageParticipants.delete(id);
            }
          }
          return { count: 1 };
        },
      },
      match: {
        create: async ({
          data,
        }: {
          data: {
            stageId: string;
            roundNumber: number;
            matchNumber: number;
            status: MatchView['status'];
            outcome?: MatchView['outcome'];
            winnerSideNo?: number | null;
            startedAt?: Date | null;
            completedAt?: Date | null;
          };
        }) => {
          const m: MemoryMatch = {
            id: randomUUID(),
            stageId: data.stageId,
            roundNumber: data.roundNumber,
            matchNumber: data.matchNumber,
            status: data.status,
            outcome: data.outcome ?? null,
            winnerSideNo: data.winnerSideNo ?? null,
            startedAt: data.startedAt ?? null,
            completedAt: data.completedAt ?? null,
          };
          this.matches.set(m.id, m);
          return m;
        },
        findMany: async ({ where }: { where: { stageId: string; roundNumber?: number } }) => {
          return Array.from(this.matches.values())
            .filter(
              (m) =>
                m.stageId === where.stageId &&
                (where.roundNumber === undefined || m.roundNumber === where.roundNumber),
            )
            .sort((a, b) => a.roundNumber - b.roundNumber || a.matchNumber - b.matchNumber)
            .map((m) => this.hydrateMatch(m));
        },
        findUnique: async ({ where }: { where: { id: string } }) => {
          const m = this.matches.get(where.id);
          return m ? this.hydrateMatch(m) : null;
        },
        findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
          const m = this.matches.get(where.id);
          if (!m) throw new Error('Match not found');
          return this.hydrateMatch(m);
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<MemoryMatch> }) => {
          const m = this.matches.get(where.id)!;
          Object.assign(m, data);
          return m;
        },
        count: async ({ where }: { where: { stageId: string; status: MatchView['status'] } }) => {
          return Array.from(this.matches.values()).filter(
            (m) => m.stageId === where.stageId && m.status === where.status,
          ).length;
        },
        deleteMany: async ({ where }: { where: { stageId: { in: string[] } } }) => {
          for (const [id, m] of this.matches.entries()) {
            if (where.stageId.in.includes(m.stageId)) {
              this.matches.delete(id);
              for (const [msId, ms] of this.matchSides.entries()) {
                if (ms.matchId === id) this.matchSides.delete(msId);
              }
            }
          }
          return { count: 1 };
        },
      },
      matchSide: {
        create: async ({ data }: { data: Omit<MemoryMatchSide, 'id'> }) => {
          const ms: MemoryMatchSide = { id: randomUUID(), ...data };
          this.matchSides.set(ms.id, ms);
          return ms;
        },
        createMany: async ({ data }: { data: Omit<MemoryMatchSide, 'id'>[] }) => {
          for (const d of data) {
            const ms: MemoryMatchSide = { id: randomUUID(), ...d };
            this.matchSides.set(ms.id, ms);
          }
          return { count: data.length };
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { matchId: string; sideNo: number };
          data: { isWinner: boolean };
        }) => {
          let count = 0;
          for (const ms of this.matchSides.values()) {
            if (ms.matchId === where.matchId && ms.sideNo === where.sideNo) {
              ms.isWinner = data.isWinner;
              count += 1;
            }
          }
          return { count };
        },
      },
      gameSession: {
        create: async ({
          data,
        }: {
          data: {
            stageId: string;
            scope: MemoryGameSession['scope'];
            stageParticipantId?: string | null;
            matchId?: string | null;
            gameVersionId: string;
            publicSeed?: unknown;
            privateContext?: Record<string, unknown>;
            publicConfig: Record<string, unknown>;
            status: string;
            authoritativeState?: unknown;
            stateVersion?: number;
            turnStageParticipantId?: string | null;
            turnDeadlineAt?: Date | null;
            startedAt?: Date | null;
            deadlineAt?: Date | null;
          };
        }) => {
          const sess: MemoryGameSession = {
            id: randomUUID(),
            stageId: data.stageId,
            scope: data.scope,
            stageParticipantId: data.stageParticipantId ?? null,
            matchId: data.matchId ?? null,
            gameVersionId: data.gameVersionId,
            publicSeed: data.publicSeed ?? null,
            privateContext: data.privateContext ?? {},
            publicConfig: data.publicConfig,
            status: data.status,
            authoritativeState: data.authoritativeState ?? null,
            stateVersion: data.stateVersion ?? 0,
            turnStageParticipantId: data.turnStageParticipantId ?? null,
            turnDeadlineAt: data.turnDeadlineAt ?? null,
            startedAt: data.startedAt ?? null,
            deadlineAt: data.deadlineAt ?? null,
            submittedAt: null,
          };
          this.sessions.set(sess.id, sess);
          return { ...sess, attempts: [] };
        },
        findFirst: async ({
          where,
        }: {
          where: { stageId: string; stageParticipantId: string };
        }) => {
          const sess =
            Array.from(this.sessions.values()).find(
              (s) =>
                s.stageId === where.stageId && s.stageParticipantId === where.stageParticipantId,
            ) ?? null;
          if (!sess) return null;
          const attempts = Array.from(this.attempts.values())
            .filter((a) => a.sessionId === sess.id)
            .sort((a, b) => a.attemptNumber - b.attemptNumber);
          return { ...sess, attempts };
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<MemoryGameSession>;
        }) => {
          const sess = this.sessions.get(where.id)!;
          Object.assign(sess, data);
          return sess;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { id: string; stateVersion?: number };
          data: Partial<MemoryGameSession>;
        }) => {
          const sess = this.sessions.get(where.id);
          if (!sess) return { count: 0 };
          if (where.stateVersion !== undefined && sess.stateVersion !== where.stateVersion) {
            return { count: 0 };
          }
          Object.assign(sess, data);
          return { count: 1 };
        },
        findMany: async ({
          where,
          take,
        }: {
          where: {
            scope?: MemoryGameSession['scope'];
            status?: string;
            turnDeadlineAt?: { lte: Date };
          };
          take?: number;
        }) => {
          const filtered = Array.from(this.sessions.values()).filter((s) => {
            if (where.scope && s.scope !== where.scope) return false;
            if (where.status && s.status !== where.status) return false;
            if (
              where.turnDeadlineAt?.lte &&
              (!s.turnDeadlineAt || s.turnDeadlineAt.getTime() > where.turnDeadlineAt.lte.getTime())
            ) {
              return false;
            }
            return true;
          });
          const sliced = take !== undefined ? filtered.slice(0, take) : filtered;
          return sliced.map((s) => {
            const match = s.matchId ? this.matches.get(s.matchId) : null;
            return {
              ...s,
              match: match ? this.hydrateMatch(match) : null,
            };
          });
        },
        deleteMany: async ({ where }: { where: { stageId: { in: string[] } } }) => {
          for (const [id, sess] of this.sessions.entries()) {
            if (where.stageId.in.includes(sess.stageId)) {
              this.sessions.delete(id);
              for (const [attId, att] of this.attempts.entries()) {
                if (att.sessionId === id) this.attempts.delete(attId);
              }
              for (const [evtId, evt] of this.actionEvents.entries()) {
                if (evt.sessionId === id) this.actionEvents.delete(evtId);
              }
            }
          }
          return { count: 1 };
        },
      },
      gameActionEvent: {
        findUnique: async ({
          where,
        }: {
          where: { sessionId_idempotencyKey: { sessionId: string; idempotencyKey: string } };
        }) => {
          return (
            Array.from(this.actionEvents.values()).find(
              (e) =>
                e.sessionId === where.sessionId_idempotencyKey.sessionId &&
                e.idempotencyKey === where.sessionId_idempotencyKey.idempotencyKey,
            ) ?? null
          );
        },
        create: async ({ data }: { data: Omit<MemoryActionEvent, 'id'> }) => {
          const evt: MemoryActionEvent = { id: randomUUID(), ...data };
          this.actionEvents.set(evt.id, evt);
          return evt;
        },
        deleteMany: async ({ where }: { where: { sessionId: string } }) => {
          for (const [id, evt] of this.actionEvents.entries()) {
            if (evt.sessionId === where.sessionId) {
              this.actionEvents.delete(id);
            }
          }
          return { count: 1 };
        },
      },
      gameAttempt: {
        findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string } }) => {
          const found =
            Array.from(this.attempts.values()).find(
              (a) =>
                (where.id && a.id === where.id) ||
                (where.idempotencyKey && a.idempotencyKey === where.idempotencyKey),
            ) ?? null;
          if (!found) return null;

          const sess = this.sessions.get(found.sessionId)!;
          const sp = sess.stageParticipantId
            ? (this.stageParticipants.get(sess.stageParticipantId) ?? null)
            : null;
          const tp = sp ? this.tournamentParticipants.get(sp.tournamentParticipantId)! : null;
          const stage = this.stages.get(sess.stageId)!;
          const tournament = this.tournaments.get(stage.tournamentId)!;
          const gameVersion = this.gameVersions.find((gv) => gv.id === stage.gameVersionId)!;

          return {
            ...found,
            session: {
              ...sess,
              stageParticipant: sp && tp ? { ...sp, tournamentParticipant: tp } : null,
              stage: {
                ...stage,
                tournament,
                gameVersion,
              },
            },
          };
        },
        create: async ({
          data,
        }: {
          data: {
            sessionId: string;
            attemptNumber: number;
            idempotencyKey: string;
            status: MemoryGameAttempt['status'];
            startedAt: Date;
          };
        }) => {
          const att: MemoryGameAttempt = {
            id: randomUUID(),
            sessionId: data.sessionId,
            attemptNumber: data.attemptNumber,
            idempotencyKey: data.idempotencyKey,
            status: data.status,
            rawSubmission: null,
            validatedResult: null,
            normalizedMetrics: null,
            score: null,
            elapsedMs: null,
            validationMessage: null,
            startedAt: data.startedAt,
            submittedAt: null,
            serverReceivedAt: null,
            validatedAt: null,
            createdAt: new Date(),
          };
          this.attempts.set(att.id, att);
          return att;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: {
            status?: MemoryGameAttempt['status'];
            rawSubmission?: unknown;
            validatedResult?: unknown;
            normalizedMetrics?: unknown;
            score?: number;
            elapsedMs?: number;
            submittedAt?: Date;
            serverReceivedAt?: Date;
            validatedAt?: Date;
          };
        }) => {
          const att = this.attempts.get(where.id)!;
          if (data.status !== undefined) att.status = data.status;
          if (data.rawSubmission !== undefined) att.rawSubmission = data.rawSubmission;
          if (data.validatedResult !== undefined) att.validatedResult = data.validatedResult;
          if (data.normalizedMetrics !== undefined) att.normalizedMetrics = data.normalizedMetrics;
          if (data.score !== undefined) att.score = new Prisma.Decimal(data.score);
          if (data.elapsedMs !== undefined) att.elapsedMs = data.elapsedMs;
          if (data.submittedAt !== undefined) att.submittedAt = data.submittedAt;
          if (data.serverReceivedAt !== undefined) att.serverReceivedAt = data.serverReceivedAt;
          if (data.validatedAt !== undefined) att.validatedAt = data.validatedAt;
          return att;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { id: string; status?: MemoryGameAttempt['status'] };
          data: {
            status?: MemoryGameAttempt['status'];
            rawSubmission?: unknown;
            validatedResult?: unknown;
            normalizedMetrics?: unknown;
            score?: number;
            elapsedMs?: number;
            submittedAt?: Date;
            serverReceivedAt?: Date;
            validatedAt?: Date;
          };
        }) => {
          const att = this.attempts.get(where.id);
          if (!att) return { count: 0 };
          if (where.status && att.status !== where.status) return { count: 0 };
          if (data.status !== undefined) att.status = data.status;
          if (data.rawSubmission !== undefined) att.rawSubmission = data.rawSubmission;
          if (data.validatedResult !== undefined) att.validatedResult = data.validatedResult;
          if (data.normalizedMetrics !== undefined) att.normalizedMetrics = data.normalizedMetrics;
          if (data.score !== undefined) att.score = new Prisma.Decimal(data.score);
          if (data.elapsedMs !== undefined) att.elapsedMs = data.elapsedMs;
          if (data.submittedAt !== undefined) att.submittedAt = data.submittedAt;
          if (data.serverReceivedAt !== undefined) att.serverReceivedAt = data.serverReceivedAt;
          if (data.validatedAt !== undefined) att.validatedAt = data.validatedAt;
          return { count: 1 };
        },
      },
      stageResult: {
        upsert: async ({
          where,
          create,
        }: {
          where: { stageId_stageParticipantId: { stageId: string; stageParticipantId: string } };
          create: {
            stageId: string;
            stageParticipantId: string;
            rank: number;
            score: number | null;
            metrics: Record<string, unknown>;
            qualified: boolean;
            resultStatus: string;
          };
          update: object;
        }) => {
          const existing = Array.from(this.stageResults.values()).find(
            (r) =>
              r.stageId === where.stageId_stageParticipantId.stageId &&
              r.stageParticipantId === where.stageId_stageParticipantId.stageParticipantId,
          );
          if (existing) return existing;
          const sr: MemoryStageResult = {
            id: randomUUID(),
            stageId: create.stageId,
            stageParticipantId: create.stageParticipantId,
            rank: create.rank,
            score: create.score !== null ? new Prisma.Decimal(create.score) : null,
            metrics: create.metrics,
            qualified: create.qualified,
            resultStatus: create.resultStatus,
          };
          this.stageResults.set(sr.id, sr);
          return sr;
        },
        deleteMany: async ({ where }: { where: { stageId: { in: string[] } } }) => {
          for (const [id, sr] of this.stageResults.entries()) {
            if (where.stageId.in.includes(sr.stageId)) {
              this.stageResults.delete(id);
            }
          }
          return { count: 1 };
        },
      },
      playerPlayHistory: {
        create: async ({
          data,
        }: {
          data: {
            playerId: string;
            gameKey: string;
            gameName: string;
            playMode: PlayMode;
            roomName: string;
            outcomeLabel: string;
            isWin: boolean;
            scoreValue: number | null;
            opponentSummary: string | null;
          };
        }) => {
          const row: MemoryPlayHistory = {
            id: randomUUID(),
            playerId: data.playerId,
            gameKey: data.gameKey,
            gameName: data.gameName,
            playMode: data.playMode,
            roomName: data.roomName,
            outcomeLabel: data.outcomeLabel,
            isWin: data.isWin,
            scoreValue: data.scoreValue !== null ? new Prisma.Decimal(data.scoreValue) : null,
            opponentSummary: data.opponentSummary,
            playedAt: new Date(Date.now() + this.playHistories.size),
          };
          this.playHistories.set(row.id, row);
          return row;
        },
        findMany: async ({
          where,
          skip,
          take,
        }: {
          where: { playerId: string };
          skip?: number;
          take?: number;
        }) => {
          const sorted = Array.from(this.playHistories.values())
            .filter((r) => r.playerId === where.playerId)
            .sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime());
          const afterSkip = skip !== undefined ? sorted.slice(skip) : sorted;
          return take !== undefined ? afterSkip.slice(0, take) : afterSkip;
        },
        deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
          let count = 0;
          for (const id of where.id.in) {
            if (this.playHistories.delete(id)) count += 1;
          }
          return { count };
        },
      },
      auditLog: {
        create: async ({
          data,
        }: {
          data: {
            action: string;
            roomId: string | null;
            actorPlayerId: string | null;
            reason: string | null;
            metadata: Record<string, unknown>;
          };
        }) => {
          const entry: MemoryAuditLog = { id: randomUUID(), ...data };
          this.auditLogs.push(entry);
          return entry;
        },
      },
      $queryRaw: async (_strings: TemplateStringsArray, roomId: string) => {
        const r = this.rooms.get(roomId);
        if (!r) return [];
        return [
          {
            id: r.id,
            room_code: r.roomCode,
            name: r.name,
            description: r.description,
            visibility: r.visibility,
            password_hash: r.passwordHash,
            owner_player_id: r.ownerPlayerId,
            play_mode: r.playMode,
            status: r.status,
            max_players: r.maxPlayers,
            allow_guests: r.allowGuests,
            allow_spectators: r.allowSpectators,
            settings: r.settings,
            created_at: r.createdAt,
          },
        ];
      },
    };

    return {
      ...baseDb,
      $transaction: async <T>(fn: (tx: typeof baseDb) => Promise<T>): Promise<T> => fn(baseDb),
    };
  }
}
