import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { API_ENV_CONFIG, type ApiEnvConfig } from '../../config/env.config.js';
import { TournamentsService } from './tournaments.service.js';

const ACTIVE_INTERVAL_MS = 950;
const IDLE_INTERVAL_MS = 15_000;
const MAX_BACKOFF_INTERVAL_MS = 60_000;

@Injectable()
export class MatchSchedulerService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private isTicking = false;
  private destroyed = false;
  private consecutiveErrors = 0;

  constructor(
    @Inject(TournamentsService) private readonly tournamentsService: TournamentsService,
    @Inject(API_ENV_CONFIG) private readonly envConfig: ApiEnvConfig,
  ) {}

  onModuleInit(): void {
    if (this.envConfig.nodeEnv === 'test' || !this.envConfig.isDatabaseConfigured) {
      return;
    }
    this.scheduleNext(ACTIVE_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNext(delayMs: number): void {
    if (this.destroyed) return;
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      void this.runTick();
    }, delayMs);
    this.timer.unref?.();
  }

  async runTick(): Promise<void> {
    if (this.isTicking) {
      this.scheduleNext(ACTIVE_INTERVAL_MS);
      return;
    }
    this.isTicking = true;
    let hasActiveWork = false;
    let nextDelayMs = IDLE_INTERVAL_MS;
    try {
      const [bots, expired, finalized] = await Promise.all([
        this.tournamentsService.processPendingBotTurns(),
        this.tournamentsService.processExpiredMatchTurns(),
        this.tournamentsService.autoFinalizeDueStages(),
      ]);
      hasActiveWork =
        bots > 0 ||
        expired > 0 ||
        finalized > 0 ||
        (await this.tournamentsService.hasActiveScheduledWork());
      this.consecutiveErrors = 0;
      nextDelayMs = hasActiveWork ? ACTIVE_INTERVAL_MS : IDLE_INTERVAL_MS;
    } catch {
      this.consecutiveErrors += 1;
      nextDelayMs = Math.min(
        MAX_BACKOFF_INTERVAL_MS,
        IDLE_INTERVAL_MS * Math.pow(2, this.consecutiveErrors - 1),
      );
    } finally {
      this.isTicking = false;
      this.scheduleNext(nextDelayMs);
    }
  }
}
