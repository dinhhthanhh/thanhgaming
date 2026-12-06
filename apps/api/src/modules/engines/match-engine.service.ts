import { HttpStatus, Injectable } from '@nestjs/common';
import {
  type CaroPublicState,
  applyCaroMove,
  createInitialCaroState,
} from '@thanhgaming/contracts';
import { DomainException } from '../../common/errors/domain.exception.js';

export interface BracketPairing<TParticipant> {
  readonly matchNumber: number;
  readonly side1: TParticipant;
  readonly side2: TParticipant | null;
  readonly isBye: boolean;
}

@Injectable()
export class MatchEngineService {
  createInitialState(gameKey: string, gameConfig: unknown): Record<string, unknown> {
    if (gameKey !== 'caro') {
      throw new DomainException(
        'GAME_MODE_INCOMPATIBLE',
        `MatchEngine không hỗ trợ trò chơi ${gameKey}.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return createInitialCaroState(gameConfig) as unknown as Record<string, unknown>;
  }

  validateAndApplyAction(params: {
    readonly gameKey: string;
    readonly currentState: unknown;
    readonly currentStateVersion: number;
    readonly expectedStateVersion: number;
    readonly actorSideNo: number | null;
    readonly action: Record<string, unknown>;
  }): {
    readonly nextState: Record<string, unknown>;
    readonly nextStateVersion: number;
    readonly finished: boolean;
    readonly outcome: 'side_win' | 'draw' | null;
    readonly winnerSideNo: 1 | 2 | null;
  } {
    if (params.gameKey !== 'caro') {
      throw new DomainException(
        'GAME_MODE_INCOMPATIBLE',
        `MatchEngine không hỗ trợ trò chơi ${params.gameKey}.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    if (params.expectedStateVersion !== params.currentStateVersion) {
      throw new DomainException(
        'MATCH_STATE_VERSION_CONFLICT',
        'Bàn cờ vừa có nước đi mới, đang đồng bộ lại trạng thái.',
        HttpStatus.CONFLICT,
      );
    }

    if (params.actorSideNo !== 1 && params.actorSideNo !== 2) {
      throw new DomainException(
        'ROLE_FORBIDDEN',
        'Bạn không phải người chơi trong cặp đấu này.',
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
      finished: transition.finished,
      outcome: transition.outcome,
      winnerSideNo: transition.winnerSideNo,
    };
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
