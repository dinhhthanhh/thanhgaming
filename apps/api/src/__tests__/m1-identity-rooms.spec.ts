import 'reflect-metadata';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureNestApp } from '../bootstrap.js';
import { DomainException } from '../common/errors/domain.exception.js';
import { API_ENV_CONFIG, validateApiEnv } from '../config/env.config.js';
import { PrismaService } from '../database/prisma.module.js';
import { TokenService } from '../modules/auth/token.service.js';
import {
  InMemoryPrismaStore,
  MOCK_ACCOUNTS,
  extractSetCookieValue,
} from './helpers/in-memory-prisma.js';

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
    expect(elimGames.body.data).toHaveLength(2);
    expect(elimGames.body.data.map((g: { gameKey: string }) => g.gameKey)).toEqual([
      'sliding-puzzle',
      'pikachu-matching',
    ]);

    const h2hGames = await request(server).get('/api/v1/games?playMode=head_to_head').expect(200);
    expect(h2hGames.body.data).toHaveLength(5);
    expect(h2hGames.body.data.map((g: { gameKey: string }) => g.gameKey)).toEqual([
      'caro',
      'co-ca-ngua',
      'draw-and-guess',
      'uno',
      'exploding-kittens',
    ]);

    const scoreGames = await request(server).get('/api/v1/games?playMode=score_attack').expect(200);
    expect(scoreGames.body.data).toHaveLength(2);
    expect(scoreGames.body.data.map((g: { gameKey: string }) => g.gameKey)).toEqual([
      'flappy-bird',
      'block-blast',
    ]);
  });

  it('enforces Mode-first creation, Argon2id room password, HttpOnly Guest cookies, capacity limits, RBAC & audit logs', async () => {
    const server = app.getHttpServer();

    // Unauthenticated quick room creation succeeds, assigns UserXXXX, and grants Owner via HttpOnly Guest cookie!
    const quickGuestRoomRes = await request(server)
      .post('/api/v1/rooms')
      .send({ playMode: 'head_to_head', name: 'Bàn Cờ Caro Nhanh', maxPlayers: 2 })
      .expect(201);
    expect(quickGuestRoomRes.body.data.viewerRole).toBe('owner');
    const quickHostCookie = extractSetCookieValue(quickGuestRoomRes.headers);
    const quickHostMe = await request(server)
      .get('/api/v1/me')
      .set('Cookie', quickHostCookie)
      .expect(200);
    expect(quickHostMe.body.data.isGuest).toBe(true);
    expect(quickHostMe.body.data.displayName).toMatch(/^User\d{4}$/);
    // Guest rooms do not write persistent audit logs
    expect(store.auditLogs).toHaveLength(0);

    const missingModeCreate = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({ name: 'Phòng thiếu playMode' })
      .expect(400);
    expect(missingModeCreate.body.error.code).toBe('PLAY_MODE_REQUIRED');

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

    const wrongPassRes = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, password: 'Wrong', displayName: 'Khách An' })
      .expect(403);
    expect(wrongPassRes.body.error.code).toBe('ROOM_PASSWORD_INVALID');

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

    const guestMeRes = await request(server)
      .get('/api/v1/me')
      .set('Cookie', guestCookie)
      .expect(200);
    expect(guestMeRes.body.data.isGuest).toBe(true);
    expect(guestMeRes.body.data.displayName).toBe('Khách An');

    const guestHostRoomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Cookie', guestCookie)
      .send({
        playMode: 'score_attack',
        name: 'Phòng Guest Chủ Phòng',
        hostDisplayName: 'An Chủ Bàn',
      })
      .expect(201);
    expect(guestHostRoomRes.body.data.viewerRole).toBe('owner');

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

    await request(server).get(`/api/v1/rooms/${roomId}`).expect(404);

    const promoteGuestRes = await request(server)
      .patch(`/api/v1/rooms/${roomId}/members/${guestPlayerId}/role`)
      .set('Authorization', 'Bearer host-token')
      .send({ role: 'co_host' })
      .expect(403);
    expect(promoteGuestRes.body.error.code).toBe('ROLE_FORBIDDEN');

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

    await request(server)
      .post('/api/v1/rooms/join')
      .set('Cookie', guestCookie)
      .send({ roomCode, password: 'RoomPass99', asSpectator: true })
      .expect(200);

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

    const closeRes = await request(server)
      .post(`/api/v1/rooms/${roomId}/close`)
      .set('Authorization', 'Bearer host-token')
      .send({ reason: 'Giải kết thúc' })
      .expect(200);
    expect(closeRes.body.data.status).toBe('cancelled');

    expect(store.auditLogs.map((l) => l.action)).toEqual([
      'ROOM_CREATED',
      'ROOM_MEMBER_ROLE_UPDATED',
      'ROOM_MEMBER_KICKED',
      'ROOM_MEMBER_BANNED',
      'ROOM_CLOSED',
    ]);

    await request(server).delete('/api/v1/sessions/current').set('Cookie', guestCookie).expect(200);

    await request(server).get('/api/v1/me').set('Cookie', guestCookie).expect(401);
  });
});
