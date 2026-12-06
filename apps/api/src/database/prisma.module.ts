import { Global, Inject, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { DatabaseHealthCheck } from '@thanhgaming/contracts';
import { API_ENV_CONFIG, type ApiEnvConfig } from '../config/env.config.js';

const HEALTH_QUERY_TIMEOUT_MS = 3_000;

@Injectable()
export class PrismaService implements OnModuleDestroy {
  private readonly client: PrismaClient | null;

  constructor(@Inject(API_ENV_CONFIG) private readonly envConfig: ApiEnvConfig) {
    this.client =
      envConfig.isDatabaseConfigured && envConfig.databaseUrl
        ? new PrismaClient({
            datasources: { db: { url: envConfig.databaseUrl } },
            log: envConfig.nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
          })
        : null;
  }

  get db(): PrismaClient {
    if (!this.client) {
      throw new Error('Database is not configured. Provide a valid DATABASE_URL.');
    }
    return this.client;
  }

  async checkHealth(): Promise<DatabaseHealthCheck> {
    if (!this.client || !this.envConfig.isDatabaseConfigured) {
      return {
        status: 'not_configured',
        latencyMs: null,
        reason: 'DATABASE_NOT_CONFIGURED',
      };
    }

    const startedAt = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('DATABASE_TIMEOUT')), HEALTH_QUERY_TIMEOUT_MS);
      });
      await Promise.race([this.client.$queryRaw`SELECT 1`, timeout]);
      return {
        status: 'up',
        latencyMs: Math.round((performance.now() - startedAt) * 100) / 100,
      };
    } catch {
      return {
        status: 'down',
        latencyMs: Math.round((performance.now() - startedAt) * 100) / 100,
        reason: 'DATABASE_UNREACHABLE',
      };
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.$disconnect();
    }
  }
}

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
