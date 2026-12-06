import { z } from 'zod';

/**
 * Canonical high-level play mode selected BEFORE choosing games or creating a room.
 * Legacy values such as `solo` or `team` are intentionally forbidden here:
 * participant grouping belongs to `ParticipantFormatSchema`.
 */
export const PlayModeSchema = z.enum(['head_to_head', 'elimination', 'score_attack']);
export type PlayMode = z.infer<typeof PlayModeSchema>;

/**
 * Independent axis describing how participants are grouped inside a game/stage.
 */
export const ParticipantFormatSchema = z.enum([
  'solo',
  'one_vs_one',
  'two_vs_two',
  'free_for_all',
  'team_vs_team',
]);
export type ParticipantFormat = z.infer<typeof ParticipantFormatSchema>;

export const StageTypeSchema = z.enum([
  'head_to_head_bracket',
  'completion_elimination',
  'score_leaderboard',
]);
export type StageType = z.infer<typeof StageTypeSchema>;

export const EngineKindSchema = z.enum(['MatchEngine', 'EliminationEngine', 'ScoreEngine']);
export type EngineKind = z.infer<typeof EngineKindSchema>;

export const GameExecutionModelSchema = z.enum([
  'server_authoritative_turn_based',
  'server_authoritative_realtime',
  'client_completion_verified',
  'client_timed_verified',
]);
export type GameExecutionModel = z.infer<typeof GameExecutionModelSchema>;

export const ResultValidationStrategySchema = z.enum([
  'server_authoritative',
  'seeded_action_replay',
  'deterministic_replay',
  'plausibility_checks',
]);
export type ResultValidationStrategy = z.infer<typeof ResultValidationStrategySchema>;

export const PlatformRoleSchema = z.enum(['admin', 'super_admin']);
export type PlatformRole = z.infer<typeof PlatformRoleSchema>;

export const RoomVisibilitySchema = z.enum(['private', 'unlisted', 'public']);
export type RoomVisibility = z.infer<typeof RoomVisibilitySchema>;

export const RoomStatusSchema = z.enum([
  'draft',
  'waiting',
  'running',
  'finished',
  'cancelled',
  'expired',
]);
export type RoomStatus = z.infer<typeof RoomStatusSchema>;

export const RoomMemberRoleSchema = z.enum(['owner', 'co_host', 'referee', 'player', 'spectator']);
export type RoomMemberRole = z.infer<typeof RoomMemberRoleSchema>;

export const RoomMemberStatusSchema = z.enum(['active', 'left', 'kicked', 'banned']);
export type RoomMemberStatus = z.infer<typeof RoomMemberStatusSchema>;

export const TournamentStatusSchema = z.enum([
  'draft',
  'registration_open',
  'ready',
  'running',
  'completed',
  'cancelled',
]);
export type TournamentStatus = z.infer<typeof TournamentStatusSchema>;

export const StageStatusSchema = z.enum([
  'draft',
  'ready',
  'countdown',
  'running',
  'paused',
  'closing',
  'completed',
  'cancelled',
]);
export type StageStatus = z.infer<typeof StageStatusSchema>;
