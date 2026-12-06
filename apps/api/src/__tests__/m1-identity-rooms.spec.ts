import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type {
  ParticipantFormat,
  PlayMode,
  PlatformRole,
  RoomMemberRole,
  RoomMemberStatus,
  RoomStatus,
  RoomVisibility,
} from '@thanhgaming/contracts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureNestApp } from '../bootstrap.js';
import { DomainException } from '../common/errors/domain.exception.js';
import { API_ENV_CONFIG, validateApiEnv } from '../config/env.config.js';
import { PrismaService } from '../database/prisma.module.js';
import { TokenService, type VerifiedSupabaseClaims } from '../modules/auth/token.service.js';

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
  createdAt: Date;
  closedAt: Date | null;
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
  status: 'draft' | 'cancelled' | 'completed';
  createdByPlayerId: string;
}

interface MemoryAuditLog {
  id: string;
  action: string;
  roomId: string | null;
  actorPlayerId: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
}

class InMemoryPrismaStore {
  readonly players = new Map<string, MemoryPlayer>();
  readonly rooms = new Map<string, MemoryRoom>();
  readonly roomMembers = new Map<string, MemoryRoomMember>();
  readonly tournaments = new Map<string, MemoryTournament>();
  readonly auditLogs: MemoryAuditLog[] = [];
  readonly adminRoles = new Map<string, PlatformRole[]>();

  readonly gameVersions = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      version: '1.0.0',
      isPublished: true,
      publishedAt: new Date('2026-12-06T00:00:00.000Z'),
      supportedPlayModes: ['elimination'] as PlayMode[],
      supportedFormats: ['solo'] as ParticipantFormat[],
      minPlayers: 2,
      maxPlayers: 100,
      executionModel: 'client_completion_verified' as const,
      validationStrategy: 'seeded_action_replay' as const,
      configSchema: { gridSize: 'number' },
      defaultConfig: { gridSize: 4 },
      game: {
        isActive: true,
        gameKey: 'sliding-puzzle',
        name: 'Ghép hình 4x4',
        description: 'Giải đố trượt ô tốc độ cao.',
        category: 'puzzle',
        thumbnailUrl: null,
      },
    },
  ];

  createDbClient() {
    const baseDb = {
      adminRole: {
        findMany: async ({ where }: { where: { authUserId: string } }) => {
          const roles = this.adminRoles.get(where.authUserId) ?? [];
          return roles.map((role) => ({ role }));
        },
      },
      player: {
        findUnique: async ({
          where,
        }: {
          where: { authUserId?: string; id?: string };
        }): Promise<MemoryPlayer | null> => {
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
        }): Promise<MemoryPlayer | null> => {
          const p = this.players.get(where.id);
          if (!p) return null;
          if (p.authUserId === null && p.guestTokenHash === where.guestTokenHash) {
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
        }): Promise<MemoryPlayer> => {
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
        }): Promise<MemoryPlayer> => {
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
      },
      room: {
        create: async ({
          data,
        }: {
          data: Omit<MemoryRoom, 'id' | 'createdAt' | 'closedAt'>;
        }): Promise<MemoryRoom> => {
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
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { status?: RoomStatus; closedAt?: Date };
        }) => {
          const r = this.rooms.get(where.id);
          if (!r) throw new Error('Room not found');
          if (data.status !== undefined) r.status = data.status;
          if (data.closedAt !== undefined) r.closedAt = data.closedAt;
          return r;
        },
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
        }): Promise<MemoryRoomMember> => {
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
            const player = this.players.get(found.playerId);
            if (!player) throw new Error('Member player missing');
            return { ...found, player };
          }
          return found;
        },
        count: async ({
          where,
        }: {
          where: { roomId: string; status: RoomMemberStatus; role: { not: RoomMemberRole } };
        }) => {
          let total = 0;
          for (const m of this.roomMembers.values()) {
            if (
              m.roomId === where.roomId &&
              m.status === where.status &&
              m.role !== where.role.not
            ) {
              total += 1;
            }
          }
          return total;
        },
        findMany: async ({
          where,
          take,
        }: {
          where: { roomId: string; status: RoomMemberStatus };
          take: number;
        }) => {
          return Array.from(this.roomMembers.values())
            .filter((m) => m.roomId === where.roomId && m.status === where.status)
            .slice(0, take)
            .map((m) => {
              const player = this.players.get(m.playerId);
              if (!player) throw new Error('Member player missing');
              return { ...m, player };
            });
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
        }): Promise<MemoryRoomMember> => {
          const m = this.roomMembers.get(where.id);
          if (!m) throw new Error('RoomMember not found');
          if (data.status !== undefined) m.status = data.status;
          if (data.role !== undefined) m.role = data.role;
          if (data.isReady !== undefined) m.isReady = data.isReady;
          if (data.leftAt !== undefined) m.leftAt = data.leftAt;
          return m;
        },
      },
      tournament: {
        create: async ({ data }: { data: Omit<MemoryTournament, 'id'> }) => {
          const t: MemoryTournament = { ...data, id: randomUUID() };
          this.tournaments.set(t.id, t);
          return t;
        },
        findUnique: async ({ where }: { where: { roomId: string } }) => {
          return (
            Array.from(this.tournaments.values()).find((t) => t.roomId === where.roomId) ?? null
          );
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { status: MemoryTournament['status'] };
        }) => {
          const t = this.tournaments.get(where.id);
          if (!t) throw new Error('Tournament not found');
          t.status = data.status;
          return t;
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

const MOCK_ACCOUNTS: Readonly<Record<string, VerifiedSupabaseClaims>> = {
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

function extractSetCookieValue(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie'];
  const first = Array.isArray(raw) ? String(raw[0] ?? '') : String(raw ?? '');
  return first.split(';')[0] ?? '';
}

describe('M1 HTTP Integration — Identity, Mode-first Catalog & Room Lifecycle', () => {
  let app: INestApplication;
  let store: InMemoryPrismaStore;

  beforeEach(async () => {
    store = new InMemoryPrismaStore();
    const envConfig = validateApiEnv({
      NODE_ENV: 'test',
      GUEST_JWT_SECRET: 'test-guest-jwt-signing-secret-with-32-chars-minimum',
    });

    const realTokenService = new TokenService(envConfig);
    realTokenService.verifySupabaseAccessToken = async (token: string) => {
      const account = MOCK_ACCOUNTS[token];
      if (!account) {
        throw new DomainException(
          'AUTH_TOKEN_INVALID',
          'Token không hợp lệ.',
          HttpStatus.UNAUTHORIZED,
        );
      }
      return account;
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(API_ENV_CONFIG)
      .useValue(envConfig)
      .overrideProvider(PrismaService)
      .useValue({
        db: store.createDbClient(),
        checkHealth: async () => ({ status: 'up', latencyMs: 1 }),
        onModuleDestroy: async () => undefined,
      })
      .overrideProvider(TokenService)
      .useValue(realTokenService)
      .compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    configureNestApp(app, envConfig);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('filters catalog strictly by playMode and rejects missing playMode', async () => {
    const server = app.getHttpServer();

    const modesRes = await request(server).get('/api/v1/play-modes').expect(200);
    expect(modesRes.body.data).toHaveLength(3);

    const missingModeRes = await request(server).get('/api/v1/games').expect(400);
    expect(missingModeRes.body.error.code).toBe('VALIDATION_ERROR');

    const elimGames = await request(server).get('/api/v1/games?playMode=elimination').expect(200);
    expect(elimGames.body.data).toHaveLength(1);
    expect(elimGames.body.data[0].gameKey).toBe('sliding-puzzle');

    const h2hGames = await request(server).get('/api/v1/games?playMode=head_to_head').expect(200);
    expect(h2hGames.body.data).toHaveLength(0);
  });

  it('enforces Mode-first creation, Argon2id room password, HttpOnly Guest cookies, capacity limits, RBAC & audit logs', async () => {
    const server = app.getHttpServer();

    // 1. Unauthenticated room create -> 401 AUTH_REQUIRED
    const unauthCreate = await request(server)
      .post('/api/v1/rooms')
      .send({ playMode: 'elimination', name: 'Giải Thử Nghiệm' })
      .expect(401);
    expect(unauthCreate.body.error.code).toBe('AUTH_REQUIRED');

    // 2. Missing playMode -> 400 PLAY_MODE_REQUIRED
    const missingModeCreate = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({ name: 'Phòng thiếu playMode' })
      .expect(400);
    expect(missingModeCreate.body.error.code).toBe('PLAY_MODE_REQUIRED');

    // 3. Host creates private password-protected room with maxPlayers = 2
    const createRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'elimination',
        name: 'Giải Đấu Loại Dần M1',
        visibility: 'private',
        password: 'RoomPass99',
        maxPlayers: 2,
        allowGuests: true,
        allowSpectators: true,
      })
      .expect(201);

    const roomId: string = createRes.body.data.id;
    const roomCode: string = createRes.body.data.roomCode;
    expect(createRes.body.data.playMode).toBe('elimination');
    expect(createRes.body.data.hasPassword).toBe(true);
    expect(createRes.body.data.viewerRole).toBe('owner');

    // 4. Guest join with wrong password -> 403 ROOM_PASSWORD_INVALID
    const wrongPassRes = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, password: 'Wrong', displayName: 'Khách An' })
      .expect(403);
    expect(wrongPassRes.body.error.code).toBe('ROOM_PASSWORD_INVALID');

    // 5. Guest joins with right password -> issues HttpOnly cookie, never exposes token in JSON
    const guestJoinRes = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, password: 'RoomPass99', displayName: 'Khách An' })
      .expect(200);

    const rawSetCookie = String(guestJoinRes.headers['set-cookie']?.[0] ?? '');
    expect(rawSetCookie).toContain('tg_guest_session=');
    expect(rawSetCookie).toContain('HttpOnly');
    expect(JSON.stringify(guestJoinRes.body)).not.toContain('tg_guest_session');

    const guestCookie = extractSetCookieValue(guestJoinRes.headers);
    const guestPlayerId: string = guestJoinRes.body.data.player.id;

    // 6. Guest authenticates on GET /api/v1/me via cookie, but cannot create rooms (403 ROLE_FORBIDDEN)
    const guestMeRes = await request(server)
      .get('/api/v1/me')
      .set('Cookie', guestCookie)
      .expect(200);
    expect(guestMeRes.body.data.isGuest).toBe(true);
    expect(guestMeRes.body.data.displayName).toBe('Khách An');

    const guestCreateRes = await request(server)
      .post('/api/v1/rooms')
      .set('Cookie', guestCookie)
      .send({ playMode: 'score_attack', name: 'Phòng Guest' })
      .expect(403);
    expect(guestCreateRes.body.error.code).toBe('ROLE_FORBIDDEN');

    // 7. Room capacity (maxPlayers = 2: Host + Guest = 2): 3rd player gets 409 ROOM_FULL, spectator succeeds!
    const fullJoinRes = await request(server)
      .post('/api/v1/rooms/join')
      .set('Authorization', 'Bearer player3-token')
      .send({ roomCode, password: 'RoomPass99' })
      .expect(409);
    expect(fullJoinRes.body.error.code).toBe('ROOM_FULL');

    await request(server)
      .post('/api/v1/rooms/join')
      .set('Authorization', 'Bearer player3-token')
      .send({ roomCode, password: 'RoomPass99', asSpectator: true })
      .expect(200);

    // 8. Private room hidden from non-members (404 ROOM_NOT_FOUND)
    await request(server).get(`/api/v1/rooms/${roomId}`).expect(404);

    // 9. Owner cannot promote a Guest to co_host (403 ROLE_FORBIDDEN)
    const promoteGuestRes = await request(server)
      .patch(`/api/v1/rooms/${roomId}/members/${guestPlayerId}/role`)
      .set('Authorization', 'Bearer host-token')
      .send({ role: 'co_host' })
      .expect(403);
    expect(promoteGuestRes.body.error.code).toBe('ROLE_FORBIDDEN');

    // 10. Guest leaves room -> frees capacity so CoHost account joins & gets promoted to co_host
    await request(server)
      .post(`/api/v1/rooms/${roomId}/leave`)
      .set('Cookie', guestCookie)
      .expect(200);

    const cohostJoinRes = await request(server)
      .post('/api/v1/rooms/join')
      .set('Authorization', 'Bearer cohost-token')
      .send({ roomCode, password: 'RoomPass99' })
      .expect(200);
    const cohostPlayerId: string = cohostJoinRes.body.data.player.id;

    await request(server)
      .patch(`/api/v1/rooms/${roomId}/members/${cohostPlayerId}/role`)
      .set('Authorization', 'Bearer host-token')
      .send({ role: 'co_host' })
      .expect(200);

    // Re-join Guest as spectator so we can test co_host kick vs ban
    await request(server)
      .post('/api/v1/rooms/join')
      .set('Cookie', guestCookie)
      .send({ roomCode, password: 'RoomPass99', asSpectator: true })
      .expect(200);

    // Co-host cannot ban (403), but CAN kick Guest!
    await request(server)
      .post(`/api/v1/rooms/${roomId}/members/${guestPlayerId}/ban`)
      .set('Authorization', 'Bearer cohost-token')
      .send({ reason: 'Try ban' })
      .expect(403);

    await request(server)
      .post(`/api/v1/rooms/${roomId}/members/${guestPlayerId}/kick`)
      .set('Authorization', 'Bearer cohost-token')
      .send({ reason: 'AFK' })
      .expect(200);

    // Owner bans Guest -> Guest cannot re-join
    await request(server)
      .post(`/api/v1/rooms/${roomId}/members/${guestPlayerId}/ban`)
      .set('Authorization', 'Bearer host-token')
      .send({ reason: 'Spam' })
      .expect(200);

    await request(server)
      .post('/api/v1/rooms/join')
      .set('Cookie', guestCookie)
      .send({ roomCode, password: 'RoomPass99' })
      .expect(403);

    // Owner closes room
    const closeRes = await request(server)
      .post(`/api/v1/rooms/${roomId}/close`)
      .set('Authorization', 'Bearer host-token')
      .send({ reason: 'Giải kết thúc' })
      .expect(200);
    expect(closeRes.body.data.status).toBe('cancelled');

    // Audit log recorded all 5 actions
    expect(store.auditLogs.map((l) => l.action)).toEqual([
      'ROOM_CREATED',
      'ROOM_MEMBER_ROLE_UPDATED',
      'ROOM_MEMBER_KICKED',
      'ROOM_MEMBER_BANNED',
      'ROOM_CLOSED',
    ]);

    // Guest revokes session -> cookie invalidated in DB
    await request(server).delete('/api/v1/sessions/current').set('Cookie', guestCookie).expect(200);

    await request(server).get('/api/v1/me').set('Cookie', guestCookie).expect(401);
  });
});
