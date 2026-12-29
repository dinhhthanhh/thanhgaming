import { z } from 'zod';

export const ApiErrorCodeSchema = z.enum([
  'PLAY_MODE_REQUIRED',
  'GAME_MODE_INCOMPATIBLE',
  'PARTICIPANT_FORMAT_UNSUPPORTED',
  'PLAYER_COUNT_OUT_OF_RANGE',
  'MATCH_ACTION_OUT_OF_TURN',
  'MATCH_STATE_VERSION_CONFLICT',
  'MATCH_ACTION_INVALID',
  'VALIDATION_ERROR',
  'AUTH_REQUIRED',
  'AUTH_TOKEN_INVALID',
  'ROLE_FORBIDDEN',
  'NOT_FOUND',
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'ROOM_CLOSED',
  'ROOM_HOST_LIMIT_EXCEEDED',
  'ROOM_PASSWORD_INVALID',
  'MEMBER_NOT_FOUND',
  'STAGE_INVALID_STATE',
  'STAGE_CONFIG_LOCKED',
  'SUBMISSION_TOO_LATE',
  'SUBMISSION_INVALID',
  'ATTEMPT_ALREADY_SUBMITTED',
  'IDEMPOTENCY_CONFLICT',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiMetaSchema = z.object({
  requestId: z.string().uuid(),
});
export type ApiMeta = z.infer<typeof ApiMetaSchema>;

export function createApiSuccessEnvelopeSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    data: dataSchema,
    meta: ApiMetaSchema,
  });
}

export function createPaginatedEnvelopeSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    data: z.array(itemSchema),
    nextCursor: z.string().nullable(),
    meta: ApiMetaSchema,
  });
}

export interface ApiSuccessEnvelope<TData> {
  readonly data: TData;
  readonly meta: ApiMeta;
}

export interface ApiPaginatedEnvelope<TItem> {
  readonly data: readonly TItem[];
  readonly nextCursor: string | null;
  readonly meta: ApiMeta;
}

export const ApiErrorBodySchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string().min(1),
  details: z.record(z.string(), z.unknown()).optional(),
  requestId: z.string().uuid(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

export const ApiErrorEnvelopeSchema = z.object({
  error: ApiErrorBodySchema,
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;
