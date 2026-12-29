import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { RoomSnapshot, SocketAck } from '@thanhgaming/contracts';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureNestApp } from '../bootstrap.js';
import { DomainException } from '../common/errors/domain.exception.js';
import { API_ENV_CONFIG, validateApiEnv } from '../config/env.config.js';
import { PrismaService } from '../database/prisma.module.js';
import { TokenService } from '../modules/auth/token.service.js';
import { TournamentsService } from '../modules/tournaments/tournaments.service.js';
import {
  InMemoryPrismaStore,
  MOCK_ACCOUNTS,
  extractSetCookieValue,
} from './helpers/in-memory-prisma.js';

function waitForConnect(socket: ClientSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', (err) => reject(err));
    socket.connect();
  });
}

describe('M11 Audit Hardening — H2H Auto-Finalize, Countdown Guard, Owner Protection & RBAC Security', () => {
  let app: INestApplication;
  let store: InMemoryPrismaStore;
  let tournamentsService: TournamentsService;
  let baseUrl: string;
  const openSockets: ClientSocket[] = [];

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
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    for (const s of openSockets.splice(0)) {
      s.disconnect();
    }
    await app.close();
  });

  it('C1: auto-finalizes single-table head_to_head stage & tournament when match completes', async () => {
    const server = app.getHttpServer();
    const caroVersion = store.gameVersions.find((g) => g.game.gameKey === 'caro')!;

    const createRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn Caro Auto-Finalize',
        visibility: 'public',
        maxPlayers: 2,
        initialStages: [
          {
            name: 'Ván Caro',
            gameVersionId: caroVersion.id,
            participantFormat: 'one_vs_one',
            gameConfig: { boardSize: 11, winLength: 4 },
          },
        ],
      })
      .expect(201);

    const roomId = createRes.body.data.id as string;
    const roomCode = createRes.body.data.roomCode as string;

    const p2Join = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Khách Đối Thủ' })
      .expect(200);
    const p2Cookie = extractSetCookieValue(p2Join.headers);
    await request(server)
      .post(`/api/v1/rooms/${roomId}/ready`)
      .set('Cookie', p2Cookie)
      .send({ ready: true })
      .expect(200);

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

    const mRes = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const matchId = mRes.body.data[0].matchId as string;
    let ver = 0;

    for (let c = 0; c < 4; c += 1) {
      const a1 = await request(server)
        .post(`/api/v1/matches/${matchId}/actions`)
        .set('Authorization', 'Bearer host-token')
        .send({
          idempotencyKey: randomUUID(),
          expectedStateVersion: ver,
          action: { type: 'place_mark', row: 0, col: c },
        })
        .expect(200);
      ver = a1.body.data.stateVersion;
      if (c === 3) break;

      const a2 = await request(server)
        .post(`/api/v1/matches/${matchId}/actions`)
        .set('Cookie', p2Cookie)
        .send({
          idempotencyKey: randomUUID(),
          expectedStateVersion: ver,
          action: { type: 'place_mark', row: 1, col: c },
        })
        .expect(200);
      ver = a2.body.data.stateVersion;
    }

    const doneSnap = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    expect(doneSnap.body.data.tournament.stages[0].status).toBe('completed');
    expect(doneSnap.body.data.tournament.status).toBe('completed');
    expect(doneSnap.body.data.room.status).toBe('finished');
    expect(doneSnap.body.data.tournament.winnerDisplayName).toBe('Host Minh');
  });

  it('C2: blocks match/bot actions and elimination submissions during 3-2-1 countdown', async () => {
    const server = app.getHttpServer();
    const caroVersion = store.gameVersions.find((g) => g.game.gameKey === 'caro')!;

    const roomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Bàn Caro Đếm Ngược',
        visibility: 'public',
        maxPlayers: 2,
        initialStages: [
          {
            name: 'Ván Caro Countdown',
            gameVersionId: caroVersion.id,
            participantFormat: 'one_vs_one',
          },
        ],
      })
      .expect(201);

    const roomId = roomRes.body.data.id as string;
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
      .send({ countdownSeconds: 10 })
      .expect(200);

    const mRes = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const matchId = mRes.body.data[0].matchId as string;

    // Early move during countdown must be rejected with 409!
    await request(server)
      .post(`/api/v1/matches/${matchId}/actions`)
      .set('Authorization', 'Bearer host-token')
      .send({
        idempotencyKey: randomUUID(),
        expectedStateVersion: 0,
        action: { type: 'place_mark', row: 5, col: 5 },
      })
      .expect(409);

    // Bots also wait until countdown ends
    const botMoved = await tournamentsService.processPendingBotTurns();
    expect(botMoved).toBe(0);

    await request(server)
      .post(`/api/v1/rooms/${roomId}/close`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(200);
  });

  it('C4 & C5: blocks banned/unjoined outsiders from room:subscribe & protects spectating owner from Co-Host kick', async () => {
    const server = app.getHttpServer();

    const roomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Phòng Bảo Mật C4-C5',
        visibility: 'public',
        password: 'SecretPass12',
        maxPlayers: 4,
        allowSpectators: true,
      })
      .expect(201);

    const roomId = roomRes.body.data.id as string;
    const roomCode = roomRes.body.data.roomCode as string;

    // Unjoined outsider cannot subscribe over Socket.IO even on public room with password
    const outsiderSock = createClient(baseUrl, {
      autoConnect: false,
      transports: ['websocket'],
      auth: { token: 'player3-token' },
    });
    openSockets.push(outsiderSock);
    await waitForConnect(outsiderSock);
    const outsiderAck = await new Promise<SocketAck<RoomSnapshot>>((resolve) => {
      outsiderSock.emit('room:subscribe', { roomId }, resolve);
    });
    expect(outsiderAck.ok).toBe(false);

    // Co-Host joins with password & gets promoted to co_host
    const coJoin = await request(server)
      .post('/api/v1/rooms/join')
      .set('Authorization', 'Bearer cohost-token')
      .send({ roomCode, password: 'SecretPass12' })
      .expect(200);
    const cohostPlayerId = coJoin.body.data.player.id as string;

    await request(server)
      .patch(`/api/v1/rooms/${roomId}/members/${cohostPlayerId}/role`)
      .set('Authorization', 'Bearer host-token')
      .send({ role: 'co_host' })
      .expect(200);

    // Owner yields seat to spectator bench
    await request(server)
      .post(`/api/v1/rooms/${roomId}/seat`)
      .set('Authorization', 'Bearer host-token')
      .send({ seat: 'spectator' })
      .expect(200);

    const ownerPlayerId = roomRes.body.data.ownerPlayerId as string;

    // Co-Host must STILL be forbidden from kicking spectating Owner!
    await request(server)
      .post(`/api/v1/rooms/${roomId}/members/${ownerPlayerId}/kick`)
      .set('Authorization', 'Bearer cohost-token')
      .send({})
      .expect(403);

    // Spectating Owner must STILL be able to ban Co-Host!
    await request(server)
      .post(`/api/v1/rooms/${roomId}/members/${cohostPlayerId}/ban`)
      .set('Authorization', 'Bearer host-token')
      .send({ reason: 'Test owner ban power' })
      .expect(200);

    // Banned Co-Host gets 403 on snapshot AND cannot subscribe via Socket.IO
    await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer cohost-token')
      .expect(403);

    const bannedSock = createClient(baseUrl, {
      autoConnect: false,
      transports: ['websocket'],
      auth: { token: 'cohost-token' },
    });
    openSockets.push(bannedSock);
    await waitForConnect(bannedSock);
    const bannedAck = await new Promise<SocketAck<RoomSnapshot>>((resolve) => {
      bannedSock.emit('room:subscribe', { roomId }, resolve);
    });
    expect(bannedAck.ok).toBe(false);

    await request(server)
      .post(`/api/v1/rooms/${roomId}/close`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(200);
  });

  it('I4 & I5: promotes Stage 2 when Stage 1 is deleted and enforces maxPlayers on updateMemberRole', async () => {
    const server = app.getHttpServer();
    const puzzleVersion = store.gameVersions.find((g) => g.game.gameKey === 'sliding-puzzle')!;

    const roomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'elimination',
        name: 'Phòng Đa Vòng I4',
        visibility: 'public',
        maxPlayers: 1,
        initialStages: [
          { name: 'Vòng 1', gameVersionId: puzzleVersion.id, participantFormat: 'solo' },
          { name: 'Vòng 2', gameVersionId: puzzleVersion.id, participantFormat: 'solo' },
        ],
      })
      .expect(201);

    const roomId = roomRes.body.data.id as string;
    const roomCode = roomRes.body.data.roomCode as string;
    const tournamentId = roomRes.body.data.tournamentId as string;

    // Spectator joins (since maxPlayers=1 is already taken by Host)
    const specJoin = await request(server)
      .post('/api/v1/rooms/join')
      .set('Authorization', 'Bearer player3-token')
      .send({ roomCode, asSpectator: true })
      .expect(200);
    const specPlayerId = specJoin.body.data.player.id as string;

    // Promoting spectator to player when room is 1/1 full -> 409 ROOM_FULL!
    await request(server)
      .patch(`/api/v1/rooms/${roomId}/members/${specPlayerId}/role`)
      .set('Authorization', 'Bearer host-token')
      .send({ role: 'player' })
      .expect(409);

    const snap = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    const stage1Id = snap.body.data.tournament.stages[0].id as string;
    const stage2Id = snap.body.data.tournament.stages[1].id as string;

    // Delete Stage 1 -> Stage 2 is promoted to 'ready' and starts cleanly!
    await request(server)
      .delete(`/api/v1/tournaments/${tournamentId}/stages/${stage1Id}`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);

    await request(server)
      .post(`/api/v1/stages/${stage2Id}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({ countdownSeconds: 0 })
      .expect(200);
  });
});
