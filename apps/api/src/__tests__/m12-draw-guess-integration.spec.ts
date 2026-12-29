import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { normalizeVietnameseGuess } from '@thanhgaming/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureNestApp } from '../bootstrap.js';
import { DomainException } from '../common/errors/domain.exception.js';
import { API_ENV_CONFIG, validateApiEnv } from '../config/env.config.js';
import { PrismaService } from '../database/prisma.module.js';
import { TokenService } from '../modules/auth/token.service.js';
import { MatchEngineService } from '../modules/engines/match-engine.service.js';
import { RealtimeEventsBus } from '../modules/realtime/realtime-bus.service.js';
import {
  InMemoryPrismaStore,
  MOCK_ACCOUNTS,
  extractSetCookieValue,
} from './helpers/in-memory-prisma.js';

describe('M12 API Integration — Draw & Guess & 4-Color Cờ Cá Ngựa', () => {
  let app: INestApplication;
  let store: InMemoryPrismaStore;
  let realtimeBus: RealtimeEventsBus;

  beforeAll(async () => {
    store = new InMemoryPrismaStore();
    const envConfig = validateApiEnv({
      NODE_ENV: 'test',
      GUEST_JWT_SECRET: 'test-only-guest-secret-at-least-32-characters-long',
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
    realtimeBus = app.get(RealtimeEventsBus);
  });

  afterAll(async () => {
    await app.close();
  });

  it('blocks client calls to server-only reveal_hint/advance_phase and enforces hidden word isolation', async () => {
    const engine = new MatchEngineService();
    const initState = engine.createInitialState('draw-and-guess', { rounds: 1 }, 2, 'seed-dg');
    expect(() =>
      engine.validateAndApplyAction({
        gameKey: 'draw-and-guess',
        currentState: initState,
        currentStateVersion: 0,
        expectedStateVersion: 0,
        actorSideNo: 1,
        action: { type: 'reveal_hint' },
      }),
    ).toThrow(DomainException);

    expect(() =>
      engine.validateAndApplyAction({
        gameKey: 'draw-and-guess',
        currentState: initState,
        currentStateVersion: 0,
        expectedStateVersion: 0,
        actorSideNo: 1,
        action: { type: 'advance_phase' },
      }),
    ).toThrow(DomainException);

    const server = app.getHttpServer();
    const dgVer = store.gameVersions.find((g) => g.game.gameKey === 'draw-and-guess')!.id;

    const roomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Phòng Vẽ Đoán Từ',
        visibility: 'public',
        maxPlayers: 4,
        initialStages: [
          {
            name: 'Vẽ & Đoán Từ',
            gameVersionId: dgVer,
            participantFormat: 'free_for_all',
            durationSeconds: 900,
            maxAttempts: 1,
            gameConfig: { rounds: 1, drawDurationSeconds: 60 },
          },
        ],
      })
      .expect(201);

    const p2Join = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode: roomRes.body.data.roomCode, displayName: 'Khách Đoán' })
      .expect(200);
    const p2Cookie = extractSetCookieValue(p2Join.headers);
    await request(server)
      .post(`/api/v1/rooms/${roomRes.body.data.id}/ready`)
      .set('Cookie', p2Cookie)
      .send({ ready: true })
      .expect(200);

    const stageId: string = (
      await request(server)
        .get(`/api/v1/rooms/${roomRes.body.data.id}/snapshot`)
        .set('Authorization', 'Bearer host-token')
        .expect(200)
    ).body.data.tournament.stages[0].id;

    await request(server)
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({ countdownSeconds: 0 })
      .expect(200);

    const drawerMatches = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const guesserMatches = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Cookie', p2Cookie)
      .expect(200);

    const match = drawerMatches.body.data[0];
    expect(match.myPrivateState.wordChoices).toHaveLength(3);
    expect(guesserMatches.body.data[0].myPrivateState.wordChoices).toBeUndefined();

    // Custom word submission is strictly rejected
    const customReject = await request(server)
      .post(`/api/v1/matches/${match.matchId}/actions`)
      .set('Authorization', 'Bearer host-token')
      .send({
        idempotencyKey: crypto.randomUUID(),
        expectedStateVersion: match.stateVersion,
        action: { type: 'choose_custom_word', word: 'dưa hấu', difficulty: 'hard' },
      })
      .expect(422);
    expect(customReject.body.error.code).toBe('MATCH_ACTION_INVALID');

    // Drawer picks the curated Hard Ca dao / Thành ngữ option (150đ)
    const chosenWord: string = match.myPrivateState.wordChoices[2].word;
    const chosenNorm = normalizeVietnameseGuess(chosenWord);
    const closeGuess = chosenNorm.slice(0, -1);

    const startDraw = await request(server)
      .post(`/api/v1/matches/${match.matchId}/actions`)
      .set('Authorization', 'Bearer host-token')
      .send({
        idempotencyKey: crypto.randomUUID(),
        expectedStateVersion: match.stateVersion,
        action: { type: 'choose_word', choiceIndex: 2 },
      })
      .expect(200);

    expect(JSON.stringify(startDraw.body.data.publicState)).not.toContain(chosenWord);

    // Ephemeral RAM canvas buffer appends and clears without disk writes
    realtimeBus.appendDrawCommand(match.matchId, 0, {
      kind: 'stroke',
      color: '#ef4444',
      size: 6,
      tool: 'brush',
      points: [
        [100, 100],
        [200, 200],
      ],
    });
    expect(realtimeBus.getDrawCanvas(match.matchId).commands).toHaveLength(1);
    realtimeBus.appendDrawCommand(match.matchId, 0, { kind: 'undo' });
    expect(realtimeBus.getDrawCanvas(match.matchId).commands).toHaveLength(0);

    // Guesser sends a close guess -> NOT in publicChat, private notice is 'close'
    const closeRes = await request(server)
      .post(`/api/v1/matches/${match.matchId}/actions`)
      .set('Cookie', p2Cookie)
      .send({
        idempotencyKey: crypto.randomUUID(),
        expectedStateVersion: startDraw.body.data.stateVersion,
        action: { type: 'submit_guess', text: closeGuess },
      })
      .expect(200);

    expect(JSON.stringify(closeRes.body.data.publicState.publicChat)).not.toContain(closeGuess);
    expect(closeRes.body.data.myPrivateState.privateNotice.kind).toBe('close');

    // Guesser answers correctly without diacritics -> drawer earns 150đ & turnHistory recorded
    const exactRes = await request(server)
      .post(`/api/v1/matches/${match.matchId}/actions`)
      .set('Cookie', p2Cookie)
      .send({
        idempotencyKey: crypto.randomUUID(),
        expectedStateVersion: closeRes.body.data.stateVersion,
        action: { type: 'submit_guess', text: chosenNorm },
      })
      .expect(200);

    expect(exactRes.body.data.publicState.phase).toBe('round_reveal');
    expect(exactRes.body.data.publicState.revealedAnswer).toBe(chosenWord);
    expect(exactRes.body.data.publicState.drawerAwardedPoints).toBe(150);
    expect(exactRes.body.data.publicState.turnHistory).toHaveLength(1);
    expect(exactRes.body.data.publicState.turnHistory[0].pointsBySide['1']).toBe(150);
    expect(exactRes.body.data.publicState.turnHistory[0].pointsBySide['2']).toBeGreaterThan(0);
  });
});
