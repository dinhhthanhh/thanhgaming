import { z } from 'zod';
import { createMulberry32 } from './prng.js';

export const FlappyBirdConfigSchema = z.object({
  pipeGap: z.number().int().min(110).max(170).default(142),
  pipeSpeed: z.number().min(1.8).max(4.5).default(2.5),
});
export type FlappyBirdConfig = z.infer<typeof FlappyBirdConfigSchema>;

export const FlappyBirdSubmissionSchema = z.object({
  score: z.number().int().min(0).max(999),
  flaps: z.number().int().min(0).max(10_000),
  clientDurationMs: z.number().int().min(100).max(600_000),
});
export type FlappyBirdSubmission = z.infer<typeof FlappyBirdSubmissionSchema>;

/**
 * Deterministically computes the vertical center Y (in a 420px-tall canvas)
 * for pipe `pipeIndex` so all players in the same stage face identical pipes.
 */
export function getFlappyPipeCenterY(publicSeed: string, pipeIndex: number): number {
  const rand = createMulberry32(`${publicSeed}:pipe:${pipeIndex}`);
  const minCenter = 105;
  const maxCenter = 315;
  return Math.round(minCenter + rand() * (maxCenter - minCenter));
}

/**
 * Plausibility verification for Score Attack prototype (`flappy-bird`).
 * Note on trust boundary (SPECIFICATION §18.2): client-timed arcade games cannot
 * prevent skilled bot automation completely; server enforces attempt deadlines,
 * physical minimum pipe-crossing cadence (~900ms per pipe), and flap bounds.
 */
export function verifyFlappyBirdSubmission(params: {
  readonly rawSubmission: unknown;
  readonly serverElapsedMs: number;
}):
  | {
      readonly valid: true;
      readonly verifiedScore: number;
      readonly flaps: number;
      readonly durationMs: number;
    }
  | { readonly valid: false; readonly reason: string } {
  const parsed = FlappyBirdSubmissionSchema.safeParse(params.rawSubmission);
  if (!parsed.success) {
    return { valid: false, reason: 'Dữ liệu điểm số gửi lên không hợp lệ.' };
  }

  const { score, flaps, clientDurationMs } = parsed.data;
  if (score > 0 && flaps < 1) {
    return { valid: false, reason: 'Số lần vỗ cánh không khớp với điểm số.' };
  }

  // At default pipe spacing/speed, crossing 1 pipe takes ~1.3s; enforce >= 850ms/pipe bound
  const minPhysicalDurationMs = score * 850;
  const effectiveDurationMs = Math.min(params.serverElapsedMs + 2_000, clientDurationMs + 1_500);
  if (score >= 3 && effectiveDurationMs < minPhysicalDurationMs) {
    return { valid: false, reason: 'Tốc độ ghi điểm vượt ngưỡng vật lý hợp lệ của trò chơi.' };
  }

  return {
    valid: true,
    verifiedScore: score,
    flaps,
    durationMs: Math.max(100, Math.min(params.serverElapsedMs, clientDurationMs)),
  };
}
