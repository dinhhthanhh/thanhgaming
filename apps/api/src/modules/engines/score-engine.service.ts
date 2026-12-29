import { HttpStatus, Injectable } from '@nestjs/common';
import {
  type AdvancementRule,
  type ScoreAggregation,
  verifyBlockBlastSubmission,
  verifyFlappyBirdSubmission,
} from '@thanhgaming/contracts';
import { DomainException } from '../../common/errors/domain.exception.js';
import { computeAdvancementQuota } from './elimination-engine.service.js';

export interface ValidatedScoreSample {
  readonly score: number;
  readonly durationMs: number;
  readonly serverReceivedAtMs: number;
}

export interface ScoreCandidate {
  readonly stageParticipantId: string;
  readonly playerId: string;
  readonly displayName: string;
  readonly attempts: readonly ValidatedScoreSample[];
}

export interface RankedScoreEntry {
  readonly rank: number;
  readonly stageParticipantId: string;
  readonly playerId: string;
  readonly displayName: string;
  readonly aggregatedScore: number | null;
  readonly bestDurationMs: number | null;
  readonly attemptsCount: number;
  readonly qualified: boolean;
  readonly resultStatus: 'VALID' | 'DNF';
}

@Injectable()
export class ScoreEngineService {
  verifyTimedAttempt(params: {
    readonly gameKey: string;
    readonly rawSubmission: unknown;
    readonly startedAt: Date;
    readonly serverReceivedAt: Date;
    readonly deadlineAt: Date | null;
    readonly seed?: string;
    readonly gameConfig?: unknown;
  }): {
    readonly verifiedScore: number;
    readonly flaps: number;
    readonly movesCount: number | null;
    readonly durationMs: number;
  } {
    if (
      params.deadlineAt &&
      params.serverReceivedAt.getTime() > params.deadlineAt.getTime() + 2_500
    ) {
      throw new DomainException(
        'SUBMISSION_TOO_LATE',
        'Đã hết giờ ghi điểm cho vòng này.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const serverElapsedMs = Math.max(
      100,
      params.serverReceivedAt.getTime() - params.startedAt.getTime(),
    );

    if (params.gameKey === 'block-blast') {
      const check = verifyBlockBlastSubmission({
        seed: params.seed ?? 'default',
        gameConfig: params.gameConfig,
        rawSubmission: params.rawSubmission,
        serverElapsedMs,
      });

      if (!check.valid) {
        throw new DomainException(
          'SUBMISSION_INVALID',
          check.reason,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }

      return {
        verifiedScore: check.verifiedScore,
        flaps: 0,
        movesCount: check.movesCount,
        durationMs: check.durationMs,
      };
    }

    if (params.gameKey !== 'flappy-bird') {
      throw new DomainException(
        'GAME_MODE_INCOMPATIBLE',
        `ScoreEngine không hỗ trợ trò chơi ${params.gameKey}.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const check = verifyFlappyBirdSubmission({
      rawSubmission: params.rawSubmission,
      serverElapsedMs,
      gameConfig: params.gameConfig,
    });

    if (!check.valid) {
      throw new DomainException(
        'SUBMISSION_INVALID',
        check.reason,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    return {
      verifiedScore: check.verifiedScore,
      flaps: check.flaps,
      movesCount: null,
      durationMs: check.durationMs,
    };
  }

  rankParticipants(
    candidates: readonly ScoreCandidate[],
    aggregation: ScoreAggregation,
    advancementRule: AdvancementRule,
  ): RankedScoreEntry[] {
    const quota = computeAdvancementQuota(candidates.length, advancementRule);

    const computed = candidates.map((c) => {
      if (c.attempts.length === 0) {
        return {
          ...c,
          hasScore: false,
          aggregatedScore: null as number | null,
          bestDurationMs: null as number | null,
          earliestReceivedMs: Number.MAX_SAFE_INTEGER,
        };
      }

      const scores = c.attempts.map((a) => a.score);
      const rawAgg =
        aggregation === 'sum'
          ? scores.reduce((acc, v) => acc + v, 0)
          : aggregation === 'average'
            ? scores.reduce((acc, v) => acc + v, 0) / scores.length
            : Math.max(...scores);

      const aggregatedScore = Math.round(rawAgg * 100) / 100;
      const bestDurationMs = Math.min(...c.attempts.map((a) => a.durationMs));
      const earliestReceivedMs = Math.min(...c.attempts.map((a) => a.serverReceivedAtMs));

      return {
        ...c,
        hasScore: true,
        aggregatedScore,
        bestDurationMs,
        earliestReceivedMs,
      };
    });

    computed.sort((a, b) => {
      if (a.hasScore !== b.hasScore) {
        return a.hasScore ? -1 : 1;
      }
      if (a.hasScore && b.hasScore) {
        const scoreDiff = (b.aggregatedScore ?? 0) - (a.aggregatedScore ?? 0);
        if (scoreDiff !== 0) return scoreDiff;

        const durDiff = (a.bestDurationMs ?? 0) - (b.bestDurationMs ?? 0);
        if (durDiff !== 0) return durDiff;

        const recvDiff = a.earliestReceivedMs - b.earliestReceivedMs;
        if (recvDiff !== 0) return recvDiff;
      }
      return a.stageParticipantId.localeCompare(b.stageParticipantId);
    });

    return computed.map((item, idx) => {
      const rank = idx + 1;
      const qualified = item.hasScore && rank <= quota;
      return {
        rank,
        stageParticipantId: item.stageParticipantId,
        playerId: item.playerId,
        displayName: item.displayName,
        aggregatedScore: item.aggregatedScore,
        bestDurationMs: item.bestDurationMs,
        attemptsCount: item.attempts.length,
        qualified,
        resultStatus: item.hasScore ? 'VALID' : 'DNF',
      };
    });
  }
}
