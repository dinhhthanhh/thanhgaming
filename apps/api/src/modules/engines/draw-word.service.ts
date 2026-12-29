import { Inject, Injectable } from '@nestjs/common';
import { normalizeVietnameseGuess } from '@thanhgaming/contracts';
import { API_ENV_CONFIG, type ApiEnvConfig } from '../../config/env.config.js';

const MAX_CACHE_SIZE = 60;
const FETCH_BATCH_COUNT = 3;
const FETCH_TIMEOUT_MS = 1_500;
const MIN_REFILL_INTERVAL_MS = 20_000;

const CLEAN_VIETNAMESE_TITLE_REGEX = /^[\p{L}\s]+$/u;

@Injectable()
export class DrawWordService {
  private readonly cache: string[] = [];
  private readonly seenNormalized = new Set<string>();
  private isRefilling = false;
  private lastRefillAttemptMs = 0;

  constructor(@Inject(API_ENV_CONFIG) private readonly envConfig: ApiEnvConfig) {}

  getCachedOnlineWords(): readonly string[] {
    if (
      this.envConfig.nodeEnv !== 'test' &&
      this.cache.length < 24 &&
      !this.isRefilling &&
      Date.now() - this.lastRefillAttemptMs >= MIN_REFILL_INTERVAL_MS
    ) {
      void this.refillFromOnlineSource();
    }
    return this.cache;
  }

  private async refillFromOnlineSource(): Promise<void> {
    this.isRefilling = true;
    this.lastRefillAttemptMs = Date.now();
    try {
      const results = await Promise.allSettled(
        Array.from({ length: FETCH_BATCH_COUNT }, async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
          try {
            const res = await fetch('https://vi.wikipedia.org/api/rest_v1/page/random/summary', {
              signal: controller.signal,
              headers: {
                Accept: 'application/json',
                'User-Agent': 'ThanhGamingArena/1.0 (https://github.com/dinhhthanhh/thanhgaming)',
              },
            });
            if (!res.ok) return null;
            const body = (await res.json()) as { readonly title?: unknown };
            return typeof body.title === 'string' ? body.title : null;
          } finally {
            clearTimeout(timer);
          }
        }),
      );

      for (const r of results) {
        if (r.status !== 'fulfilled' || !r.value) continue;
        const cleaned = r.value.trim().replace(/\s+/g, ' ');
        const wordParts = cleaned.split(' ');
        if (
          cleaned.length < 4 ||
          cleaned.length > 24 ||
          wordParts.length < 2 ||
          wordParts.length > 3 ||
          !CLEAN_VIETNAMESE_TITLE_REGEX.test(cleaned)
        ) {
          continue;
        }
        const norm = normalizeVietnameseGuess(cleaned);
        if (norm.length < 4 || this.seenNormalized.has(norm)) continue;
        this.seenNormalized.add(norm);
        this.cache.push(cleaned.toLowerCase());
        if (this.cache.length > MAX_CACHE_SIZE) {
          this.cache.shift();
        }
      }
    } catch {
      // Non-fatal: curated bank + combinatorial generator always guarantee unlimited words
    } finally {
      this.isRefilling = false;
    }
  }
}
