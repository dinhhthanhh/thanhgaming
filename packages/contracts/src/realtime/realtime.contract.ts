import { z } from 'zod';
import { type ApiErrorCode, createApiSuccessEnvelopeSchema } from '../common/api-envelope.js';
import {
  ParticipantFormatSchema,
  PlayModeSchema,
  StageStatusSchema,
  StageTypeSchema,
  TournamentStatusSchema,
} from '../common/enums.js';
import {
  RoomCodeSchema,
  RoomMemberPublicSchema,
  RoomSummarySchema,
  SeatChangeRequestPublicSchema,
} from '../rooms/rooms.contract.js';

export const StageBriefSchema = z.object({
  id: z.string().uuid(),
  stageNumber: z.number().int().min(1),
  name: z.string(),
  stageType: StageTypeSchema,
  participantFormat: ParticipantFormatSchema,
  status: StageStatusSchema,
  gameVersionId: z.string().uuid(),
  gameKey: z.string(),
  gameName: z.string(),
  gameVersion: z.string(),
  durationSeconds: z.number().int(),
  maxAttempts: z.number().int().min(1),
  scheduledStartAt: z.string().datetime().nullable(),
  startedAt: z.string().datetime().nullable(),
  deadlineAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
});
export type StageBrief = z.infer<typeof StageBriefSchema>;

export const TournamentBriefSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  playMode: PlayModeSchema,
  status: TournamentStatusSchema,
  currentStageNumber: z.number().int().nullable(),
  winnerPlayerId: z.string().uuid().nullable(),
  winnerDisplayName: z.string().nullable(),
  stages: z.array(StageBriefSchema),
});
export type TournamentBrief = z.infer<typeof TournamentBriefSchema>;

export const RoomSnapshotSchema = z.object({
  room: RoomSummarySchema,
  members: z.array(RoomMemberPublicSchema),
  onlinePlayerIds: z.array(z.string().uuid()),
  pendingSeatRequests: z.array(SeatChangeRequestPublicSchema).default([]),
  tournament: TournamentBriefSchema.nullable(),
  currentStage: StageBriefSchema.nullable(),
  serverNow: z.string().datetime(),
});
export type RoomSnapshot = z.infer<typeof RoomSnapshotSchema>;

export const RoomSnapshotResponseSchema = createApiSuccessEnvelopeSchema(RoomSnapshotSchema);
export type RoomSnapshotResponse = z.infer<typeof RoomSnapshotResponseSchema>;

export const SetReadyRequestSchema = z.object({
  ready: z.boolean(),
});
export type SetReadyRequest = z.infer<typeof SetReadyRequestSchema>;

// Client -> Server Socket Event Payloads
export const RoomSubscribePayloadSchema = z
  .object({
    roomId: z.string().uuid().optional(),
    roomCode: RoomCodeSchema.optional(),
    requestId: z.string().uuid().optional(),
  })
  .refine((v) => v.roomId !== undefined || v.roomCode !== undefined, {
    message: 'Cần cung cấp mã phòng hoặc ID phòng.',
  });
export type RoomSubscribePayload = z.infer<typeof RoomSubscribePayloadSchema>;

export const RoomUnsubscribePayloadSchema = z.object({
  roomId: z.string().uuid(),
});
export type RoomUnsubscribePayload = z.infer<typeof RoomUnsubscribePayloadSchema>;

export const PresencePingPayloadSchema = z.object({
  clientTime: z.string().optional(),
});
export type PresencePingPayload = z.infer<typeof PresencePingPayloadSchema>;

export const PlayerReadySetPayloadSchema = z.object({
  roomId: z.string().uuid(),
  ready: z.boolean(),
  commandId: z.string().uuid().optional(),
});
export type PlayerReadySetPayload = z.infer<typeof PlayerReadySetPayloadSchema>;

// Server -> Client Event Payloads
export const RoomMemberLeftEventSchema = z.object({
  roomId: z.string().uuid(),
  playerId: z.string().uuid(),
  reason: z.enum(['left', 'kicked', 'banned']),
});
export type RoomMemberLeftEvent = z.infer<typeof RoomMemberLeftEventSchema>;

export const RoomSeatRequestsUpdatedEventSchema = z.object({
  roomId: z.string().uuid(),
  requests: z.array(SeatChangeRequestPublicSchema),
});
export type RoomSeatRequestsUpdatedEvent = z.infer<typeof RoomSeatRequestsUpdatedEventSchema>;

export const RoomPresenceEventSchema = z.object({
  roomId: z.string().uuid(),
  playerId: z.string().uuid(),
  onlineStatus: z.enum(['online', 'offline']),
  lastSeenAt: z.string().datetime(),
});
export type RoomPresenceEvent = z.infer<typeof RoomPresenceEventSchema>;

export const QUICK_REACTION_CODES = [
  'laugh',
  'fire',
  'shock',
  'clap',
  'hurry',
  'no_boom',
  'gg',
] as const;
export const QuickReactionCodeSchema = z.enum(QUICK_REACTION_CODES);
export type QuickReactionCode = z.infer<typeof QuickReactionCodeSchema>;

export const RoomReactionPayloadSchema = z.object({
  roomId: z.string().uuid(),
  code: QuickReactionCodeSchema,
});
export type RoomReactionPayload = z.infer<typeof RoomReactionPayloadSchema>;

export const RoomReactionEventSchema = z.object({
  id: z.string().uuid(),
  roomId: z.string().uuid(),
  playerId: z.string().uuid(),
  displayName: z.string(),
  code: QuickReactionCodeSchema,
  sentAt: z.string().datetime(),
});
export type RoomReactionEvent = z.infer<typeof RoomReactionEventSchema>;

export const StageCountdownEventSchema = z.object({
  stageId: z.string().uuid(),
  scheduledStartAt: z.string().datetime(),
  serverNow: z.string().datetime(),
});
export type StageCountdownEvent = z.infer<typeof StageCountdownEventSchema>;

export const MatchPrivateStateEventSchema = z.object({
  matchId: z.string().uuid(),
  stateVersion: z.number().int().nonnegative(),
  myPrivateState: z.record(z.string(), z.unknown()).nullable(),
});
export type MatchPrivateStateEvent = z.infer<typeof MatchPrivateStateEventSchema>;

export const DrawStrokePointSchema = z.tuple([
  z.number().int().min(0).max(1000),
  z.number().int().min(0).max(1000),
]);
export type DrawStrokePoint = z.infer<typeof DrawStrokePointSchema>;

export const DrawCanvasCommandSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('stroke'),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    size: z.number().int().min(2).max(40),
    tool: z.enum(['brush', 'eraser']),
    points: z.array(DrawStrokePointSchema).min(1).max(160),
  }),
  z.object({
    kind: z.literal('fill'),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    x: z.number().int().min(0).max(1000),
    y: z.number().int().min(0).max(1000),
  }),
  z.object({
    kind: z.literal('undo'),
  }),
  z.object({
    kind: z.literal('clear'),
  }),
]);
export type DrawCanvasCommand = z.infer<typeof DrawCanvasCommandSchema>;

export const MatchDrawCommandPayloadSchema = z.object({
  matchId: z.string().uuid(),
  turnIndex: z.number().int().min(0),
  command: DrawCanvasCommandSchema,
});
export type MatchDrawCommandPayload = z.infer<typeof MatchDrawCommandPayloadSchema>;

export interface MatchDrawCommandEvent {
  readonly matchId: string;
  readonly turnIndex: number;
  readonly command: DrawCanvasCommand;
}

export const MatchDrawSyncPayloadSchema = z.object({
  matchId: z.string().uuid(),
});
export type MatchDrawSyncPayload = z.infer<typeof MatchDrawSyncPayloadSchema>;

export interface MatchDrawSyncResponse {
  readonly matchId: string;
  readonly turnIndex: number;
  readonly commands: readonly DrawCanvasCommand[];
}

export type SocketAck<TData = unknown> =
  | { readonly ok: true; readonly data: TData }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: ApiErrorCode;
        readonly message: string;
        readonly requestId: string;
      };
    };
