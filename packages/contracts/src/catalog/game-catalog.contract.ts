import { z } from 'zod';
import {
  createApiSuccessEnvelopeSchema,
  createPaginatedEnvelopeSchema,
} from '../common/api-envelope.js';
import {
  GameExecutionModelSchema,
  ParticipantFormatSchema,
  PlayModeSchema,
  ResultValidationStrategySchema,
} from '../common/enums.js';
import {
  GameConfigFieldDescriptorSchema,
  RoomExperienceCategorySchema,
} from '../games/manifests.js';

export const GameListQuerySchema = z.object({
  playMode: PlayModeSchema,
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type GameListQuery = z.infer<typeof GameListQuerySchema>;

export const GameCatalogItemSchema = z.object({
  gameVersionId: z.string().uuid(),
  gameKey: z.string().min(1).max(80),
  version: z.string().min(1).max(40),
  name: z.string().min(1).max(120),
  description: z.string().nullable(),
  category: z.string().nullable(),
  experienceCategory: RoomExperienceCategorySchema.optional(),
  thumbnailUrl: z.string().url().nullable(),
  supportedPlayModes: z.array(PlayModeSchema).min(1),
  supportedFormats: z.array(ParticipantFormatSchema).min(1),
  minPlayers: z.number().int().min(1),
  maxPlayers: z.number().int().min(1),
  executionModel: GameExecutionModelSchema,
  validationStrategy: ResultValidationStrategySchema,
  configSchema: z.record(z.string(), z.unknown()),
  defaultConfig: z.record(z.string(), z.unknown()),
  uiConfigFields: z.array(GameConfigFieldDescriptorSchema).default([]),
});
export type GameCatalogItem = z.infer<typeof GameCatalogItemSchema>;

export const GameListResponseSchema = createPaginatedEnvelopeSchema(GameCatalogItemSchema);
export type GameListResponse = z.infer<typeof GameListResponseSchema>;

export const GameVersionDetailResponseSchema =
  createApiSuccessEnvelopeSchema(GameCatalogItemSchema);
export type GameVersionDetailResponse = z.infer<typeof GameVersionDetailResponseSchema>;
