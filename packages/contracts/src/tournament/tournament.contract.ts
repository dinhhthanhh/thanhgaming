import { z } from 'zod';
import { createApiSuccessEnvelopeSchema } from '../common/api-envelope.js';
import { ParticipantFormatSchema } from '../common/enums.js';
import { StageBriefSchema } from '../realtime/realtime.contract.js';

export const AdvancementRuleSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('top_n'),
    value: z.number().int().min(1).max(1000),
  }),
  z.object({
    type: z.literal('top_percent'),
    value: z.number().min(1).max(100),
  }),
  z.object({
    type: z.literal('bracket_winner'),
  }),
]);
export type AdvancementRule = z.infer<typeof AdvancementRuleSchema>;

export const ScoreAggregationSchema = z.enum(['best', 'sum', 'average']);
export type ScoreAggregation = z.infer<typeof ScoreAggregationSchema>;

export const CreateStageRequestSchema = z.object({
  name: z.string().trim().min(1, 'Tên vòng đấu không được để trống.').max(160),
  gameVersionId: z.string().uuid(),
  participantFormat: ParticipantFormatSchema,
  durationSeconds: z.coerce.number().int().min(30).max(1800).default(180),
  maxAttempts: z.coerce.number().int().min(1).max(10).default(1),
  gameConfig: z.record(z.string(), z.unknown()).default({}),
  advancementRule: AdvancementRuleSchema.optional(),
  scoreAggregation: ScoreAggregationSchema.optional(),
});
export type CreateStageRequest = z.infer<typeof CreateStageRequestSchema>;

export const StartStageRequestSchema = z.object({
  countdownSeconds: z.coerce.number().int().min(0).max(30).default(3),
});
export type StartStageRequest = z.infer<typeof StartStageRequestSchema>;

export const StageResponseSchema = createApiSuccessEnvelopeSchema(StageBriefSchema);
export type StageResponse = z.infer<typeof StageResponseSchema>;

// Match State (Head-to-Head)
export const MatchSidePublicSchema = z.object({
  sideNo: z.number().int().min(1).max(8),
  playerId: z.string().uuid().nullable(),
  displayName: z.string(),
  isWinner: z.boolean(),
});
export type MatchSidePublic = z.infer<typeof MatchSidePublicSchema>;

export const MatchViewSchema = z.object({
  matchId: z.string().uuid(),
  stageId: z.string().uuid(),
  roundNumber: z.number().int().min(1),
  matchNumber: z.number().int().min(1),
  status: z.enum(['pending', 'ready', 'countdown', 'in_progress', 'completed', 'bye', 'cancelled']),
  outcome: z.enum(['side_win', 'draw', 'forfeit', 'no_contest']).nullable(),
  winnerSideNo: z.number().int().nullable(),
  sides: z.array(MatchSidePublicSchema),
  sessionId: z.string().uuid().nullable(),
  stateVersion: z.number().int().nonnegative(),
  activeSideNo: z.number().int().nullable(),
  activePlayerId: z.string().uuid().nullable(),
  publicState: z.record(z.string(), z.unknown()).nullable(),
  deadlineAt: z.string().datetime().nullable(),
  serverNow: z.string().datetime(),
});
export type MatchView = z.infer<typeof MatchViewSchema>;

export const StageMatchesResponseSchema = createApiSuccessEnvelopeSchema(z.array(MatchViewSchema));
export type StageMatchesResponse = z.infer<typeof StageMatchesResponseSchema>;

export const MatchActionRequestSchema = z.object({
  idempotencyKey: z.string().uuid(),
  expectedStateVersion: z.number().int().nonnegative(),
  action: z.record(z.string(), z.unknown()),
});
export type MatchActionRequest = z.infer<typeof MatchActionRequestSchema>;

export const MatchActionResponseSchema = createApiSuccessEnvelopeSchema(MatchViewSchema);
export type MatchActionResponse = z.infer<typeof MatchActionResponseSchema>;

// Solo Session & Attempt (Elimination & Score Attack)
export const PlayerAttemptViewSchema = z.object({
  attemptId: z.string().uuid(),
  attemptNumber: z.number().int().min(1),
  status: z.enum([
    'created',
    'started',
    'submitted',
    'validated',
    'rejected',
    'expired',
    'abandoned',
  ]),
  score: z.number().nullable(),
  elapsedMs: z.number().int().nullable(),
  movesCount: z.number().int().nullable(),
  validationMessage: z.string().nullable(),
});
export type PlayerAttemptView = z.infer<typeof PlayerAttemptViewSchema>;

export const PlayerStageSessionViewSchema = z.object({
  sessionId: z.string().uuid(),
  stageId: z.string().uuid(),
  gameKey: z.string(),
  gameName: z.string(),
  playMode: z.enum(['elimination', 'score_attack']),
  publicSeed: z.string(),
  publicConfig: z.record(z.string(), z.unknown()),
  maxAttempts: z.number().int().min(1),
  deadlineAt: z.string().datetime().nullable(),
  serverNow: z.string().datetime(),
  attempts: z.array(PlayerAttemptViewSchema),
});
export type PlayerStageSessionView = z.infer<typeof PlayerStageSessionViewSchema>;

export const PlayerStageSessionResponseSchema = createApiSuccessEnvelopeSchema(
  PlayerStageSessionViewSchema,
);
export type PlayerStageSessionResponse = z.infer<typeof PlayerStageSessionResponseSchema>;

export const StartAttemptRequestSchema = z.object({
  idempotencyKey: z.string().uuid(),
});
export type StartAttemptRequest = z.infer<typeof StartAttemptRequestSchema>;

export const StartAttemptResponseSchema = createApiSuccessEnvelopeSchema(
  z.object({
    session: PlayerStageSessionViewSchema,
    activeAttempt: PlayerAttemptViewSchema,
  }),
);
export type StartAttemptResponse = z.infer<typeof StartAttemptResponseSchema>;

export const SubmitAttemptRequestSchema = z.object({
  idempotencyKey: z.string().uuid(),
  submission: z.record(z.string(), z.unknown()),
});
export type SubmitAttemptRequest = z.infer<typeof SubmitAttemptRequestSchema>;

export const SubmitAttemptResponseSchema = createApiSuccessEnvelopeSchema(PlayerAttemptViewSchema);
export type SubmitAttemptResponse = z.infer<typeof SubmitAttemptResponseSchema>;

// Stage Leaderboard & Finalize Results
export const LeaderboardRowSchema = z.object({
  rank: z.number().int().min(1),
  playerId: z.string().uuid(),
  displayName: z.string(),
  score: z.number().nullable(),
  elapsedMs: z.number().int().nullable(),
  movesCount: z.number().int().nullable(),
  qualified: z.boolean(),
  resultStatus: z.string(),
});
export type LeaderboardRow = z.infer<typeof LeaderboardRowSchema>;

export const StageLeaderboardViewSchema = z.object({
  stageId: z.string().uuid(),
  stageStatus: z.string(),
  isFinal: z.boolean(),
  rows: z.array(LeaderboardRowSchema),
  updatedAt: z.string().datetime(),
});
export type StageLeaderboardView = z.infer<typeof StageLeaderboardViewSchema>;

export const StageLeaderboardResponseSchema = createApiSuccessEnvelopeSchema(
  StageLeaderboardViewSchema,
);
export type StageLeaderboardResponse = z.infer<typeof StageLeaderboardResponseSchema>;

// Socket Gameplay Payloads
export const SocketMatchActionPayloadSchema = z.object({
  matchId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
  expectedStateVersion: z.number().int().nonnegative(),
  action: z.record(z.string(), z.unknown()),
});
export type SocketMatchActionPayload = z.infer<typeof SocketMatchActionPayloadSchema>;
