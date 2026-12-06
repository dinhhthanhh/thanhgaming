import { Global, HttpStatus, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { DomainException } from '../errors/domain.exception.js';
import { PasswordHasherService } from './password-hasher.js';

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

const MAX_BUCKET_ENTRIES = 10_000;
const SWEEP_INTERVAL_MS = 60_000;

@Injectable()
export class RateLimiterService implements OnModuleDestroy {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly sweepTimer: ReturnType<typeof setInterval>;

  constructor() {
    this.sweepTimer = setInterval(() => {
      this.sweepExpired(Date.now());
    }, SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  consumeOrThrow(key: string, maxRequests: number, windowMs: number, message?: string): void {
    const now = Date.now();
    const existing = this.buckets.get(key);

    if (!existing || existing.resetAtMs <= now) {
      if (this.buckets.size >= MAX_BUCKET_ENTRIES) {
        this.sweepExpired(now);
        if (this.buckets.size >= MAX_BUCKET_ENTRIES) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey !== undefined) {
            this.buckets.delete(oldestKey);
          }
        }
      }
      this.buckets.set(key, { count: 1, resetAtMs: now + windowMs });
      return;
    }

    if (existing.count >= maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000));
      throw new DomainException(
        'RATE_LIMITED',
        message ?? 'Bạn đang thao tác quá nhanh, vui lòng thử lại sau ít giây.',
        HttpStatus.TOO_MANY_REQUESTS,
        { retryAfterSeconds },
      );
    }

    existing.count += 1;
  }

  private sweepExpired(now: number): void {
    for (const [key, entry] of this.buckets) {
      if (entry.resetAtMs <= now) {
        this.buckets.delete(key);
      }
    }
  }

  onModuleDestroy(): void {
    clearInterval(this.sweepTimer);
    this.buckets.clear();
  }
}

@Global()
@Module({
  providers: [PasswordHasherService, RateLimiterService],
  exports: [PasswordHasherService, RateLimiterService],
})
export class SecurityModule {}
