import { Controller, Get, Inject, Req, Res } from '@nestjs/common';
import type { LivenessResponse, ReadinessResponse } from '@thanhgaming/contracts';
import type { Response } from 'express';
import { getOrCreateRequestId, type RequestWithContext } from '../common/request-id.js';
import { HealthService } from './health.service.js';

@Controller()
export class HealthController {
  constructor(@Inject(HealthService) private readonly healthService: HealthService) {}

  @Get(['health/live', 'api/v1/health/live'])
  getLive(@Req() req: RequestWithContext): LivenessResponse {
    const requestId = getOrCreateRequestId(req);
    return {
      data: this.healthService.getLiveness(),
      meta: { requestId },
    };
  }

  @Get(['health', 'api/v1/health', 'health/ready', 'api/v1/health/ready'])
  async getReady(
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReadinessResponse> {
    const requestId = getOrCreateRequestId(req);
    const readiness = await this.healthService.getReadiness();
    res.status(readiness.httpStatus);
    return {
      data: readiness.data,
      meta: { requestId },
    };
  }
}
