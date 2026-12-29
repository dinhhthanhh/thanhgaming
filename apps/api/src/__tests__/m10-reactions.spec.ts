import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { RoomReactionEvent, RoomSnapshot, SocketAck } from '@thanhgaming/contracts';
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

describe('M10 Realtime Integration — room:reaction broadcast, membership check & rate limiting', () => {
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

  it('broadcasts valid reactions, rate-limits spam (max 3 per 6s), and blocks non-members', async () => {
    const server = app.getHttpServer();

    const createRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Phòng Biểu Cảm M10',
        visibility: 'private',
      })
      .expect(201);
    const roomId: string = createRes.body.data.id;
    const roomCode: string = createRes.body.data.roomCode;

    const guestJoin = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Bạn Vui Tính' })
      .expect(200);
    const guestCookie = extractSetCookieValue(guestJoin.headers);

    const ticketRes = await request(server)
      .post('/api/v1/sessions/socket-token')
      .set('Cookie', guestCookie)
      .expect(200);

    const hostSocket = createClient(baseUrl, {
      autoConnect: false,
      transports: ['websocket'],
      auth: { token: 'host-token' },
    });
    const guestSocket = createClient(baseUrl, {
      autoConnect: false,
      transports: ['websocket'],
      auth: { token: ticketRes.body.data.token },
    });
    const outsiderSocket = createClient(baseUrl, {
      autoConnect: false,
      transports: ['websocket'],
      auth: { token: 'player3-token' },
    });
    openSockets.push(hostSocket, guestSocket, outsiderSocket);

    await Promise.all([
      waitForConnect(hostSocket),
      waitForConnect(guestSocket),
      waitForConnect(outsiderSocket),
    ]);

    const hostSub = await new Promise<SocketAck<RoomSnapshot>>((resolve) => {
      hostSocket.emit('room:subscribe', { roomId }, resolve);
    });
    expect(hostSub.ok).toBe(true);

    const guestSub = await new Promise<SocketAck<RoomSnapshot>>((resolve) => {
      guestSocket.emit('room:subscribe', { roomId }, resolve);
    });
    expect(guestSub.ok).toBe(true);

    const receivedOnHost = new Promise<RoomReactionEvent>((resolve) => {
      hostSocket.once('room:reaction', resolve);
    });

    const r1 = await new Promise<SocketAck<RoomReactionEvent>>((resolve) => {
      guestSocket.emit('room:reaction', { roomId, code: 'fire' }, resolve);
    });
    expect(r1.ok).toBe(true);

    const evt = await receivedOnHost;
    expect(evt.code).toBe('fire');
    expect(evt.displayName).toBe('Bạn Vui Tính');
    expect(evt.roomId).toBe(roomId);

    // 2nd and 3rd succeed; 4th hits rate limit (3 per 6s)
    const r2 = await new Promise<SocketAck<RoomReactionEvent>>((resolve) => {
      guestSocket.emit('room:reaction', { roomId, code: 'laugh' }, resolve);
    });
    const r3 = await new Promise<SocketAck<RoomReactionEvent>>((resolve) => {
      guestSocket.emit('room:reaction', { roomId, code: 'gg' }, resolve);
    });
    const r4 = await new Promise<SocketAck<RoomReactionEvent>>((resolve) => {
      guestSocket.emit('room:reaction', { roomId, code: 'clap' }, resolve);
    });
    expect(r2.ok).toBe(true);
    expect(r3.ok).toBe(true);
    expect(r4.ok).toBe(false);
    if (!r4.ok) {
      expect(r4.error.code).toBe('RATE_LIMITED');
    }

    // Non-member socket cannot send reactions into private room
    const outsiderRes = await new Promise<SocketAck<RoomReactionEvent>>((resolve) => {
      outsiderSocket.emit('room:reaction', { roomId, code: 'fire' }, resolve);
    });
    expect(outsiderRes.ok).toBe(false);
  });
});
