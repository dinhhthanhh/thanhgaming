import { HttpStatus, Injectable } from '@nestjs/common';
import {
  type AdvancementRule,
  verifyPikachuReplay,
  verifySlidingPuzzleReplay,
} from '@thanhgaming/contracts';
import { DomainException } from '../../common/errors/domain.exception.js';

export interface EliminationCandidate {
  readonly stageParticipantId: string;
  readonly playerId: string;
  readonly displayName: string;
  readonly completed: boolean;
  readonly elapsedMs: number | null;
  readonly movesCount: number | null;
  readonly serverReceivedAtMs: number | null;
}

export interface RankedEliminationEntry extends EliminationCandidate {
  readonly rank: number;
  readonly qualified: boolean;
  readonly resultStatus: 'VALID' | 'DNF';
}

export function computeAdvancementQuota(totalParticipants: number, rule: AdvancementRule): number {
  if (totalParticipants <= 0) {
    return 0;
  }
  if (rule.type === 'top_n') {
    return Math.min(totalParticipants, Math.max(1, rule.value));
  }
  if (rule.type === 'top_percent') {
    return Math.min(
      totalParticipants,
      Math.max(1, Math.ceil((totalParticipants * rule.value) / 100)),
    );
  }
  return 1;
}

@Injectable()
export class EliminationEngineService {
  verifyCompletion(params: {
    readonly gameKey: string;
    readonly seed: string;
    readonly gameConfig: unknown;
    readonly rawSubmission: unknown;
    readonly startedAt: Date;
    readonly serverReceivedAt: Date;
    readonly deadlineAt: Date | null;
  }): {
    readonly elapsedMs: number;
    readonly movesCount: number;
  } {
    if (
      params.deadlineAt &&
      params.serverReceivedAt.getTime() > params.deadlineAt.getTime() + 1_500
    ) {
      throw new DomainException(
        'SUBMISSION_TOO_LATE',
        'Đã hết thời gian của vòng đấu.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const replayResult =
      params.gameKey === 'sliding-puzzle'
        ? verifySlidingPuzzleReplay(params.seed, params.gameConfig, params.rawSubmission)
        : params.gameKey === 'pikachu-matching'
          ? verifyPikachuReplay(params.seed, params.gameConfig, params.rawSubmission)
          : null;

    if (!replayResult) {
      throw new DomainException(
        'GAME_MODE_INCOMPATIBLE',
        `EliminationEngine không hỗ trợ trò chơi ${params.gameKey}.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    if (!replayResult.valid) {
      throw new DomainException(
        'SUBMISSION_INVALID',
        replayResult.reason,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const elapsedMs = Math.max(1, params.serverReceivedAt.getTime() - params.startedAt.getTime());

    return {
      elapsedMs,
      movesCount: replayResult.movesCount,
    };
  }

  /**
   * Deterministic Elimination comparator:
   * 1. Completed before DNF
   * 2. Faster elapsedMs (ASC)
   * 3. Fewer movesCount (ASC)
   * 4. Earlier serverReceivedAtMs (ASC)
   * 5. Lexical stageParticipantId (ASC)
   * DNF entries never qualify (`qualified: false`).
   */
  rankParticipants(
    candidates: readonly EliminationCandidate[],
    advancementRule: AdvancementRule,
  ): RankedEliminationEntry[] {
    const quota = computeAdvancementQuota(candidates.length, advancementRule);

    const sorted = [...candidates].sort((a, b) => {
      if (a.completed !== b.completed) {
        return a.completed ? -1 : 1;
      }
      if (a.completed && b.completed) {
        const elapsedDiff =
          (a.elapsedMs ?? Number.MAX_SAFE_INTEGER) - (b.elapsedMs ?? Number.MAX_SAFE_INTEGER);
        if (elapsedDiff !== 0) return elapsedDiff;

        const movesDiff =
          (a.movesCount ?? Number.MAX_SAFE_INTEGER) - (b.movesCount ?? Number.MAX_SAFE_INTEGER);
        if (movesDiff !== 0) return movesDiff;

        const recvDiff =
          (a.serverReceivedAtMs ?? Number.MAX_SAFE_INTEGER) -
          (b.serverReceivedAtMs ?? Number.MAX_SAFE_INTEGER);
        if (recvDiff !== 0) return recvDiff;
      }
      return a.stageParticipantId.localeCompare(b.stageParticipantId);
    });

    return sorted.map((entry, idx) => {
      const rank = idx + 1;
      const qualified = entry.completed && rank <= quota;
      return {
        ...entry,
        rank,
        qualified,
        resultStatus: entry.completed ? 'VALID' : 'DNF',
      };
    });
  }
}
