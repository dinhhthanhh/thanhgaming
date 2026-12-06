import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  createPikachuBoard,
  createSlidingPuzzleBoard,
  findPikachuPath,
  slideTileIfValid,
} from '@thanhgaming/contracts';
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

function solveSliding3x3(initialTiles: readonly number[]): number[] {
  const goal = '1,2,3,4,5,6,7,8,0';
  const queue: { tiles: number[]; moves: number[] }[] = [{ tiles: [...initialTiles], moves: [] }];
  const visited = new Set<string>([initialTiles.join(',')]);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.tiles.join(',') === goal) return curr.moves;
    for (let t = 1; t <= 8; t += 1) {
      const next = slideTileIfValid(curr.tiles, 3, t);
      if (!next) continue;
      const k = next.join(',');
      if (!visited.has(k)) {
        visited.add(k);
        queue.push({ tiles: next, moves: [...curr.moves, t] });
      }
    }
  }
  throw new Error('Unsolvable test puzzle');
}

function solvePikachuBoard(
  seed: string,
  config: Record<string, unknown>,
): { type: 'pair'; r1: number; c1: number; r2: number; c2: number }[] {
  const board = createPikachuBoard(seed, config);
  const working = [...board.cells];
  const total = board.rows * board.cols;
  const steps: { type: 'pair'; r1: number; c1: number; r2: number; c2: number }[] = [];

  for (let guard = 0; guard < total; guard += 1) {
    let matched = false;
    for (let i = 0; i < total && !matched; i += 1) {
      if (working[i] === 0) continue;
      for (let j = i + 1; j < total && !matched; j += 1) {
        if (working[j] !== working[i]) continue;
        const p1 = { r: Math.floor(i / board.cols), c: i % board.cols };
        const p2 = { r: Math.floor(j / board.cols), c: j % board.cols };
        if (findPikachuPath(working, board.rows, board.cols, p1, p2)) {
          working[i] = 0;
          working[j] = 0;
          steps.push({ type: 'pair', r1: p1.r, c1: p1.c, r2: p2.r, c2: p2.c });
          matched = true;
        }
      }
    }
    if (!matched) break;
  }
  return steps;
}

describe('M5 End-to-End Tournament Orchestration — Multi-Stage Elimination & Head-to-Head Bracket', () => {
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

  it('runs a 2-stage Elimination tournament (Sliding Puzzle -> Pikachu) with DNF elimination & crowns the Champion', async () => {
    const server = app.getHttpServer();

    // 1. Host creates Elimination room; 2 Guests join (total 3 players)
    const roomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({ playMode: 'elimination', name: 'Giải Vượt Ải 2 Vòng' })
      .expect(201);

    const roomId: string = roomRes.body.data.id;
    const roomCode: string = roomRes.body.data.roomCode;
    const tournamentId: string = roomRes.body.data.tournamentId;

    const g1Join = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Khách Siêu Tốc' })
      .expect(200);
    const g1Cookie = extractSetCookieValue(g1Join.headers);

    await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Khách Bỏ Cuộc' })
      .expect(200);

    // Reject adding incompatible head_to_head game (caro) to an elimination tournament
    const caroVersionId = store.gameVersions.find((g) => g.game.gameKey === 'caro')!.id;
    const incompatRes = await request(server)
      .post(`/api/v1/tournaments/${tournamentId}/stages`)
      .set('Authorization', 'Bearer host-token')
      .send({
        name: 'Vòng lỗi',
        gameVersionId: caroVersionId,
        participantFormat: 'one_vs_one',
      })
      .expect(422);
    expect(incompatRes.body.error.code).toBe('GAME_MODE_INCOMPATIBLE');

    // 2. Host creates Stage 1 (Sliding Puzzle, top 2) & Stage 2 (Pikachu, top 1)
    const puzzleVersionId = store.gameVersions.find((g) => g.game.gameKey === 'sliding-puzzle')!.id;
    const pikachuVersionId = store.gameVersions.find(
      (g) => g.game.gameKey === 'pikachu-matching',
    )!.id;

    const stage1Res = await request(server)
      .post(`/api/v1/tournaments/${tournamentId}/stages`)
      .set('Authorization', 'Bearer host-token')
      .send({
        name: 'Vòng 1 — Xếp Hình',
        gameVersionId: puzzleVersionId,
        participantFormat: 'solo',
        gameConfig: { gridSize: 3, shuffleMoves: 15 },
        advancementRule: { type: 'top_n', value: 2 },
      })
      .expect(201);
    const stage1Id: string = stage1Res.body.data.id;

    const stage2Res = await request(server)
      .post(`/api/v1/tournaments/${tournamentId}/stages`)
      .set('Authorization', 'Bearer host-token')
      .send({
        name: 'Vòng Chung Kết — Pikachu',
        gameVersionId: pikachuVersionId,
        participantFormat: 'solo',
        gameConfig: { rows: 4, cols: 4, iconTypes: 6 },
        advancementRule: { type: 'top_n', value: 1 },
      })
      .expect(201);
    const stage2Id: string = stage2Res.body.data.id;

    // 3. Start Stage 1 -> Guest 1 & Host complete; Guest 2 DNFs
    await request(server)
      .post(`/api/v1/stages/${stage1Id}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(200);

    const g1AttemptRes = await request(server)
      .post(`/api/v1/stages/${stage1Id}/attempts`)
      .set('Cookie', g1Cookie)
      .send({ idempotencyKey: randomUUID() })
      .expect(200);
    const seed1: string = g1AttemptRes.body.data.session.publicSeed;
    const cfg1 = g1AttemptRes.body.data.session.publicConfig;
    const moves1 = solveSliding3x3(createSlidingPuzzleBoard(seed1, cfg1).tiles);

    await request(server)
      .post(`/api/v1/attempts/${g1AttemptRes.body.data.activeAttempt.attemptId}/submit`)
      .set('Cookie', g1Cookie)
      .send({ idempotencyKey: randomUUID(), submission: { moves: moves1 } })
      .expect(200);

    const hostAttemptRes = await request(server)
      .post(`/api/v1/stages/${stage1Id}/attempts`)
      .set('Authorization', 'Bearer host-token')
      .send({ idempotencyKey: randomUUID() })
      .expect(200);
    await request(server)
      .post(`/api/v1/attempts/${hostAttemptRes.body.data.activeAttempt.attemptId}/submit`)
      .set('Authorization', 'Bearer host-token')
      .send({ idempotencyKey: randomUUID(), submission: { moves: moves1 } })
      .expect(200);

    // 4. Finalize Stage 1 (idempotent when called twice!) -> only 2 qualified advance to Stage 2
    await request(server)
      .post(`/api/v1/stages/${stage1Id}/finalize`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    await request(server)
      .post(`/api/v1/stages/${stage1Id}/finalize`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);

    const lb1 = await request(server)
      .get(`/api/v1/stages/${stage1Id}/leaderboard`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    expect(lb1.body.data.isFinal).toBe(true);
    expect(lb1.body.data.rows.filter((r: { qualified: boolean }) => r.qualified)).toHaveLength(2);

    // 5. Start Stage 2 -> Guest 1 solves Pikachu -> Finalize Stage 2 -> Guest 1 crowned Champion!
    await request(server)
      .post(`/api/v1/stages/${stage2Id}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(200);

    const g1Stage2Att = await request(server)
      .post(`/api/v1/stages/${stage2Id}/attempts`)
      .set('Cookie', g1Cookie)
      .send({ idempotencyKey: randomUUID() })
      .expect(200);

    const pikachuSteps = solvePikachuBoard(
      g1Stage2Att.body.data.session.publicSeed,
      g1Stage2Att.body.data.session.publicConfig,
    );

    await request(server)
      .post(`/api/v1/attempts/${g1Stage2Att.body.data.activeAttempt.attemptId}/submit`)
      .set('Cookie', g1Cookie)
      .send({ idempotencyKey: randomUUID(), submission: { steps: pikachuSteps } })
      .expect(200);

    await request(server)
      .post(`/api/v1/stages/${stage2Id}/finalize`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);

    const finalSnap = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);

    expect(finalSnap.body.data.tournament.status).toBe('completed');
    expect(finalSnap.body.data.tournament.winnerDisplayName).toBe('Khách Siêu Tốc');
  });

  it('runs a 3-player Head-to-Head Caro bracket with automatic BYE and Round 2 Final progression', async () => {
    const server = app.getHttpServer();

    const roomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({ playMode: 'head_to_head', name: 'Giải Cờ Caro 3 Người' })
      .expect(201);

    const roomId: string = roomRes.body.data.id;
    const roomCode: string = roomRes.body.data.roomCode;
    const tournamentId: string = roomRes.body.data.tournamentId;

    await request(server)
      .post('/api/v1/rooms/join')
      .set('Authorization', 'Bearer cohost-token')
      .send({ roomCode })
      .expect(200);

    await request(server)
      .post('/api/v1/rooms/join')
      .set('Authorization', 'Bearer player3-token')
      .send({ roomCode })
      .expect(200);

    const caroVersionId = store.gameVersions.find((g) => g.game.gameKey === 'caro')!.id;
    const stageRes = await request(server)
      .post(`/api/v1/tournaments/${tournamentId}/stages`)
      .set('Authorization', 'Bearer host-token')
      .send({
        name: 'Nhánh Đấu Cờ Caro',
        gameVersionId: caroVersionId,
        participantFormat: 'one_vs_one',
      })
      .expect(201);
    const stageId: string = stageRes.body.data.id;

    await request(server)
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(200);

    const r1MatchesRes = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);

    expect(r1MatchesRes.body.data).toHaveLength(2);
    const match1 = r1MatchesRes.body.data[0];
    expect(r1MatchesRes.body.data[1].status).toBe('bye');

    // Host (Side 1) wins Match 1 vs CoHost (Side 2) in 5 moves
    let stateVer: number = match1.stateVersion;
    for (let c = 0; c < 5; c += 1) {
      const m1 = await request(server)
        .post(`/api/v1/matches/${match1.matchId}/actions`)
        .set('Authorization', 'Bearer host-token')
        .send({
          idempotencyKey: randomUUID(),
          expectedStateVersion: stateVer,
          action: { type: 'place_mark', row: 5, col: c },
        })
        .expect(200);
      stateVer = m1.body.data.stateVersion;
      if (c === 4) {
        expect(m1.body.data.status).toBe('completed');
        break;
      }

      const m2 = await request(server)
        .post(`/api/v1/matches/${match1.matchId}/actions`)
        .set('Authorization', 'Bearer cohost-token')
        .send({
          idempotencyKey: randomUUID(),
          expectedStateVersion: stateVer,
          action: { type: 'place_mark', row: 6, col: c },
        })
        .expect(200);
      stateVer = m2.body.data.stateVersion;
    }

    // Round 2 Final match should now be automatically created between Host and Player 3!
    const allMatchesRes = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);
    expect(allMatchesRes.body.data).toHaveLength(3);
    const finalMatch = allMatchesRes.body.data[2];
    expect(finalMatch.roundNumber).toBe(2);
    expect(finalMatch.status).toBe('in_progress');

    // Host wins Round 2 Final vs Player 3
    let finalVer: number = finalMatch.stateVersion;
    for (let c = 0; c < 5; c += 1) {
      const f1 = await request(server)
        .post(`/api/v1/matches/${finalMatch.matchId}/actions`)
        .set('Authorization', 'Bearer host-token')
        .send({
          idempotencyKey: randomUUID(),
          expectedStateVersion: finalVer,
          action: { type: 'place_mark', row: 2, col: c },
        })
        .expect(200);
      finalVer = f1.body.data.stateVersion;
      if (c === 4) break;

      const f2 = await request(server)
        .post(`/api/v1/matches/${finalMatch.matchId}/actions`)
        .set('Authorization', 'Bearer player3-token')
        .send({
          idempotencyKey: randomUUID(),
          expectedStateVersion: finalVer,
          action: { type: 'place_mark', row: 3, col: c },
        })
        .expect(200);
      finalVer = f2.body.data.stateVersion;
    }

    await request(server)
      .post(`/api/v1/stages/${stageId}/finalize`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);

    const finalSnap = await request(server)
      .get(`/api/v1/rooms/${roomId}/snapshot`)
      .set('Authorization', 'Bearer host-token')
      .expect(200);

    expect(finalSnap.body.data.tournament.status).toBe('completed');
    expect(finalSnap.body.data.tournament.winnerDisplayName).toBe('Host Minh');
  });

  it('allows Spectators to join and watch a live Solo 1v1 Caro match even when 2/2 full and running', async () => {
    const server = app.getHttpServer();

    const roomRes = await request(server)
      .post('/api/v1/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({
        playMode: 'head_to_head',
        name: 'Solo Caro 1v1',
        visibility: 'public',
        maxPlayers: 2,
        allowGuests: true,
        allowSpectators: true,
      })
      .expect(201);

    const roomCode: string = roomRes.body.data.roomCode;
    const tournamentId: string = roomRes.body.data.tournamentId;

    await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Kỳ Thủ 2' })
      .expect(200);

    const caroVersionId = store.gameVersions.find((g) => g.game.gameKey === 'caro')!.id;
    const stageRes = await request(server)
      .post(`/api/v1/tournaments/${tournamentId}/stages`)
      .set('Authorization', 'Bearer host-token')
      .send({
        name: 'Ván đấu — Cờ Caro 5 Ô',
        gameVersionId: caroVersionId,
        participantFormat: 'one_vs_one',
      })
      .expect(201);
    const stageId: string = stageRes.body.data.id;

    await request(server)
      .post(`/api/v1/stages/${stageId}/start`)
      .set('Authorization', 'Bearer host-token')
      .send({})
      .expect(200);

    // Public room allows unauthenticated visitors to view live matches & leaderboard
    const publicMatchesRes = await request(server)
      .get(`/api/v1/stages/${stageId}/matches`)
      .expect(200);
    expect(publicMatchesRes.body.data).toHaveLength(1);

    // A 3rd person trying to join as Player while running gets ROOM_CLOSED,
    // while joining as Spectator (asSpectator: true) succeeds even while running & 2/2 full!
    const latePlayerRes = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Người Muộn', asSpectator: false })
      .expect(409);
    expect(latePlayerRes.body.error.code).toBe('ROOM_CLOSED');

    const spectatorJoinRes = await request(server)
      .post('/api/v1/rooms/join')
      .send({ roomCode, displayName: 'Khán Giả Vui Vẻ', asSpectator: true })
      .expect(200);
    expect(spectatorJoinRes.body.data.membership.role).toBe('spectator');
    expect(spectatorJoinRes.body.data.room.activePlayers).toBe(2);
  });
});
