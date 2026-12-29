import { randomInt } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import {
  CO_CA_NGUA_COLORS,
  type CaroPublicState,
  type CoCaNguaColor,
  type CoCaNguaPublicState,
  type DrawAndGuessAuthoritativeState,
  type ExplodingKittensAuthoritativeState,
  HOME_START_PROGRESS,
  type UnoAuthoritativeState,
  applyCaroMove,
  applyCoCaNguaAction,
  applyDrawAndGuessAction,
  applyExplodingKittensAction,
  applyUnoAction,
  chooseCoCaNguaOppositeColor,
  chooseDrawGuessBotAction,
  chooseExplodingKittensBotAction,
  chooseExplodingKittensTimeoutAction,
  chooseUnoBotAction,
  chooseUnoTimeoutAction,
  createInitialCaroState,
  createInitialCoCaNguaState,
  createInitialDrawAndGuessState,
  createInitialExplodingKittensState,
  createInitialUnoState,
  projectDrawGuessPrivateView,
  projectDrawGuessPublicState,
  projectExplodingKittensPrivateView,
  projectExplodingKittensPublicState,
  projectUnoPrivateView,
  projectUnoPublicState,
  toRingIndex,
} from '@thanhgaming/contracts';
import { DomainException } from '../../common/errors/domain.exception.js';
import { DrawWordService } from './draw-word.service.js';

export interface BracketPairing<TParticipant> {
  readonly matchNumber: number;
  readonly side1: TParticipant;
  readonly side2: TParticipant | null;
  readonly isBye: boolean;
}

function asObj(val: unknown): Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

function scoreCaroCandidate(
  state: CaroPublicState,
  row: number,
  col: number,
  mySide: 1 | 2,
): number {
  const oppSide: 1 | 2 = mySide === 1 ? 2 : 1;
  const dirs: readonly (readonly [number, number])[] = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];

  const evalForSide = (targetSide: 1 | 2): number => {
    let best = 0;
    for (const [dr, dc] of dirs) {
      let count = 1;
      let openEnds = 0;

      for (let step = 1; step < state.winLength; step += 1) {
        const r = row + dr * step;
        const c = col + dc * step;
        if (r < 0 || r >= state.boardSize || c < 0 || c >= state.boardSize) break;
        const v = state.cells[r * state.boardSize + c];
        if (v === targetSide) {
          count += 1;
        } else {
          if (v === 0) openEnds += 1;
          break;
        }
      }

      for (let step = 1; step < state.winLength; step += 1) {
        const r = row - dr * step;
        const c = col - dc * step;
        if (r < 0 || r >= state.boardSize || c < 0 || c >= state.boardSize) break;
        const v = state.cells[r * state.boardSize + c];
        if (v === targetSide) {
          count += 1;
        } else {
          if (v === 0) openEnds += 1;
          break;
        }
      }

      if (count >= state.winLength) {
        best = Math.max(best, 100_000);
      } else if (count === state.winLength - 1 && openEnds === 2) {
        best = Math.max(best, 15_000);
      } else if (count === state.winLength - 1 && openEnds === 1) {
        best = Math.max(best, 4_000);
      } else if (count === state.winLength - 2 && openEnds === 2) {
        best = Math.max(best, 1_200);
      } else {
        best += count * 40 + openEnds * 15;
      }
    }
    return best;
  };

  const attackScore = evalForSide(mySide);
  const defendScore = evalForSide(oppSide);
  const center = (state.boardSize - 1) / 2;
  const centerBonus = Math.max(0, 30 - (Math.abs(row - center) + Math.abs(col - center)) * 2);

  if (attackScore >= 100_000) return 200_000;
  if (defendScore >= 100_000) return 150_000;
  return attackScore * 1.1 + defendScore + centerBonus;
}

function chooseBestCaroMove(
  state: CaroPublicState,
  botSideNo: 1 | 2,
): { readonly type: 'place_mark'; readonly row: number; readonly col: number } | null {
  const size = state.boardSize;
  if (state.moveCount === 0) {
    const mid = Math.floor(size / 2);
    return { type: 'place_mark', row: mid, col: mid };
  }

  let bestCell: { row: number; col: number } | null = null;
  let bestScore = -1;

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (state.cells[r * size + c] !== 0) continue;

      // Only evaluate cells within Chebyshev distance <= 2 of an existing stone for speed
      let hasNeighbor = false;
      for (let dr = -2; dr <= 2 && !hasNeighbor; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && state.cells[nr * size + nc] !== 0) {
            hasNeighbor = true;
            break;
          }
        }
      }
      if (!hasNeighbor) continue;

      const sc = scoreCaroCandidate(state, r, c, botSideNo);
      if (sc > bestScore) {
        bestScore = sc;
        bestCell = { row: r, col: c };
      }
    }
  }

  if (!bestCell) {
    const firstEmpty = state.cells.findIndex((v) => v === 0);
    if (firstEmpty < 0) return null;
    return {
      type: 'place_mark',
      row: Math.floor(firstEmpty / size),
      col: firstEmpty % size,
    };
  }

  return { type: 'place_mark', row: bestCell.row, col: bestCell.col };
}

function chooseBestCoCaNguaAction(
  state: CoCaNguaPublicState,
  botSideNo: number,
): Record<string, unknown> | null {
  if (state.activeSide !== botSideNo) return null;
  if (state.phase === 'choose_color') {
    const taken = state.players.map((p) => p.color).filter((c): c is CoCaNguaColor => c !== null);
    const available = state.availableColors.length > 0 ? state.availableColors : CO_CA_NGUA_COLORS;
    return { type: 'choose_color', color: chooseCoCaNguaOppositeColor(taken, available) };
  }
  if (state.phase === 'need_roll') {
    return { type: 'roll_dice' };
  }

  const me = state.players.find((p) => p.sideNo === botSideNo);
  if (!me || me.startOffset === null || state.validTokens.length === 0 || state.lastDice === null) {
    return null;
  }

  let bestToken = state.validTokens[0]!;
  let bestWeight = -1;

  for (const tokenIdx of state.validTokens) {
    const prog = me.horses[tokenIdx] ?? -1;
    const nextProg = prog === -1 ? 0 : prog + state.lastDice;
    const destRing = toRingIndex(me.startOffset, nextProg);
    let weight = nextProg;

    if (nextProg >= state.minWinningHomeProgress && prog < state.minWinningHomeProgress) {
      weight += 700;
    } else if (prog < HOME_START_PROGRESS && nextProg >= HOME_START_PROGRESS) {
      weight += 500;
    } else if (prog === -1) {
      weight += 150;
    }

    if (destRing !== null) {
      const kicksOpponent = state.players.some(
        (other) =>
          other.sideNo !== botSideNo &&
          other.startOffset !== null &&
          other.horses.some((h) => toRingIndex(other.startOffset, h) === destRing),
      );
      if (kicksOpponent) {
        weight += 1_000;
      }
    }

    if (weight > bestWeight) {
      bestWeight = weight;
      bestToken = tokenIdx;
    }
  }

  return { type: 'move_token', tokenIndex: bestToken };
}

@Injectable()
export class MatchEngineService {
  constructor(
    @Optional() @Inject(DrawWordService) private readonly drawWordService?: DrawWordService,
  ) {}

  createInitialState(
    gameKey: string,
    gameConfig: unknown,
    playerCount = 2,
    _seed?: string,
  ): Record<string, unknown> {
    const seed = _seed ?? `seed:${Date.now()}`;
    if (gameKey === 'uno') {
      return createInitialUnoState(playerCount, seed, gameConfig) as unknown as Record<
        string,
        unknown
      >;
    }
    if (gameKey === 'exploding-kittens') {
      return createInitialExplodingKittensState(playerCount, seed, gameConfig) as unknown as Record<
        string,
        unknown
      >;
    }
    if (gameKey === 'draw-and-guess') {
      const onlineWords = this.drawWordService?.getCachedOnlineWords() ?? [];
      return createInitialDrawAndGuessState(
        playerCount,
        seed,
        gameConfig,
        onlineWords,
      ) as unknown as Record<string, unknown>;
    }
    if (gameKey === 'caro') {
      return createInitialCaroState(gameConfig) as unknown as Record<string, unknown>;
    }
    if (gameKey === 'co-ca-ngua') {
      return createInitialCoCaNguaState(playerCount, gameConfig) as unknown as Record<
        string,
        unknown
      >;
    }
    throw new DomainException(
      'GAME_MODE_INCOMPATIBLE',
      `MatchEngine không hỗ trợ trò chơi ${gameKey}.`,
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  projectPublicState(gameKey: string, authoritativeState: unknown): Record<string, unknown> | null {
    if (!authoritativeState) return null;
    if (gameKey === 'uno') {
      return projectUnoPublicState(
        authoritativeState as UnoAuthoritativeState,
      ) as unknown as Record<string, unknown>;
    }
    if (gameKey === 'exploding-kittens') {
      return projectExplodingKittensPublicState(
        authoritativeState as ExplodingKittensAuthoritativeState,
      ) as unknown as Record<string, unknown>;
    }
    if (gameKey === 'draw-and-guess') {
      return projectDrawGuessPublicState(
        authoritativeState as DrawAndGuessAuthoritativeState,
      ) as unknown as Record<string, unknown>;
    }
    return asObj(authoritativeState);
  }

  projectPrivateView(
    gameKey: string,
    authoritativeState: unknown,
    viewerSideNo: number | null,
  ): Record<string, unknown> | null {
    if (gameKey === 'uno') {
      return projectUnoPrivateView(
        authoritativeState as UnoAuthoritativeState,
        viewerSideNo,
      ) as unknown as Record<string, unknown> | null;
    }
    if (gameKey === 'exploding-kittens') {
      return projectExplodingKittensPrivateView(
        authoritativeState as ExplodingKittensAuthoritativeState,
        viewerSideNo,
      ) as unknown as Record<string, unknown> | null;
    }
    if (gameKey === 'draw-and-guess') {
      return projectDrawGuessPrivateView(
        authoritativeState as DrawAndGuessAuthoritativeState,
        viewerSideNo,
      ) as unknown as Record<string, unknown> | null;
    }
    return null;
  }

  getActingSideNo(authoritativeState: unknown): number | null {
    const obj = asObj(authoritativeState);
    return typeof obj['activeSide'] === 'number' ? obj['activeSide'] : null;
  }

  computeBotAction(
    gameKey: string,
    authoritativeState: unknown,
    botSideNo: number,
  ): Record<string, unknown> | null {
    if (gameKey === 'caro' && (botSideNo === 1 || botSideNo === 2)) {
      return chooseBestCaroMove(authoritativeState as CaroPublicState, botSideNo);
    }
    if (gameKey === 'co-ca-ngua') {
      return chooseBestCoCaNguaAction(authoritativeState as CoCaNguaPublicState, botSideNo);
    }
    if (gameKey === 'uno') {
      return chooseUnoBotAction(authoritativeState as UnoAuthoritativeState, botSideNo) as Record<
        string,
        unknown
      > | null;
    }
    if (gameKey === 'exploding-kittens') {
      return chooseExplodingKittensBotAction(
        authoritativeState as ExplodingKittensAuthoritativeState,
        botSideNo,
      ) as Record<string, unknown> | null;
    }
    if (gameKey === 'draw-and-guess') {
      return chooseDrawGuessBotAction(
        authoritativeState as DrawAndGuessAuthoritativeState,
        botSideNo,
        Date.now(),
      );
    }
    return null;
  }

  computeTimeoutAction(
    gameKey: string,
    authoritativeState: unknown,
    activeSideNo: number,
    consecutiveTimeouts: number,
  ):
    | { readonly kind: 'auto_action'; readonly action: Record<string, unknown> }
    | { readonly kind: 'forfeit'; readonly winnerSideNo: number }
    | null {
    if (gameKey === 'caro') {
      if (consecutiveTimeouts >= 2) {
        return { kind: 'forfeit', winnerSideNo: activeSideNo === 1 ? 2 : 1 };
      }
      const autoMove = this.computeBotAction('caro', authoritativeState, activeSideNo);
      return autoMove ? { kind: 'auto_action', action: autoMove } : null;
    }

    if (gameKey === 'co-ca-ngua') {
      const autoMove = this.computeBotAction('co-ca-ngua', authoritativeState, activeSideNo);
      return autoMove ? { kind: 'auto_action', action: autoMove } : null;
    }

    if (gameKey === 'uno') {
      return {
        kind: 'auto_action',
        action: chooseUnoTimeoutAction(authoritativeState as UnoAuthoritativeState) as Record<
          string,
          unknown
        >,
      };
    }
    if (gameKey === 'exploding-kittens') {
      return {
        kind: 'auto_action',
        action: chooseExplodingKittensTimeoutAction(
          authoritativeState as ExplodingKittensAuthoritativeState,
        ) as Record<string, unknown>,
      };
    }
    if (gameKey === 'draw-and-guess') {
      return {
        kind: 'auto_action',
        action: { type: 'advance_phase' },
      };
    }

    return null;
  }

  validateAndApplyAction(params: {
    readonly gameKey: string;
    readonly currentState: unknown;
    readonly currentStateVersion: number;
    readonly expectedStateVersion: number;
    readonly actorSideNo: number | null;
    readonly action: Record<string, unknown>;
    readonly allowServerOnlyActions?: boolean;
    readonly forcedDiceForTest?: number;
    readonly nowMs?: number;
  }): {
    readonly nextState: Record<string, unknown>;
    readonly nextStateVersion: number;
    readonly nextActiveSideNo: number | null;
    readonly finished: boolean;
    readonly outcome: 'side_win' | 'draw' | null;
    readonly winnerSideNo: number | null;
  } {
    const isConcurrentGuess =
      params.gameKey === 'draw-and-guess' && params.action['type'] === 'submit_guess';
    if (!isConcurrentGuess && params.expectedStateVersion !== params.currentStateVersion) {
      throw new DomainException(
        'MATCH_STATE_VERSION_CONFLICT',
        'Bàn chơi vừa có nước đi mới, đang đồng bộ lại trạng thái.',
        HttpStatus.CONFLICT,
      );
    }

    if (params.actorSideNo === null || params.actorSideNo < 1) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Bạn đang ở chế độ ngồi xem, không phải người chơi trong ván này.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (params.gameKey === 'caro') {
      if (params.actorSideNo !== 1 && params.actorSideNo !== 2) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Bàn Cờ Caro chỉ gồm 2 người chơi.',
          HttpStatus.FORBIDDEN,
        );
      }

      const state = params.currentState as CaroPublicState;
      if (state.activeSide !== params.actorSideNo) {
        throw new DomainException(
          'MATCH_ACTION_OUT_OF_TURN',
          'Chưa đến lượt đánh của bạn.',
          HttpStatus.CONFLICT,
        );
      }

      const transition = applyCaroMove(state, params.actorSideNo, params.action);
      if (!transition.ok) {
        throw new DomainException(
          'MATCH_ACTION_INVALID',
          transition.reason,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }

      return {
        nextState: transition.nextState as unknown as Record<string, unknown>,
        nextStateVersion: params.currentStateVersion + 1,
        nextActiveSideNo: transition.finished ? null : transition.nextState.activeSide,
        finished: transition.finished,
        outcome: transition.outcome,
        winnerSideNo: transition.winnerSideNo,
      };
    }

    if (params.gameKey === 'co-ca-ngua') {
      const state = params.currentState as CoCaNguaPublicState;
      if (params.actorSideNo > state.playerCount) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Bạn không nằm trong danh sách ghế chơi của ván này.',
          HttpStatus.FORBIDDEN,
        );
      }
      if (state.activeSide !== params.actorSideNo) {
        throw new DomainException(
          'MATCH_ACTION_OUT_OF_TURN',
          'Chưa tới lượt của bạn.',
          HttpStatus.CONFLICT,
        );
      }

      const serverDice = params.forcedDiceForTest ?? randomInt(1, 7);
      const transition = applyCoCaNguaAction(state, params.actorSideNo, params.action, serverDice);
      if (!transition.ok) {
        throw new DomainException(
          'MATCH_ACTION_INVALID',
          transition.reason,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }

      return {
        nextState: transition.nextState as unknown as Record<string, unknown>,
        nextStateVersion: params.currentStateVersion + 1,
        nextActiveSideNo: transition.finished ? null : transition.nextState.activeSide,
        finished: transition.finished,
        outcome: transition.outcome,
        winnerSideNo: transition.winnerSideNo,
      };
    }

    if (params.gameKey === 'uno' || params.gameKey === 'exploding-kittens') {
      const isUno = params.gameKey === 'uno';
      const playerCount = (params.currentState as { playerCount: number }).playerCount;
      if (params.actorSideNo > playerCount) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Bạn không nằm trong danh sách ghế chơi của ván này.',
          HttpStatus.FORBIDDEN,
        );
      }
      if (
        !isUno &&
        params.action['type'] === 'resolve_pending_action' &&
        !params.allowServerOnlyActions
      ) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Chỉ hệ thống mới được chốt kết thúc cửa sổ chờ lá Không!.',
          HttpStatus.FORBIDDEN,
        );
      }
      const transition = isUno
        ? applyUnoAction(
            params.currentState as UnoAuthoritativeState,
            params.actorSideNo,
            params.action,
          )
        : applyExplodingKittensAction(
            params.currentState as ExplodingKittensAuthoritativeState,
            params.actorSideNo,
            params.action,
          );
      if (!transition.ok) {
        throw new DomainException(
          'MATCH_ACTION_INVALID',
          transition.reason,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      return {
        nextState: transition.nextState as unknown as Record<string, unknown>,
        nextStateVersion: params.currentStateVersion + 1,
        nextActiveSideNo: transition.finished
          ? null
          : (transition.nextState as { activeSide: number }).activeSide,
        finished: transition.finished,
        outcome: transition.outcome,
        winnerSideNo: transition.winnerSideNo,
      };
    }

    if (params.gameKey === 'draw-and-guess') {
      const state = params.currentState as DrawAndGuessAuthoritativeState;
      if (params.actorSideNo > state.playerCount) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Bạn không nằm trong danh sách ghế chơi của ván này.',
          HttpStatus.FORBIDDEN,
        );
      }
      const actionType = params.action['type'];
      if (
        (actionType === 'reveal_hint' || actionType === 'advance_phase') &&
        !params.allowServerOnlyActions
      ) {
        throw new DomainException(
          'ROLE_FORBIDDEN',
          'Chỉ hệ thống mới được điều khiển gợi ý và chuyển lượt.',
          HttpStatus.FORBIDDEN,
        );
      }
      const onlineWords = this.drawWordService?.getCachedOnlineWords() ?? [];
      const transition = applyDrawAndGuessAction(
        state,
        params.actorSideNo,
        params.action,
        params.nowMs ?? Date.now(),
        onlineWords,
      );
      if (!transition.ok) {
        throw new DomainException(
          'MATCH_ACTION_INVALID',
          transition.reason,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      return {
        nextState: transition.nextState as unknown as Record<string, unknown>,
        nextStateVersion: params.currentStateVersion + 1,
        nextActiveSideNo: transition.finished ? null : transition.nextState.activeSide,
        finished: transition.finished,
        outcome: transition.outcome,
        winnerSideNo: transition.winnerSideNo,
      };
    }

    throw new DomainException(
      'GAME_MODE_INCOMPATIBLE',
      `MatchEngine không hỗ trợ trò chơi ${params.gameKey}.`,
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  buildRoundPairings<TParticipant>(
    orderedParticipants: readonly TParticipant[],
  ): BracketPairing<TParticipant>[] {
    const pairings: BracketPairing<TParticipant>[] = [];
    let matchNumber = 1;
    for (let i = 0; i < orderedParticipants.length; i += 2) {
      const p1 = orderedParticipants[i]!;
      const p2 = orderedParticipants[i + 1] ?? null;
      pairings.push({
        matchNumber,
        side1: p1,
        side2: p2,
        isBye: p2 === null,
      });
      matchNumber += 1;
    }
    return pairings;
  }
}
