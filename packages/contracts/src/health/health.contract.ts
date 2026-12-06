import { z } from 'zod';
import { createApiSuccessEnvelopeSchema } from '../common/api-envelope.js';

export const ServiceLivenessStatusSchema = z.enum(['ok']);
export type ServiceLivenessStatus = z.infer<typeof ServiceLivenessStatusSchema>;

export const ServiceReadinessStatusSchema = z.enum(['ready', 'not_ready']);
export type ServiceReadinessStatus = z.infer<typeof ServiceReadinessStatusSchema>;

export const DatabaseCheckStatusSchema = z.enum(['up', 'down', 'not_configured']);
export type DatabaseCheckStatus = z.infer<typeof DatabaseCheckStatusSchema>;

export const LivenessDataSchema = z.object({
  status: ServiceLivenessStatusSchema,
  service: z.literal('thanhgaming-api'),
  environment: z.enum(['development', 'test', 'production']),
  uptimeSeconds: z.number().nonnegative(),
  serverNow: z.string().datetime(),
});
export type LivenessData = z.infer<typeof LivenessDataSchema>;

export const LivenessResponseSchema = createApiSuccessEnvelopeSchema(LivenessDataSchema);
export type LivenessResponse = z.infer<typeof LivenessResponseSchema>;

export const DatabaseHealthCheckSchema = z.object({
  status: DatabaseCheckStatusSchema,
  latencyMs: z.number().nonnegative().nullable(),
  reason: z.string().optional(),
});
export type DatabaseHealthCheck = z.infer<typeof DatabaseHealthCheckSchema>;

export const ReadinessDataSchema = z.object({
  status: ServiceReadinessStatusSchema,
  service: z.literal('thanhgaming-api'),
  serverNow: z.string().datetime(),
  checks: z.object({
    database: DatabaseHealthCheckSchema,
  }),
});
export type ReadinessData = z.infer<typeof ReadinessDataSchema>;

export const ReadinessResponseSchema = createApiSuccessEnvelopeSchema(ReadinessDataSchema);
export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;
