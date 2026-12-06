import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { RoomMemberPublic, RoomSnapshot, SocketAck } from '@thanhgaming/contracts';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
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

function waitForConnect(socket: ClientSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', (err) => reject(err));
    socket.connect();
  });
}

describe('M2 Realtime Integration — Socket.IO Handshake, Presence, Ready & Snapshot', () => {
  let app: INestApplication;
  let baseUrl: string;
  const openSockets: ClientSocket[] = [];

  beforeEach(async () => {
    const store = new InMemoryPrismaStore();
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
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    for (const s of openSockets.splice(0)) {
      s.disconnect();
    }
    await app.close();
  });

  it('rejects unauthenticated sockets and syncs live presence, ready state & reconnect snapshots', async () => {
    const server = app.getHttpServer();

    // 1. Unauthenticated socket is rejected
    const unauthSocket = createClient(baseUrl, {
      autoConnect: false,
      transports: ['websocket'],
      reconnection: false,
    });
    openSockets.push(unauthSocket);
    await expect(waitForConnect(unauthSocket)).rejects.toThrow(/AUTH_REQUIRED/);

    // 2. Host creates room & Guest joins
    const createRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'elimination',
        name: 'Phòng Đấu Realtime M2',
        visibility: 'private',
      })
      .expect(201);
    const roomId: string = createRes.body.data.id;
    const roomCode: string = createRes.body.data.roomCode;

    const guestJoin = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Minh Nhanh Tay' })
      .expect(200);
    const guestCookie = extractSetCookieValue(guestJoin.headers);
    const guestPlayerId: string = guestJoin.body.data.player.id;

    // 3. Guest exchanges HttpOnly cookie for short-lived socket ticket
    const ticketRes = await request(server)
      .post('/api/v1/sessions/socket-token')
      .set('Cookie', guestCookie)
      .expect(200);
    const guestSocketTicket: string = ticketRes.body.data.token;

    // 4. Both Host and Guest connect via WebSocket and subscribe
    const hostSocket = createClient(baseUrl, {
      autoConnect: false,
      transports: ['websocket'],
      auth: { token: 'host-token' },
    });
    const guestSocket = createClient(baseUrl, {
      autoConnect: false,
      transports: ['websocket'],
      auth: { token: guestSocketTicket },
    });
    openSockets.push(hostSocket, guestSocket);

    await Promise.all([waitForConnect(hostSocket), waitForConnect(guestSocket)]);

    const hostSubAck = await new Promise<SocketAck<RoomSnapshot>>((resolve) => {
      hostSocket.emit('room:subscribe', { roomId }, resolve);
    });
    expect(hostSubAck.ok).toBe(true);

    const memberUpdatedOnHost = new Promise<RoomMemberPublic>((resolve) => {
      hostSocket.once('room:member:updated', resolve);
    });

    const guestSubAck = await new Promise<SocketAck<RoomSnapshot>>((resolve) => {
      guestSocket.emit('room:subscribe', { roomCode }, resolve);
    });
    expect(guestSubAck.ok).toBe(true);
    if (guestSubAck.ok) {
      expect(guestSubAck.data.onlinePlayerIds).toContain(guestPlayerId);
    }

    // 5. Guest toggles ready -> Host receives live room:member:updated
    const readyAck = await new Promise<SocketAck<RoomMemberPublic>>((resolve) => {
      guestSocket.emit('player:ready:set', { roomId, ready: true }, resolve);
    });
    expect(readyAck.ok).toBe(true);

    const pushedMember = await memberUpdatedOnHost;
    expect(pushedMember.playerId).toBe(guestPlayerId);
    expect(pushedMember.isReady).toBe(true);

    // 6. Heartbeat ping succeeds in memory
    const pingAck = await new Promise<SocketAck<{ serverNow: string }>>((resolve) => {
      guestSocket.emit('presence:ping', {}, resolve);
    });
    expect(pingAck.ok).toBe(true);

    // 7. HTTP snapshot recovery endpoint reflects both online presence & ready state
    const snapshotRes = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Cookie', guestCookie)
      .expect(200);
    expect(snapshotRes.body.data.onlinePlayerIds).toContain(guestPlayerId);
    const guestInSnapshot = snapshotRes.body.data.members.find(
      (m: RoomMemberPublic) => m.playerId === guestPlayerId,
    );
    expect(guestInSnapshot?.isReady).toBe(true);
  });
});
