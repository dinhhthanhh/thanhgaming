import { Inject, Injectable } from '@nestjs/common';
import type { LivenessData, ReadinessData } from '@thanhgaming/contracts';
import { API_ENV_CONFIG, type ApiEnvConfig } from '../config/env.schema.js';
import { PrismaService } from '../database/prisma.module.js';

@Injectable()
export class HealthService {
  constructor(
    @Inject(API_ENV_CONFIG) private readonly envConfig: ApiEnvConfig,
    @Inject(PrismaService) private readonly prismaService: PrismaService,
  ) {}

  getLiveness(): LivenessData {
    return {
      status: 'ok',
      service: 'thanhgaming-api',
      environment: this.envConfig.nodeEnv,
      uptimeSeconds: Math.round(process.uptime() * 100) / 100,
      serverNow: new Date().toISOString(),
    };
  }

  async getReadiness(): Promise<{ readonly httpStatus: 200 | 503; readonly data: ReadinessData }> {
    const dbHealth = await this.prismaService.checkHealth();
    const isReady = dbHealth.status === 'up';

    return {
      httpStatus: isReady ? 200 : 503,
      data: {
        status: isReady ? 'ready' : 'not_ready',
        service: 'thanhgaming-api',
        serverNow: new Date().toISOString(),
        checks: {
          database: dbHealth,
        },
      },
    };
  }
}
