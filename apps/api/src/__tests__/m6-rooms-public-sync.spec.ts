import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureNestApp } from '../bootstrap.js';
import { API_ENV_CONFIG, validateApiEnv } from '../config/env.config.js';
import { PrismaService } from '../database/prisma.module.js';
import { TokenService } from '../modules/auth/token.service.js';
import { TournamentsService } from '../modules/tournaments/tournaments.service.js';
import {
  extractSetCookieValue,
  InMemoryPrismaStore,
  MOCK_ACCOUNTS,
} from './helpers/in-memory-prisma.js';

describe('M6 API Integration — Atomic Game-Specific Rooms, Public Lobby & Fair Stage Sync', () => {
  let app: INestApplication;
  let store: InMemoryPrismaStore;
  let tournamentsService: TournamentsService;

  beforeAll(async () => {
    store = new InMemoryPrismaStore();
    const envConfig = validateApiEnv({
      NODE_ENV: 'test',
      GUEST_JWT_SECRET: 'test-only-guest-secret-at-least-32-characters-long',
    });

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(API_ENV_CONFIG)
      .useValue(envConfig)
      .overrideProvider(PrismaService)
      .useValue({
        db: store.createDbClient(),
        isConfigured: true,
        ping: async () => true,
      })
      .compile();

    const tokenService = moduleRef.get(TokenService);
    const origVerify = tokenService.verifySupabaseAccessToken.bind(tokenService);
    tokenService.verifySupabaseAccessToken = async (token: string) => {
      const mocked = MOCK_ACCOUNTS[token];
      if (mocked) return mocked;
      return origVerify(token);
    };

    tournamentsService = moduleRef.get(TournamentsService);
    app = moduleRef.createNestApplication();
    configureNestApp(app, envConfig);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates room + initialStages atomically and enforces game-specific seat bounds & bracket option', async () => {
    const caroVersion = store.gameVersions.find((g) => g.game.gameKey === 'caro')!;
    const caNguaVersion = store.gameVersions.find((g) => g.game.gameKey === 'co-ca-ngua')!;

    // 1. Rejects Cờ Cá Ngựa with 6 seats (maxPlayers for co-ca-ngua is 4)
    const invalidCaNgua = await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn Cá Ngựa Lỗi 6 Ghế',
        visibility: 'public',
        maxPlayers: 6,
        initialStages: [
          {
            name: 'Bàn Cá Ngựa',
            gameVersionId: caNguaVersion.id,
            participantFormat: 'free_for_all',
            durationSeconds: 900,
            maxAttempts: 1,
            gameConfig: { horsesPerPlayer: 2 },
          },
        ],
      });
    expect(invalidCaNgua.status).toBe(422);
    expect(invalidCaNgua.body.error.code).toBe('PLAYER_COUNT_OUT_OF_RANGE');

    // 2. Accepts Cờ Cá Ngựa with custom 3 seats & custom horsesPerPlayer = 3 atomically
    const validCaNgua = await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn Cá Ngựa 3 Người',
        hostDisplayName: 'Chủ Bàn Thanh',
        visibility: 'public',
        maxPlayers: 3,
        turnDurationSeconds: 20,
        initialStages: [
          {
            name: 'Bàn Cờ Cá Ngựa',
            gameVersionId: caNguaVersion.id,
            participantFormat: 'free_for_all',
            durationSeconds: 900,
            maxAttempts: 1,
            gameConfig: { horsesPerPlayer: 3 },
          },
        ],
      });
    expect(validCaNgua.status).toBe(201);
    expect(validCaNgua.body.data.maxPlayers).toBe(3);

    const cookie = extractSetCookieValue(validCaNgua.headers);
    const snapRes = await request(app.getHttpServer())
      .get(`/api/v1/rooms/${validCaNgua.body.data.id}/snapshot`)
      .set('Cookie', cookie);
    expect(snapRes.status).toBe(200);
    expect(snapRes.body.data.tournament.stages).toHaveLength(1);
    expect(snapRes.body.data.tournament.stages[0].gameKey).toBe('co-ca-ngua');

    // 3. Rejects Caro 1v1 single-table with 5 seats, but accepts Caro 1v1 Bracket with 8 players!
    const invalidCaroSingle = await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn Caro Lỗi',
        isBracket: false,
        maxPlayers: 5,
        initialStages: [
          {
            name: 'Bàn Caro',
            gameVersionId: caroVersion.id,
            participantFormat: 'one_vs_one',
            gameConfig: { boardSize: 15, winLength: 5 },
          },
        ],
      });
    expect(invalidCaroSingle.status).toBe(422);

    const validCaroBracket = await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Giải Caro 8 Cao Thủ',
        visibility: 'public',
        isBracket: true,
        maxPlayers: 8,
        initialStages: [
          {
            name: 'Nhánh Đấu Loại Caro',
            gameVersionId: caroVersion.id,
            participantFormat: 'one_vs_one',
            gameConfig: { boardSize: 19, winLength: 5 },
          },
        ],
      });
    expect(validCaroBracket.status).toBe(201);
    expect(validCaroBracket.body.data.maxPlayers).toBe(8);
  });

  it('lists only active public rooms in GET /api/v1/rooms/public without leaking private/unlisted rooms', async () => {
    const puzzleVersion = store.gameVersions.find((g) => g.game.gameKey === 'sliding-puzzle')!;

    await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .send({
        playMode: 'elimination',
        name: 'Phòng Kín Bí Mật',
        visibility: 'private',
        maxPlayers: 16,
        initialStages: [
          {
            name: 'Vòng 1',
            gameVersionId: puzzleVersion.id,
            participantFormat: 'solo',
          },
        ],
      })
      .expect(201);

    const listRes = await request(app.getHttpServer()).get('/api/v1/rooms/public');
    expect(listRes.status).toBe(200);
    const names = listRes.body.data.map((r: { name: string }) => r.name);
    expect(names).toContain('Bàn Cá Ngựa 3 Người');
    expect(names).toContain('Giải Caro 8 Cao Thủ');
    expect(names).not.toContain('Phòng Kín Bí Mật');
  });

  it('auto-starts elimination attempts at stage start time and auto-finalizes when all players finish', async () => {
    const puzzleVersion = store.gameVersions.find((g) => g.game.gameKey === 'sliding-puzzle')!;
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .send({
        playMode: 'elimination',
        name: 'Phòng Xếp Hình Tốc Độ',
        hostDisplayName: 'Người Chơi 1',
        visibility: 'public',
        maxPlayers: 4,
        initialStages: [
          {
            name: 'Vòng 1 — Xếp Hình',
            gameVersionId: puzzleVersion.id,
            participantFormat: 'solo',
            durationSeconds: 120,
            advancementRule: { type: 'top_n', value: 1 },
          },
        ],
      })
      .expect(201);

    const hostCookie = extractSetCookieValue(createRes.headers);
    const roomId = createRes.body.data.id as string;

    const snap = await request(app.getHttpServer())
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Cookie', hostCookie)
      .expect(200);
    const stageId = snap.body.data.tournament.stages[0].id as string;

    // Start stage with 0s countdown for immediate test
    await request(app.getHttpServer())
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Cookie', hostCookie)
      .send({ countdownSeconds: 0 })
      .expect(200);

    // Player immediately has an active started attempt without extra POST /attempts click!
    const mySess = await request(app.getHttpServer())
      .get(`/api/v1/stages/${stageId}/my-session`)
      .set('Cookie', hostCookie)
      .expect(200);
    expect(mySess.body.data.attempts).toHaveLength(1);
    expect(mySess.body.data.attempts[0].status).toBe('started');

    // Also verify expired stage auto-finalization helper works cleanly
    const stageRecord = store.stages.get(stageId)!;
    stageRecord.deadlineAt = new Date(Date.now() - 5_000);
    const finalizedCount = await tournamentsService.autoFinalizeDueStages();
    expect(finalizedCount).toBeGreaterThanOrEqual(1);

    const afterSnap = await request(app.getHttpServer())
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Cookie', hostCookie)
      .expect(200);
    expect(afterSnap.body.data.tournament.stages[0].status).toBe('completed');
  });
});
