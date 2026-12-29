import { z } from 'zod';
import { AdvancementRuleSchema, ScoreAggregationSchema } from '../common/rules.contract.js';
import {
  DisplayNameSchema,
  PlayerIdentitySchema,
  hasForbiddenTextChars,
} from '../auth/auth.contract.js';
import {
  createApiSuccessEnvelopeSchema,
  createPaginatedEnvelopeSchema,
} from '../common/api-envelope.js';
import {
  ParticipantFormatSchema,
  PlayModeSchema,
  RoomMemberRoleSchema,
  RoomMemberStatusSchema,
  RoomStatusSchema,
  RoomVisibilitySchema,
} from '../common/enums.js';

export const RoomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(6, 'Mã phòng tối thiểu 6 ký tự.')
  .max(12, 'Mã phòng tối đa 12 ký tự.')
  .regex(/^[A-Z0-9]+$/, 'Mã phòng chỉ gồm chữ cái in hoa và chữ số.');

export const OptionalDisplayNameSchema = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined))
  .pipe(DisplayNameSchema.optional());

export const InitialRoomStageInputSchema = z.object({
  name: z.string().trim().min(1, 'Tên vòng đấu không được để trống.').max(160),
  gameVersionId: z.string().uuid(),
  participantFormat: ParticipantFormatSchema,
  durationSeconds: z.coerce.number().int().min(30).max(1800).default(180),
  maxAttempts: z.coerce.number().int().min(1).max(10).default(1),
  gameConfig: z.record(z.string(), z.unknown()).default({}),
  advancementRule: AdvancementRuleSchema.optional(),
  scoreAggregation: ScoreAggregationSchema.optional(),
});
export type InitialRoomStageInput = z.infer<typeof InitialRoomStageInputSchema>;

export const CreateRoomRequestSchema = z.object({
  playMode: PlayModeSchema,
  name: z
    .string()
    .transform((val) => val.trim().replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(1, 'Tên phòng không được để trống.')
        .max(120, 'Tên phòng tối đa 120 ký tự.')
        .refine((val) => !hasForbiddenTextChars(val), 'Tên phòng chứa ký tự không hợp lệ.'),
    ),
  hostDisplayName: OptionalDisplayNameSchema,
  description: z
    .string()
    .trim()
    .max(2000, 'Mô tả tối đa 2000 ký tự.')
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  visibility: RoomVisibilitySchema.default('private'),
  password: z
    .string()
    .min(4, 'Mật khẩu phòng tối thiểu 4 ký tự.')
    .max(128, 'Mật khẩu phòng tối đa 128 ký tự.')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  maxPlayers: z.coerce.number().int().min(1).max(10_000).optional(),
  allowGuests: z.boolean().default(true),
  allowSpectators: z.boolean().default(true),
  isBracket: z.boolean().default(false),
  turnDurationSeconds: z.coerce.number().int().min(10).max(90).default(25),
  replaceExisting: z.boolean().default(false),
  initialStages: z.array(InitialRoomStageInputSchema).max(10).optional(),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

export const JoinRoomRequestSchema = z.object({
  roomCode: RoomCodeSchema,
  password: z
    .string()
    .max(128)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  displayName: OptionalDisplayNameSchema,
  asSpectator: z.boolean().default(false),
});
export type JoinRoomRequest = z.infer<typeof JoinRoomRequestSchema>;

export const SwitchSeatRequestSchema = z.object({
  seat: z.enum(['player', 'spectator']),
});
export type SwitchSeatRequest = z.infer<typeof SwitchSeatRequestSchema>;

export const SeatChangeRequestKindSchema = z.enum(['swap_seat', 'move_to_spectator']);
export type SeatChangeRequestKind = z.infer<typeof SeatChangeRequestKindSchema>;

export const CreateSeatChangeRequestSchema = z.object({
  targetPlayerId: z.string().uuid(),
  kind: SeatChangeRequestKindSchema,
});
export type CreateSeatChangeRequest = z.infer<typeof CreateSeatChangeRequestSchema>;

export const RespondSeatChangeRequestSchema = z.object({
  decision: z.enum(['accept', 'decline']),
});
export type RespondSeatChangeRequest = z.infer<typeof RespondSeatChangeRequestSchema>;

export const SeatChangeRequestPublicSchema = z.object({
  id: z.string().uuid(),
  roomId: z.string().uuid(),
  kind: SeatChangeRequestKindSchema,
  requesterPlayerId: z.string().uuid(),
  requesterDisplayName: z.string(),
  requesterRole: RoomMemberRoleSchema,
  targetPlayerId: z.string().uuid(),
  targetDisplayName: z.string(),
  targetRole: RoomMemberRoleSchema,
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
});
export type SeatChangeRequestPublic = z.infer<typeof SeatChangeRequestPublicSchema>;

export const AddBotRequestSchema = z.object({
  displayName: OptionalDisplayNameSchema,
});
export type AddBotRequest = z.infer<typeof AddBotRequestSchema>;

export const AssignableRoomRoleSchema = z.enum(['co_host', 'referee', 'player', 'spectator']);
export type AssignableRoomRole = z.infer<typeof AssignableRoomRoleSchema>;

export const UpdateMemberRoleRequestSchema = z.object({
  role: AssignableRoomRoleSchema,
});
export type UpdateMemberRoleRequest = z.infer<typeof UpdateMemberRoleRequestSchema>;

export const ModerationActionRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
});
export type ModerationActionRequest = z.infer<typeof ModerationActionRequestSchema>;

export const RoomMembersQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type RoomMembersQuery = z.infer<typeof RoomMembersQuerySchema>;

export const RoomSeriesScoreEntrySchema = z.object({
  playerId: z.string().uuid(),
  displayName: z.string(),
  wins: z.number().int().nonnegative(),
  gamesPlayed: z.number().int().nonnegative(),
});
export type RoomSeriesScoreEntry = z.infer<typeof RoomSeriesScoreEntrySchema>;

export const RoomSummarySchema = z.object({
  id: z.string().uuid(),
  roomCode: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  playMode: PlayModeSchema,
  visibility: RoomVisibilitySchema,
  hasPassword: z.boolean(),
  status: RoomStatusSchema,
  maxPlayers: z.number().int(),
  activePlayers: z.number().int().nonnegative(),
  allowGuests: z.boolean(),
  allowSpectators: z.boolean(),
  isBracket: z.boolean().default(false),
  turnDurationSeconds: z.number().int().default(25),
  seriesScores: z.array(RoomSeriesScoreEntrySchema).default([]),
  ownerPlayerId: z.string().uuid(),
  tournamentId: z.string().uuid().nullable(),
  viewerRole: RoomMemberRoleSchema.nullable(),
  createdAt: z.string().datetime(),
});
export type RoomSummary = z.infer<typeof RoomSummarySchema>;

export const RoomMemberPublicSchema = z.object({
  memberId: z.string().uuid(),
  playerId: z.string().uuid(),
  displayName: z.string(),
  avatarUrl: z.string().url().nullable(),
  isGuest: z.boolean(),
  isBot: z.boolean().default(false),
  role: RoomMemberRoleSchema,
  status: RoomMemberStatusSchema,
  isReady: z.boolean(),
  joinedAt: z.string().datetime(),
});
export type RoomMemberPublic = z.infer<typeof RoomMemberPublicSchema>;

export const PublicRoomsQuerySchema = z.object({
  playMode: PlayModeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type PublicRoomsQuery = z.infer<typeof PublicRoomsQuerySchema>;

export const PublicRoomListItemSchema = z.object({
  id: z.string().uuid(),
  roomCode: z.string(),
  name: z.string(),
  playMode: PlayModeSchema,
  participantFormat: ParticipantFormatSchema.nullable(),
  gameKey: z.string().nullable(),
  gameName: z.string().nullable(),
  status: z.enum(['waiting', 'running']),
  hasPassword: z.boolean(),
  activePlayers: z.number().int().nonnegative(),
  maxPlayers: z.number().int().positive(),
  allowSpectators: z.boolean(),
  ownerPlayerId: z.string().uuid(),
  hostDisplayName: z.string(),
  playerNames: z.array(z.string()).default([]),
  spectatorCount: z.number().int().nonnegative().default(0),
  spectatorNames: z.array(z.string()).default([]),
  createdAt: z.string().datetime(),
});
export type PublicRoomListItem = z.infer<typeof PublicRoomListItemSchema>;

export const PublicRoomsListResponseSchema = createApiSuccessEnvelopeSchema(
  z.array(PublicRoomListItemSchema),
);
export type PublicRoomsListResponse = z.infer<typeof PublicRoomsListResponseSchema>;

export const RoomResponseSchema = createApiSuccessEnvelopeSchema(RoomSummarySchema);
export type RoomResponse = z.infer<typeof RoomResponseSchema>;

export const MyActiveRoomResponseSchema = createApiSuccessEnvelopeSchema(
  RoomSummarySchema.nullable(),
);
export type MyActiveRoomResponse = z.infer<typeof MyActiveRoomResponseSchema>;

export const JoinRoomResponseSchema = createApiSuccessEnvelopeSchema(
  z.object({
    room: RoomSummarySchema,
    player: PlayerIdentitySchema,
    membership: RoomMemberPublicSchema,
    autoSeatedAsSpectator: z.boolean().default(false),
  }),
);
export type JoinRoomResponse = z.infer<typeof JoinRoomResponseSchema>;

export const RoomMembersPageResponseSchema = createPaginatedEnvelopeSchema(RoomMemberPublicSchema);
export type RoomMembersPageResponse = z.infer<typeof RoomMembersPageResponseSchema>;

export const RoomMemberMutationResponseSchema =
  createApiSuccessEnvelopeSchema(RoomMemberPublicSchema);
export type RoomMemberMutationResponse = z.infer<typeof RoomMemberMutationResponseSchema>;

export const SeatChangeRequestResponseSchema = createApiSuccessEnvelopeSchema(
  SeatChangeRequestPublicSchema,
);
export type SeatChangeRequestResponse = z.infer<typeof SeatChangeRequestResponseSchema>;

export const SeatChangeRespondResponseSchema = createApiSuccessEnvelopeSchema(
  z.object({
    requestId: z.string().uuid(),
    decision: z.enum(['accept', 'decline']),
    updatedMembers: z.array(RoomMemberPublicSchema),
  }),
);
export type SeatChangeRespondResponse = z.infer<typeof SeatChangeRespondResponseSchema>;

export const SeatChangeCancelResponseSchema = createApiSuccessEnvelopeSchema(
  z.object({
    cancelled: z.literal(true),
    requestId: z.string().uuid(),
  }),
);
export type SeatChangeCancelResponse = z.infer<typeof SeatChangeCancelResponseSchema>;
