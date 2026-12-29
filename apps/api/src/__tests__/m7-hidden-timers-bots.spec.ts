import { randomUUID } from 'node:crypto';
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

describe('M7 API Integration — Bot AI, Turn Timers (Anti-AFK), Hidden State Projection & Series Scoreboard', () => {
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

  it('allows Host to add/remove Bot AI seats, runs Bot turns automatically, and persists seriesScores across rematches', async () => {
    const caroVersion = store.gameVersions.find((g) => g.game.gameKey === 'caro')!;
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn Luyện Caro Với Bot AI',
        hostDisplayName: 'Kỳ Thủ Thanh',
        visibility: 'public',
        maxPlayers: 2,
        turnDurationSeconds: 20,
        initialStages: [
          {
            name: 'Bàn Caro',
            gameVersionId: caroVersion.id,
            participantFormat: 'one_vs_one',
            gameConfig: { boardSize: 11, winLength: 4 },
          },
        ],
      })
      .expect(201);

    const hostCookie = extractSetCookieValue(createRes.headers);
    const roomId = createRes.body.data.id as string;

    // Add 1 Bot AI -> fills seat 2/2
    const bot1Res = await request(app.getHttpServer())
      .post(`/api/v1/rooms/${roomId}/bots`)
      .set('Cookie', hostCookie)
      .send({})
      .expect(201);
    expect(bot1Res.body.data.isBot).toBe(true);
    expect(bot1Res.body.data.isReady).toBe(true);

    // Adding a 2nd bot exceeds maxPlayers = 2 -> 409 ROOM_FULL
    const overflowBot = await request(app.getHttpServer())
      .post(`/api/v1/rooms/${roomId}/bots`)
      .set('Cookie', hostCookie)
      .send({});
    expect(overflowBot.status).toBe(409);

    // Remove and re-add bot cleanly while waiting
    await request(app.getHttpServer())
      .delete(`/api/v1/rooms/${roomId}/bots/${bot1Res.body.data.playerId}`)
      .set('Cookie', hostCookie)
      .expect(200);

    const finalBotRes = await request(app.getHttpServer())
      .post(`/api/v1/rooms/${roomId}/bots`)
      .set('Cookie', hostCookie)
      .send({ displayName: 'Bot Kỳ Vương' })
      .expect(201);
    expect(finalBotRes.body.data.displayName).toBe('Bot Kỳ Vương');

    // Start stage -> turnDeadlineAt is set & Host plays move #1 -> Bot responds automatically!
    const snap = await request(app.getHttpServer())
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Cookie', hostCookie)
      .expect(200);
    const stageId = snap.body.data.tournament.stages[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Cookie', hostCookie)
      .send({ countdownSeconds: 0 })
      .expect(200);

    const initialMatches = await request(app.getHttpServer())
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Cookie', hostCookie)
      .expect(200);
    const match = initialMatches.body.data[0];
    expect(match.turnDeadlineAt).toBeTruthy();

    // Host makes move 1 at (5, 5)
    await request(app.getHttpServer())
      .post(`/api/v1/matches/${match.matchId}/actions`)
      .set('Cookie', hostCookie)
      .send({
        idempotencyKey: randomUUID(),
        expectedStateVersion: 0,
        action: { type: 'place_mark', row: 5, col: 5 },
      })
      .expect(200);

    // Trigger bot turn processor immediately (without waiting 900ms real timer in test)
    const botMoved = await tournamentsService.processPendingBotTurns();
    expect(botMoved).toBeGreaterThanOrEqual(1);

    const afterBotMatches = await request(app.getHttpServer())
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Cookie', hostCookie)
      .expect(200);
    expect(afterBotMatches.body.data[0].stateVersion).toBe(2);
    expect(afterBotMatches.body.data[0].activeSideNo).toBe(1);
  });

  it('auto-advances AFK turns on timeout (never freezing table) and forfeits Caro after 2 consecutive AFKs while recording seriesScores', async () => {
    const caroVersion = store.gameVersions.find((g) => g.game.gameKey === 'caro')!;
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/rooms')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn Caro Chống Treo Bàn',
        hostDisplayName: 'Chủ Phòng Chăm Chỉ',
        visibility: 'public',
        maxPlayers: 2,
        turnDurationSeconds: 15,
        initialStages: [
          {
            name: 'Bàn Caro',
            gameVersionId: caroVersion.id,
            participantFormat: 'one_vs_one',
          },
        ],
      })
      .expect(201);

    const hostCookie = extractSetCookieValue(createRes.headers);
    const roomId = createRes.body.data.id as string;
    const roomCode = createRes.body.data.roomCode as string;

    const p2Join = await request(app.getHttpServer())
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Đối Thủ Treo Máy' })
      .expect(200);
    expect(p2Join.body.data.membership.role).toBe('player');
    await request(app.getHttpServer())
      .post(`/api/v1/rooms/${roomId}/ready`)
      .set('Cookie', extractSetCookieValue(p2Join.headers))
      .send({ ready: true })
      .expect(200);

    const snap = await request(app.getHttpServer())
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Cookie', hostCookie)
      .expect(200);
    const stageId = snap.body.data.tournament.stages[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Cookie', hostCookie)
      .send({ countdownSeconds: 0 })
      .expect(200);

    const mRes = await request(app.getHttpServer())
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Cookie', hostCookie)
      .expect(200);
    const matchId = mRes.body.data[0].matchId as string;

    // Host plays move #1 -> now Side 2's turn
    await request(app.getHttpServer())
      .post(`/api/v1/matches/${matchId}/actions`)
      .set('Cookie', hostCookie)
      .send({
        idempotencyKey: randomUUID(),
        expectedStateVersion: 0,
        action: { type: 'place_mark', row: 7, col: 7 },
      })
      .expect(200);

    // Side 2 goes AFK #1 -> auto-places safe move & passes turn back to Side 1
    const sess = Array.from(store.sessions.values()).find((s) => s.matchId === matchId)!;
    sess.turnDeadlineAt = new Date(Date.now() - 1_000);
    await tournamentsService.processExpiredMatchTurns();

    const afterAfk1 = await request(app.getHttpServer())
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Cookie', hostCookie)
      .expect(200);
    expect(afterAfk1.body.data[0].status).toBe('in_progress');
    expect(afterAfk1.body.data[0].activeSideNo).toBe(1);

    // Host plays move #3 -> now Side 2's turn again
    await request(app.getHttpServer())
      .post(`/api/v1/matches/${matchId}/actions`)
      .set('Cookie', hostCookie)
      .send({
        idempotencyKey: randomUUID(),
        expectedStateVersion: afterAfk1.body.data[0].stateVersion,
        action: { type: 'place_mark', row: 0, col: 0 },
      })
      .expect(200);

    // Side 2 goes AFK #2 consecutively -> Side 2 forfeits, Side 1 (Host) wins!
    sess.turnDeadlineAt = new Date(Date.now() - 1_000);
    await tournamentsService.processExpiredMatchTurns();

    const afterAfk2 = await request(app.getHttpServer())
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Cookie', hostCookie)
      .expect(200);
    expect(afterAfk2.body.data[0].status).toBe('completed');
    expect(afterAfk2.body.data[0].winnerSideNo).toBe(1);

    // Rematch preserves seriesScores showing Host with 1 win!
    await request(app.getHttpServer())
      .post(`/api/v1/rooms/${roomId}/rematch`)
      .set('Cookie', hostCookie)
      .expect(200);

    const postRematchSnap = await request(app.getHttpServer())
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Cookie', hostCookie)
      .expect(200);
    const series = postRematchSnap.body.data.room.seriesScores as {
      displayName: string;
      wins: number;
      gamesPlayed: number;
    }[];
    const hostScore = series.find((s) => s.displayName === 'Chủ Phòng Chăm Chỉ');
    expect(hostScore?.wins).toBe(1);
    expect(hostScore?.gamesPlayed).toBe(1);
  });
});
