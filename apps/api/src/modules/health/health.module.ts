import { Controller, Get, Inject, Module, Injectable, Req, Res } from '@nestjs/common';
import type {
  LivenessData,
  LivenessResponse,
  ReadinessData,
  ReadinessResponse,
} from '@thanhgaming/contracts';
import type { Response } from 'express';
import {
  getOrCreateRequestId,
  type RequestWithContext,
} from '../../common/http/request-context.js';
import { API_ENV_CONFIG, type ApiEnvConfig } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.module.js';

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
        checks: { database: dbHealth },
      },
    };
  }
}

@Controller()
export class HealthController {
  constructor(@Inject(HealthService) private readonly healthService: HealthService) {}

  @Get(['health/live', 'api/v1/health/live'])
  getLive(@Req() req: RequestWithContext): LivenessResponse {
    return {
      data: this.healthService.getLiveness(),
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }

  @Get(['health', 'api/v1/health', 'health/ready', 'api/v1/health/ready'])
  async getReady(
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReadinessResponse> {
    const readiness = await this.healthService.getReadiness();
    res.status(readiness.httpStatus);
    return {
      data: readiness.data,
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }
}

@Module({
  controllers: [HealthController],
  providers: [HealthService],
  exports: [HealthService],
})
export class HealthModule {}
