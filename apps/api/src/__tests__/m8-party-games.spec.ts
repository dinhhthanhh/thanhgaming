import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureNestApp } from '../bootstrap.js';
import { DomainException } from '../common/errors/domain.exception.js';
import { API_ENV_CONFIG, validateApiEnv } from '../config/env.config.js';
import { PrismaService } from '../database/prisma.module.js';
import { TokenService } from '../modules/auth/token.service.js';
import { MatchEngineService } from '../modules/engines/match-engine.service.js';
import { TournamentsService } from '../modules/tournaments/tournaments.service.js';
import {
  InMemoryPrismaStore,
  MOCK_ACCOUNTS,
  extractSetCookieValue,
} from './helpers/in-memory-prisma.js';

describe('M8 MatchEngine — UNO & Mèo Nổ hidden state integration', () => {
  const engine = new MatchEngineService();

  it('UNO: public state hides hands; private view shows only own hand; actions apply', () => {
    const state = engine.createInitialState('uno', {}, 3, 'seed-a');
    const pub = engine.projectPublicState('uno', state)!;
    expect(JSON.stringify(pub)).not.toContain('"hands"');
    expect(JSON.stringify(pub)).not.toContain('"drawPile":[');
    const priv = engine.projectPrivateView('uno', state, 2) as { myHand: unknown[] };
    expect(priv.myHand).toHaveLength(7);
    expect(engine.projectPrivateView('uno', state, null)).toBeNull();

    const bot = engine.computeBotAction('uno', state, 1)!;
    expect(bot).not.toBeNull();
    const res = engine.validateAndApplyAction({
      gameKey: 'uno',
      currentState: state,
      currentStateVersion: 0,
      expectedStateVersion: 0,
      actorSideNo: 1,
      action: bot,
    });
    expect(res.nextStateVersion).toBe(1);
  });

  it('Exploding Kittens: hides deck, rejects out-of-turn draw, timeout resolves', () => {
    const state = engine.createInitialState('exploding-kittens', {}, 3, 'seed-b');
    const pub = engine.projectPublicState('exploding-kittens', state)!;
    expect(JSON.stringify(pub)).not.toContain('"drawPile":[');
    expect(() =>
      engine.validateAndApplyAction({
        gameKey: 'exploding-kittens',
        currentState: state,
        currentStateVersion: 0,
        expectedStateVersion: 0,
        actorSideNo: 2,
        action: { type: 'draw_card' },
      }),
    ).toThrow();
    const t = engine.computeTimeoutAction('exploding-kittens', state, 1, 1);
    expect(t?.kind).toBe('auto_action');
  });
});

describe('M8 HTTP E2E — Hidden-State Isolation (UNO & Mèo Nổ) & Bot Turns', () => {
  let app: INestApplication;
  let store: InMemoryPrismaStore;
  let tournamentsService: TournamentsService;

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

    tournamentsService = moduleRef.get(TournamentsService);
    app = moduleRef.createNestApplication({ bodyParser: false });
    configureNestApp(app, envConfig);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('isolates UNO hands across players and hides private state from spectators via REST', async () => {
    const server = app.getHttpServer();
    const unoVersion = store.gameVersions.find((g) => g.game.gameKey === 'uno')!;

    const createRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn UNO 3 Ghế',
        visibility: 'public',
        maxPlayers: 3,
        allowSpectators: true,
        initialStages: [
          {
            name: 'Ván UNO',
            gameVersionId: unoVersion.id,
            participantFormat: 'free_for_all',
            durationSeconds: 900,
            maxAttempts: 1,
            gameConfig: { initialHandSize: 7, allowDrawStacking: true },
          },
        ],
      })
      .expect(201);

    const roomId = createRes.body.data.id as string;
    const roomCode = createRes.body.data.roomCode as string;

    const g2Join = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Khách 2' })
      .expect(200);
    const g2Cookie = extractSetCookieValue(g2Join.headers);
    await request(server)
      .post(`/api/v1/rooms/${roomId}/ready`)
      .set('Cookie', g2Cookie)
      .send({ ready: true })
      .expect(200);

    const g3Join = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Khách 3' })
      .expect(200);
    await request(server)
      .post(`/api/v1/rooms/${roomId}/ready`)
      .set('Cookie', extractSetCookieValue(g3Join.headers))
      .send({ ready: true })
      .expect(200);

    const specJoin = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Khán Giả 4', asSpectator: true })
      .expect(200);
    const specCookie = extractSetCookieValue(specJoin.headers);

    const snap = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const stageId = snap.body.data.tournament.stages[0].id as string;

    await request(server)
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({ countdownSeconds: 0 })
      .expect(200);

    const hostView = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const g2View = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Cookie', g2Cookie)
      .expect(200);
    const specView = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Cookie', specCookie)
      .expect(200);

    for (const res of [hostView, g2View, specView]) {
      const pubJson = JSON.stringify(res.body.data[0].publicState);
      expect(pubJson).not.toContain('"hands"');
      expect(pubJson).not.toContain('"drawPile":[');
    }

    const hostHand = hostView.body.data[0].myPrivateState.myHand as { id: string }[];
    const g2Hand = g2View.body.data[0].myPrivateState.myHand as { id: string }[];
    expect(hostHand).toHaveLength(7);
    expect(g2Hand).toHaveLength(7);
    const hostIds = new Set(hostHand.map((c) => c.id));
    expect(g2Hand.some((c) => hostIds.has(c.id))).toBe(false);
    expect(specView.body.data[0].myPrivateState).toBeNull();

    await request(server)
      .post(`/api/v1/rooms/${roomId}/close`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(200);
  });

  it('hides Exploding Kittens deck and lets bots react cleanly (including pending_nope)', async () => {
    const server = app.getHttpServer();
    const ekVersion = store.gameVersions.find((g) => g.game.gameKey === 'exploding-kittens')!;

    const createRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn Mèo Nổ Với Bot',
        visibility: 'public',
        maxPlayers: 3,
        initialStages: [
          {
            name: 'Ván Mèo Nổ',
            gameVersionId: ekVersion.id,
            participantFormat: 'free_for_all',
            durationSeconds: 900,
            maxAttempts: 1,
            gameConfig: { enableNopeCards: false },
          },
        ],
      })
      .expect(201);

    const roomId = createRes.body.data.id as string;
    await request(server)
      .post(`/api/v1/rooms/${roomId}/bots`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(201);
    await request(server)
      .post(`/api/v1/rooms/${roomId}/bots`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(201);

    const snap = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const stageId = snap.body.data.tournament.stages[0].id as string;

    await request(server)
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({ countdownSeconds: 0 })
      .expect(200);

    const hostView = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const pubJson = JSON.stringify(hostView.body.data[0].publicState);
    expect(pubJson).not.toContain('"drawPile":[');
    expect(pubJson).not.toContain('"hands"');

    // Host draws card -> if it happened to be a bomb, insert it back to pass turn to Bot 1
    const match = hostView.body.data[0];
    const drawRes = await request(server)
      .post(`/api/v1/matches/${match.matchId}/actions`)
      .set('Authorization', 'Bearer host-token')
      .send({
        idempotencyKey: '11111111-1111-4111-8111-111111111111',
        expectedStateVersion: match.stateVersion,
        action: { type: 'draw_card' },
      })
      .expect(200);

    if (drawRes.body.data.publicState.phase === 'awaiting_defuse_insert') {
      await request(server)
        .post(`/api/v1/matches/${match.matchId}/actions`)
        .set('Authorization', 'Bearer host-token')
        .send({
          idempotencyKey: '22222222-2222-4222-8222-222222222222',
          expectedStateVersion: drawRes.body.data.stateVersion,
          action: { type: 'insert_exploding_kitten', insertIndex: 0 },
        })
        .expect(200);
    }

    const moved = await tournamentsService.processPendingBotTurns();
    expect(moved).toBeGreaterThanOrEqual(1);

    await request(server)
      .post(`/api/v1/rooms/${roomId}/close`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(200);
  });

  it('lets non-active Exploding Kittens bots react during pending_nope', async () => {
    const server = app.getHttpServer();
    const ekVersion = store.gameVersions.find((g) => g.game.gameKey === 'exploding-kittens')!;

    const createRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn Mèo Nổ Nope Bot',
        visibility: 'public',
        maxPlayers: 2,
        initialStages: [
          {
            name: 'Ván Mèo Nổ Nope',
            gameVersionId: ekVersion.id,
            participantFormat: 'free_for_all',
            durationSeconds: 900,
            maxAttempts: 1,
            gameConfig: { enableNopeCards: true },
          },
        ],
      })
      .expect(201);

    const roomId = createRes.body.data.id as string;
    await request(server)
      .post(`/api/v1/rooms/${roomId}/bots`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(201);

    const snap = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const stageId = snap.body.data.tournament.stages[0].id as string;

    await request(server)
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({ countdownSeconds: 0 })
      .expect(200);

    const hostView = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const match = hostView.body.data[0];

    // Seed an active skip card into host hand so test deterministically triggers pending_nope
    const sess = Array.from(store.sessions.values()).find((s) => s.matchId === match.matchId)!;
    const authState = sess.authoritativeState as {
      hands: Record<string, { id: string; kind: string }[]>;
    };
    const skipCard = { id: 'test-skip-1', kind: 'skip' };
    authState.hands['1'] = [...(authState.hands['1'] ?? []), skipCard];

    const playRes = await request(server)
      .post(`/api/v1/matches/${match.matchId}/actions`)
      .set('Authorization', 'Bearer host-token')
      .send({
        idempotencyKey: '33333333-3333-4333-8333-333333333333',
        expectedStateVersion: match.stateVersion,
        action: { type: 'play_card', cardId: skipCard.id },
      })
      .expect(200);
    expect(playRes.body.data.publicState.phase).toBe('pending_nope');

    // Clients are FORBIDDEN from calling server-only resolve_pending_action to bypass the 3s Nope window
    const bypassRes = await request(server)
      .post(`/api/v1/matches/${match.matchId}/actions`)
      .set('Authorization', 'Bearer host-token')
      .send({
        idempotencyKey: '44444444-4444-4444-8444-444444444444',
        expectedStateVersion: playRes.body.data.stateVersion,
        action: { type: 'resolve_pending_action' },
      })
      .expect(403);
    expect(bypassRes.body.error.code).toBe('ROLE_FORBIDDEN');

    // Non-active Bot 2 responds automatically via processPendingBotTurns!
    const moved = await tournamentsService.processPendingBotTurns();
    expect(moved).toBeGreaterThanOrEqual(1);
    const afterBot = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    expect(afterBot.body.data[0].stateVersion).toBeGreaterThan(playRes.body.data.stateVersion);
  });
});
