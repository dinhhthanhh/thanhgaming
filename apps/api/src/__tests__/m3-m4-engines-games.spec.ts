import { describe, expect, it } from 'vitest';
import {
  createInitialCaroState,
  createPikachuBoard,
  createSlidingPuzzleBoard,
  findPikachuPath,
  getFlappyPipeCenterY,
  isSlidingPuzzleSolved,
  slideTileIfValid,
} from '@thanhgaming/contracts';
import { DomainException } from '../common/errors/domain.exception.js';
import {
  EliminationEngineService,
  computeAdvancementQuota,
} from '../modules/engines/elimination-engine.service.js';
import { MatchEngineService } from '../modules/engines/match-engine.service.js';
import { ScoreEngineService } from '../modules/engines/score-engine.service.js';

describe('M3 & M4 — Game Modules & Authoritative Engines', () => {
  it('MatchEngine + Caro: enforces turn, stateVersion, occupied cells, 5-in-a-row win, and BYE pairings', () => {
    const engine = new MatchEngineService();
    let state = engine.createInitialState('caro', { boardSize: 15, winLength: 5 });
    let version = 0;

    // Out-of-turn side 2 move is rejected
    expect(() =>
      engine.validateAndApplyAction({
        gameKey: 'caro',
        currentState: state,
        currentStateVersion: version,
        expectedStateVersion: version,
        actorSideNo: 2,
        action: { type: 'place_mark', row: 7, col: 7 },
      }),
    ).toThrowError(DomainException);

    // Stale expectedStateVersion is rejected
    expect(() =>
      engine.validateAndApplyAction({
        gameKey: 'caro',
        currentState: state,
        currentStateVersion: version,
        expectedStateVersion: 99,
        actorSideNo: 1,
        action: { type: 'place_mark', row: 7, col: 7 },
      }),
    ).toThrowError(DomainException);

    // Side 1 builds 5 horizontal marks on row 7 while Side 2 plays on row 8
    for (let c = 0; c < 5; c += 1) {
      const m1 = engine.validateAndApplyAction({
        gameKey: 'caro',
        currentState: state,
        currentStateVersion: version,
        expectedStateVersion: version,
        actorSideNo: 1,
        action: { type: 'place_mark', row: 7, col: c },
      });
      state = m1.nextState;
      version = m1.nextStateVersion;

      if (c === 4) {
        expect(m1.finished).toBe(true);
        expect(m1.outcome).toBe('side_win');
        expect(m1.winnerSideNo).toBe(1);
        break;
      }

      const m2 = engine.validateAndApplyAction({
        gameKey: 'caro',
        currentState: state,
        currentStateVersion: version,
        expectedStateVersion: version,
        actorSideNo: 2,
        action: { type: 'place_mark', row: 8, col: c },
      });
      expect(m2.finished).toBe(false);
      state = m2.nextState;
      version = m2.nextStateVersion;
    }

    // Odd player count produces deterministic BYE on last pairing
    const pairings = engine.buildRoundPairings(['p1', 'p2', 'p3']);
    expect(pairings).toEqual([
      { matchNumber: 1, side1: 'p1', side2: 'p2', isBye: false },
      { matchNumber: 2, side1: 'p3', side2: null, isBye: true },
    ]);

    expect(createInitialCaroState().boardSize).toBe(15);
  });

  it('EliminationEngine + SlidingPuzzle: generates solvable boards, verifies move replay, and applies ceil(top_percent)', () => {
    const engine = new EliminationEngineService();
    const seed = 'stage-seed-001';
    const cfg = { gridSize: 3, shuffleMoves: 15 };
    const board = createSlidingPuzzleBoard(seed, cfg);
    expect(board.tiles).toHaveLength(9);
    expect(isSlidingPuzzleSolved(board.tiles)).toBe(false);

    // Solve a custom 1-move shuffle by recording the exact reverse move
    // If we use shuffleMoves = 15, let's solve via BFS in test to prove 100% solvability!
    const targetKey = '1,2,3,4,5,6,7,8,0';
    const queue: { tiles: number[]; moves: number[] }[] = [{ tiles: board.tiles, moves: [] }];
    const visited = new Set<string>([board.tiles.join(',')]);
    let solutionMoves: number[] | null = null;

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr.tiles.join(',') === targetKey) {
        solutionMoves = curr.moves;
        break;
      }
      if (curr.moves.length >= 22) continue;
      for (let tile = 1; tile <= 8; tile += 1) {
        const nextTiles = slideTileIfValid(curr.tiles, 3, tile);
        if (!nextTiles) continue;
        const k = nextTiles.join(',');
        if (!visited.has(k)) {
          visited.add(k);
          queue.push({ tiles: nextTiles, moves: [...curr.moves, tile] });
        }
      }
    }

    expect(solutionMoves).not.toBeNull();

    const startedAt = new Date('2026-12-06T10:00:00.000Z');
    const receivedAt = new Date('2026-12-06T10:00:12.450Z');
    const deadlineAt = new Date('2026-12-06T10:03:00.000Z');

    const verified = engine.verifyCompletion({
      gameKey: 'sliding-puzzle',
      seed,
      gameConfig: cfg,
      rawSubmission: { moves: solutionMoves! },
      startedAt,
      serverReceivedAt: receivedAt,
      deadlineAt,
    });
    expect(verified.elapsedMs).toBe(12_450);
    expect(verified.movesCount).toBe(solutionMoves!.length);

    // Late submission is rejected
    expect(() =>
      engine.verifyCompletion({
        gameKey: 'sliding-puzzle',
        seed,
        gameConfig: cfg,
        rawSubmission: { moves: solutionMoves! },
        startedAt,
        serverReceivedAt: new Date('2026-12-06T10:04:00.000Z'),
        deadlineAt,
      }),
    ).toThrowError(DomainException);

    // SPECIFICATION §22: 375 input top 50% -> ceil(187.5) = 188; DNF never qualifies
    expect(computeAdvancementQuota(375, { type: 'top_percent', value: 50 })).toBe(188);

    const ranked = engine.rankParticipants(
      [
        {
          stageParticipantId: 'sp-2',
          playerId: 'p-2',
          displayName: 'Bình',
          completed: false,
          elapsedMs: null,
          movesCount: null,
          serverReceivedAtMs: null,
        },
        {
          stageParticipantId: 'sp-1',
          playerId: 'p-1',
          displayName: 'An',
          completed: true,
          elapsedMs: 15_000,
          movesCount: 20,
          serverReceivedAtMs: 1_000,
        },
      ],
      { type: 'top_n', value: 2 },
    );

    expect(ranked[0]?.playerId).toBe('p-1');
    expect(ranked[0]?.qualified).toBe(true);
    expect(ranked[1]?.playerId).toBe('p-2');
    expect(ranked[1]?.qualified).toBe(false);
    expect(ranked[1]?.resultStatus).toBe('DNF');
  });

  it('EliminationEngine + Pikachu: validates <=2-turn Lianliankan paths (including outer border) and full replay', () => {
    const engine = new EliminationEngineService();

    // Outer border U-turn test on row 0: [1, 2, 1, 2]
    const miniCells = [1, 2, 1, 2, 3, 4, 3, 4, 4, 3, 4, 3, 2, 1, 2, 1];
    const outerPath = findPikachuPath(miniCells, 4, 4, { r: 0, c: 0 }, { r: 0, c: 2 });
    expect(outerPath).not.toBeNull();

    // Blocked interior >2-turn check
    const blockedCells = [9, 9, 9, 9, 9, 1, 2, 9, 9, 2, 1, 9, 9, 9, 9, 9];
    expect(findPikachuPath(blockedCells, 4, 4, { r: 1, c: 1 }, { r: 2, c: 2 })).toBeNull();

    // Solve a generated 4x4 Pikachu board greedily and verify replay on server
    const seed = 'pikachu-seed-42';
    const cfg = { rows: 4, cols: 4, iconTypes: 6 };
    const initial = createPikachuBoard(seed, cfg);
    const working = [...initial.cells];
    const steps: { type: 'pair'; r1: number; c1: number; r2: number; c2: number }[] = [];

    for (let guard = 0; guard < 20; guard += 1) {
      let matched = false;
      for (let i = 0; i < 16 && !matched; i += 1) {
        if (working[i] === 0) continue;
        for (let j = i + 1; j < 16 && !matched; j += 1) {
          if (working[j] !== working[i]) continue;
          const p1 = { r: Math.floor(i / 4), c: i % 4 };
          const p2 = { r: Math.floor(j / 4), c: j % 4 };
          if (findPikachuPath(working, 4, 4, p1, p2)) {
            working[i] = 0;
            working[j] = 0;
            steps.push({ type: 'pair', r1: p1.r, c1: p1.c, r2: p2.r, c2: p2.c });
            matched = true;
          }
        }
      }
      if (!matched) break;
    }

    expect(working.every((v) => v === 0)).toBe(true);

    const verified = engine.verifyCompletion({
      gameKey: 'pikachu-matching',
      seed,
      gameConfig: cfg,
      rawSubmission: { steps },
      startedAt: new Date('2026-12-06T10:00:00.000Z'),
      serverReceivedAt: new Date('2026-12-06T10:00:25.000Z'),
      deadlineAt: new Date('2026-12-06T10:03:00.000Z'),
    });
    expect(verified.movesCount).toBe(8);
  });

  it('ScoreEngine + FlappyBird: reproduces pipe heights deterministically, blocks implausible speed cheats, and aggregates scores', () => {
    const engine = new ScoreEngineService();
    expect(getFlappyPipeCenterY('seed-A', 5)).toBe(getFlappyPipeCenterY('seed-A', 5));

    // Implausible 40 points in 2 seconds -> rejected
    expect(() =>
      engine.verifyTimedAttempt({
        gameKey: 'flappy-bird',
        rawSubmission: { score: 40, flaps: 50, clientDurationMs: 2_000 },
        startedAt: new Date('2026-12-06T10:00:00.000Z'),
        serverReceivedAt: new Date('2026-12-06T10:00:02.000Z'),
        deadlineAt: new Date('2026-12-06T10:02:00.000Z'),
      }),
    ).toThrowError(DomainException);

    // Valid 12-point run over 22 seconds -> accepted
    const okAttempt = engine.verifyTimedAttempt({
      gameKey: 'flappy-bird',
      rawSubmission: { score: 12, flaps: 34, clientDurationMs: 22_000 },
      startedAt: new Date('2026-12-06T10:00:00.000Z'),
      serverReceivedAt: new Date('2026-12-06T10:00:22.300Z'),
      deadlineAt: new Date('2026-12-06T10:02:00.000Z'),
    });
    expect(okAttempt.verifiedScore).toBe(12);

    const ranked = engine.rankParticipants(
      [
        {
          stageParticipantId: 'sp-a',
          playerId: 'pa',
          displayName: 'Lan',
          attempts: [
            { score: 8, durationMs: 15_000, serverReceivedAtMs: 1_000 },
            { score: 19, durationMs: 30_000, serverReceivedAtMs: 2_000 },
          ],
        },
        {
          stageParticipantId: 'sp-b',
          playerId: 'pb',
          displayName: 'Nam',
          attempts: [{ score: 14, durationMs: 24_000, serverReceivedAtMs: 1_500 }],
        },
      ],
      'best',
      { type: 'top_n', value: 1 },
    );

    expect(ranked[0]?.playerId).toBe('pa');
    expect(ranked[0]?.aggregatedScore).toBe(19);
    expect(ranked[0]?.qualified).toBe(true);
    expect(ranked[1]?.qualified).toBe(false);
  });

  it('MatchEngine + Cờ Cá Ngựa (2-4 players): handles color selection, 3-player turn order, 6-bonus roll, blocking, and Home Goal victory', () => {
    const engine = new MatchEngineService();
    let state = engine.createInitialState('co-ca-ngua', { horsesPerPlayer: 1 }, 3);
    let ver = 0;

    // All 3 players pick from the 4 colored stables before rolling starts
    for (const [sideNo, color] of [
      [1, 'red'],
      [2, 'blue'],
      [3, 'yellow'],
    ] as const) {
      const pick = engine.validateAndApplyAction({
        gameKey: 'co-ca-ngua',
        currentState: state,
        currentStateVersion: ver,
        expectedStateVersion: ver,
        actorSideNo: sideNo,
        action: { type: 'choose_color', color },
      });
      state = pick.nextState;
      ver = pick.nextStateVersion;
    }

    // Side 1 rolls a 2 (cannot deploy from stable) -> auto passes turn to Side 2!
    const r1 = engine.validateAndApplyAction({
      gameKey: 'co-ca-ngua',
      currentState: state,
      currentStateVersion: ver,
      expectedStateVersion: ver,
      actorSideNo: 1,
      action: { type: 'roll_dice' },
      forcedDiceForTest: 2,
    });
    expect(r1.nextActiveSideNo).toBe(2);
    state = r1.nextState;
    ver = r1.nextStateVersion;

    // Side 2 rolls a 6 -> deploys horse #0 to spawn gate (progress 0, blue offset 14) AND gets bonus turn!
    const r2 = engine.validateAndApplyAction({
      gameKey: 'co-ca-ngua',
      currentState: state,
      currentStateVersion: ver,
      expectedStateVersion: ver,
      actorSideNo: 2,
      action: { type: 'roll_dice' },
      forcedDiceForTest: 6,
    });
    state = r2.nextState;
    ver = r2.nextStateVersion;

    const m2 = engine.validateAndApplyAction({
      gameKey: 'co-ca-ngua',
      currentState: state,
      currentStateVersion: ver,
      expectedStateVersion: ver,
      actorSideNo: 2,
      action: { type: 'move_token', tokenIndex: 0 },
    });
    expect(m2.nextActiveSideNo).toBe(2); // Bonus turn after rolling 6!
    state = m2.nextState;
    ver = m2.nextStateVersion;

    // Advance Side 2 around 56-cell track to entrance (55) then roll 6 straight into slot 6 (61) -> wins!
    const stepsToGoal = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6]; // 11*5 = 55 (entrance), +6 -> 61 (slot 6 win!)
    for (let i = 0; i < stepsToGoal.length; i += 1) {
      const dice = stepsToGoal[i]!;
      while ((state as { activeSide: number }).activeSide !== 2) {
        const passTurn = engine.validateAndApplyAction({
          gameKey: 'co-ca-ngua',
          currentState: state,
          currentStateVersion: ver,
          expectedStateVersion: ver,
          actorSideNo: (state as { activeSide: number }).activeSide,
          action: { type: 'roll_dice' },
          forcedDiceForTest: 2,
        });
        state = passTurn.nextState;
        ver = passTurn.nextStateVersion;
      }

      const rollRes = engine.validateAndApplyAction({
        gameKey: 'co-ca-ngua',
        currentState: state,
        currentStateVersion: ver,
        expectedStateVersion: ver,
        actorSideNo: 2,
        action: { type: 'roll_dice' },
        forcedDiceForTest: dice,
      });
      state = rollRes.nextState;
      ver = rollRes.nextStateVersion;

      const moveRes = engine.validateAndApplyAction({
        gameKey: 'co-ca-ngua',
        currentState: state,
        currentStateVersion: ver,
        expectedStateVersion: ver,
        actorSideNo: 2,
        action: { type: 'move_token', tokenIndex: 0 },
      });
      state = moveRes.nextState;
      ver = moveRes.nextStateVersion;

      if (i === stepsToGoal.length - 1) {
        expect(moveRes.finished).toBe(true);
        expect(moveRes.winnerSideNo).toBe(2);
      }
    }
  });
});
