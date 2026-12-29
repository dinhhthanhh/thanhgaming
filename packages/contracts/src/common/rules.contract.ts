import { z } from 'zod';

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
