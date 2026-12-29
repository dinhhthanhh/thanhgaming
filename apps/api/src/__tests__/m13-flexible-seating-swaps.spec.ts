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
import {
  InMemoryPrismaStore,
  MOCK_ACCOUNTS,
  extractSetCookieValue,
} from './helpers/in-memory-prisma.js';

describe('M13 API Integration — Ceiling-Only Seating, Ready-Only Start & Consent Seat Swaps', () => {
  let app: INestApplication;
  let store: InMemoryPrismaStore;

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
  });

  afterAll(async () => {
    await app.close();
  });

  it('derives game ceiling without maxPlayers, auto-benches 5th Cá Ngựa joiner as spectator, and starts strictly with ready players', async () => {
    const server = app.getHttpServer();
    const caNguaVer = store.gameVersions.find((g) => g.game.gameKey === 'co-ca-ngua')!.id;
    const drawVer = store.gameVersions.find((g) => g.game.gameKey === 'draw-and-guess')!.id;

    // 1. Create Vẽ & Đoán Từ without maxPlayers -> auto ceiling 10
    const dgRoomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Vẽ Không Cần Đăng Ký Trước',
        visibility: 'public',
        initialStages: [
          {
            name: 'Vẽ & Đoán Từ',
            gameVersionId: drawVer,
            participantFormat: 'free_for_all',
            durationSeconds: 900,
            maxAttempts: 1,
            gameConfig: { rounds: 1, drawDurationSeconds: 60 },
          },
        ],
      })
      .expect(201);
    expect(dgRoomRes.body.data.maxPlayers).toBe(10);

    // 1b. Host cannot open a second active room without closing or replacing the first (409 ROOM_HOST_LIMIT_EXCEEDED)
    const duplicateRoomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Phòng Trùng Bị Chặn',
        visibility: 'public',
        initialStages: [
          {
            name: 'Cờ Cá Ngựa',
            gameVersionId: caNguaVer,
            participantFormat: 'free_for_all',
            durationSeconds: 900,
            maxAttempts: 1,
            gameConfig: { horsesPerPlayer: 4 },
          },
        ],
      })
      .expect(409);
    expect(duplicateRoomRes.body.error.code).toBe('ROOM_HOST_LIMIT_EXCEEDED');
    expect(duplicateRoomRes.body.error.details.existingRoomId).toBe(dgRoomRes.body.data.id);

    // GET /rooms/my-active returns the host's open room
    const myActiveBefore = await request(server)
      .get('/api/v1/rooms/my-active')
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    expect(myActiveBefore.body.data.id).toBe(dgRoomRes.body.data.id);

    // Explicit replaceExisting: true closes the old room and opens the new one atomically
    const roomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Cá Ngựa Trần 4 Ghế',
        visibility: 'public',
        replaceExisting: true,
        initialStages: [
          {
            name: 'Cờ Cá Ngựa',
            gameVersionId: caNguaVer,
            participantFormat: 'free_for_all',
            durationSeconds: 900,
            maxAttempts: 1,
            gameConfig: { horsesPerPlayer: 4 },
          },
        ],
      })
      .expect(201);

    const publicAfterReplace = await request(server).get('/api/v1/rooms/public').expect(200);
    expect(publicAfterReplace.body.data).toHaveLength(1);
    expect(publicAfterReplace.body.data[0].id).toBe(roomRes.body.data.id);
    expect(publicAfterReplace.body.data[0].ownerPlayerId).toBe(roomRes.body.data.ownerPlayerId);

    const roomId: string = roomRes.body.data.id;
    const roomCode: string = roomRes.body.data.roomCode;
    expect(roomRes.body.data.maxPlayers).toBe(4);
    expect(roomRes.body.data.allowSpectators).toBe(true);

    // Join 3 more players -> 4/4 seated
    const p2 = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Ngựa 2' })
      .expect(200);
    const p2Cookie = extractSetCookieValue(p2.headers);

    const p3 = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Ngựa 3' })
      .expect(200);
    const p3Cookie = extractSetCookieValue(p3.headers);

    const p4 = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Ngựa 4' })
      .expect(200);
    const p4Cookie = extractSetCookieValue(p4.headers);

    // 5th player automatically sits in Spectator bench
    const p5 = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Khán Giả 5' })
      .expect(200);
    expect(p5.body.data.autoSeatedAsSpectator).toBe(true);
    expect(p5.body.data.membership.role).toBe('spectator');
    expect(p5.body.data.room.activePlayers).toBe(4);
    const p5Cookie = extractSetCookieValue(p5.headers);
    const p2Id: string = p2.body.data.player.id;
    const p3Id: string = p3.body.data.player.id;
    const p5Id: string = p5.body.data.player.id;

    // 2b. Public rooms endpoint exposes seated playerNames & spectator count/names
    const publicWithSpectator = await request(server).get('/api/v1/rooms/public').expect(200);
    const listedRoom = publicWithSpectator.body.data.find((r: { id: string }) => r.id === roomId);
    expect(listedRoom).toBeDefined();
    expect(listedRoom.playerNames).toEqual(expect.arrayContaining(['Ngựa 2', 'Ngựa 3', 'Ngựa 4']));
    expect(listedRoom.playerNames).toHaveLength(4);
    expect(listedRoom.spectatorCount).toBe(1);
    expect(listedRoom.spectatorNames).toEqual(['Khán Giả 5']);

    // 3. Stage start fails if only Owner is ready (1/4 ready < minPlayers 2)
    const snapBefore = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const stageId: string = snapBefore.body.data.tournament.stages[0].id;

    const tooFewReady = await request(server)
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({ countdownSeconds: 0 })
      .expect(422);
    expect(tooFewReady.body.error.code).toBe('PLAYER_COUNT_OUT_OF_RANGE');

    // 4. Consent-based seat swap: p5 (spectator) asks to swap with p2 (player)
    const swapReq = await request(server)
      .post(`/api/v1/rooms/${roomId}/seat-requests`)
      .set('Cookie', p5Cookie)
      .send({ targetPlayerId: p2Id, kind: 'swap_seat' })
      .expect(201);
    const swapReqId: string = swapReq.body.data.id;

    const snapWithReq = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Cookie', p2Cookie)
      .expect(200);
    expect(snapWithReq.body.data.pendingSeatRequests).toHaveLength(1);
    expect(snapWithReq.body.data.pendingSeatRequests[0].id).toBe(swapReqId);

    // Non-target (p3) cannot accept or decline p2's request
    await request(server)
      .post(`/api/v1/rooms/${roomId}/seat-requests/${swapReqId}/respond`)
      .set('Cookie', p3Cookie)
      .send({ decision: 'accept' })
      .expect(403);

    // Target (p2) declines -> roles unchanged, request cleared
    await request(server)
      .post(`/api/v1/rooms/${roomId}/seat-requests/${swapReqId}/respond`)
      .set('Cookie', p2Cookie)
      .send({ decision: 'decline' })
      .expect(200);

    const afterDecline = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Cookie', p2Cookie)
      .expect(200);
    expect(afterDecline.body.data.pendingSeatRequests).toHaveLength(0);
    expect(
      afterDecline.body.data.members.find((m: { playerId: string }) => m.playerId === p2Id).role,
    ).toBe('player');
    expect(
      afterDecline.body.data.members.find((m: { playerId: string }) => m.playerId === p5Id).role,
    ).toBe('spectator');

    // Re-request swap and target (p2) accepts -> atomic swap!
    const swapReq2 = await request(server)
      .post(`/api/v1/rooms/${roomId}/seat-requests`)
      .set('Cookie', p5Cookie)
      .send({ targetPlayerId: p2Id, kind: 'swap_seat' })
      .expect(201);

    const acceptSwap = await request(server)
      .post(`/api/v1/rooms/${roomId}/seat-requests/${swapReq2.body.data.id}/respond`)
      .set('Cookie', p2Cookie)
      .send({ decision: 'accept' })
      .expect(200);
    expect(acceptSwap.body.data.updatedMembers).toHaveLength(2);

    const afterSwap = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Cookie', p5Cookie)
      .expect(200);
    expect(
      afterSwap.body.data.members.find((m: { playerId: string }) => m.playerId === p5Id).role,
    ).toBe('player');
    expect(
      afterSwap.body.data.members.find((m: { playerId: string }) => m.playerId === p2Id).role,
    ).toBe('spectator');

    // 5. Consent-based move_to_spectator: p2 asks p4 to move up to spectator -> p4 accepts
    const moveReq = await request(server)
      .post(`/api/v1/rooms/${roomId}/seat-requests`)
      .set('Cookie', p2Cookie)
      .send({ targetPlayerId: p4.body.data.player.id, kind: 'move_to_spectator' })
      .expect(201);

    await request(server)
      .post(`/api/v1/rooms/${roomId}/seat-requests/${moveReq.body.data.id}/respond`)
      .set('Cookie', p4Cookie)
      .send({ decision: 'accept' })
      .expect(200);

    // Voluntary sit back down by p2 -> p2 fills open 4th seat
    await request(server)
      .post(`/api/v1/rooms/${roomId}/seat`)
      .set('Cookie', p2Cookie)
      .send({ seat: 'player' })
      .expect(200);

    // 6. Now 4 seated (Host ready + p2, p3, p5 unready). Only p3 and p5 click Ready -> start runs with EXACTLY 3 sides!
    await request(server)
      .post(`/api/v1/rooms/${roomId}/ready`)
      .set('Cookie', p3Cookie)
      .send({ ready: true })
      .expect(200);
    await request(server)
      .post(`/api/v1/rooms/${roomId}/ready`)
      .set('Cookie', p5Cookie)
      .send({ ready: true })
      .expect(200);

    await request(server)
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({ countdownSeconds: 0 })
      .expect(200);

    const matches = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    expect(matches.body.data[0].sides).toHaveLength(3);

    // 7. Rematch resets non-owner human ready flags to false while keeping Owner ready
    await request(server)
      .post(`/api/v1/rooms/${roomId}/rematch`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);

    const afterRematch = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const ownerMember = afterRematch.body.data.members.find(
      (m: { role: string }) => m.role === 'owner',
    );
    const p3Member = afterRematch.body.data.members.find(
      (m: { playerId: string }) => m.playerId === p3Id,
    );
    const p5Member = afterRematch.body.data.members.find(
      (m: { playerId: string }) => m.playerId === p5Id,
    );
    expect(ownerMember.isReady).toBe(true);
    expect(p3Member.isReady).toBe(false);
    expect(p5Member.isReady).toBe(false);
  });
});
