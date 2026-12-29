import { randomUUID } from 'node:crypto';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BLOCK_BLAST_GRID_SIZE,
  applyBlockBlastPlacement,
  canPlaceBlockBlastPiece,
  createEmptyBlockBlastBoard,
  getBlockBlastTray,
} from '@thanhgaming/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureNestApp } from '../bootstrap.js';
import { DomainException } from '../common/errors/domain.exception.js';
import { API_ENV_CONFIG, validateApiEnv } from '../config/env.config.js';
import { PrismaService } from '../database/prisma.module.js';
import { TokenService } from '../modules/auth/token.service.js';
import { InMemoryPrismaStore, MOCK_ACCOUNTS } from './helpers/in-memory-prisma.js';

describe('M9 API Integration — Block Blast ScoreEngine Replay & Auto-Finalize', () => {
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

  it('lists flappy-bird and block-blast in score_attack catalog', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/games?playMode=score_attack')
      .expect(200);
    expect(res.body.data.map((g: { gameKey: string }) => g.gameKey)).toEqual([
      'flappy-bird',
      'block-blast',
    ]);
  });

  it('verifies valid Block Blast replay submission and auto-finalizes when all players finish', async () => {
    const server = app.getHttpServer();
    const bbVersion = store.gameVersions.find((g) => g.game.gameKey === 'block-blast')!;

    const createRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'score_attack',
        name: 'Đua Điểm Block Blast',
        visibility: 'public',
        maxPlayers: 4,
        initialStages: [
          {
            name: 'Vòng 1 — Block Blast',
            gameVersionId: bbVersion.id,
            participantFormat: 'solo',
            durationSeconds: 180,
            maxAttempts: 1,
            gameConfig: { gridSize: 8 },
            advancementRule: { type: 'top_n', value: 1 },
          },
        ],
      })
      .expect(201);

    const roomId = createRes.body.data.id as string;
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

    const startRes = await request(server)
      .post(`/api/v1/stages/${stageId}/attempts`)
      .set('Authorization', 'Bearer host-token')
      .send({ idempotencyKey: randomUUID() })
      .expect(200);

    const seed = startRes.body.data.session.publicSeed as string;
    const attemptId = startRes.body.data.activeAttempt.attemptId as string;

    const tray0 = getBlockBlastTray(seed, 0);
    let board = createEmptyBlockBlastBoard();
    const placements: { trayIndex: number; slotIndex: number; row: number; col: number }[] = [];

    for (let slotIndex = 0; slotIndex < tray0.length; slotIndex += 1) {
      const piece = tray0[slotIndex]!;
      let placed = false;
      for (let r = 0; r < BLOCK_BLAST_GRID_SIZE && !placed; r += 1) {
        for (let c = 0; c < BLOCK_BLAST_GRID_SIZE && !placed; c += 1) {
          if (canPlaceBlockBlastPiece(board, piece, r, c)) {
            board = applyBlockBlastPlacement(board, piece, r, c, 0).nextBoard;
            placements.push({ trayIndex: 0, slotIndex, row: r, col: c });
            placed = true;
          }
        }
      }
      expect(placed).toBe(true);
    }

    const submitRes = await request(server)
      .post(`/api/v1/attempts/${attemptId}/submit`)
      .set('Authorization', 'Bearer host-token')
      .send({
        idempotencyKey: randomUUID(),
        submission: { placements, clientDurationMs: 2500 },
      })
      .expect(200);

    expect(submitRes.body.data.score).toBeGreaterThan(0);
    expect(submitRes.body.data.movesCount).toBe(3);

    // Since 1/1 active players completed all attempts, stage auto-finalized!
    const afterSnap = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    expect(afterSnap.body.data.tournament.stages[0].status).toBe('completed');
  });

  it('rejects tampered/overlapping Block Blast placements with 422 SUBMISSION_INVALID', async () => {
    const server = app.getHttpServer();
    const bbVersion = store.gameVersions.find((g) => g.game.gameKey === 'block-blast')!;

    const createRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'score_attack',
        name: 'Đua Điểm Block Blast Anti-Cheat',
        visibility: 'public',
        maxPlayers: 4,
        initialStages: [
          {
            name: 'Vòng 1 — Block Blast',
            gameVersionId: bbVersion.id,
            participantFormat: 'solo',
            durationSeconds: 180,
            maxAttempts: 1,
            gameConfig: { gridSize: 8 },
          },
        ],
      })
      .expect(201);

    const roomId = createRes.body.data.id as string;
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

    const startRes = await request(server)
      .post(`/api/v1/stages/${stageId}/attempts`)
      .set('Authorization', 'Bearer host-token')
      .send({ idempotencyKey: randomUUID() })
      .expect(200);
    const attemptId = startRes.body.data.activeAttempt.attemptId as string;

    const badRes = await request(server)
      .post(`/api/v1/attempts/${attemptId}/submit`)
      .set('Authorization', 'Bearer host-token')
      .send({
        idempotencyKey: randomUUID(),
        submission: {
          placements: [
            { trayIndex: 0, slotIndex: 0, row: 0, col: 0 },
            { trayIndex: 0, slotIndex: 1, row: 0, col: 0 },
          ],
        },
      })
      .expect(422);

    expect(badRes.body.error.code).toBe('SUBMISSION_INVALID');
  });
});
