import { type INestApplication, RequestMethod } from '@nestjs/common';
import type { Express } from 'express';
import { json, urlencoded } from 'express';
import { ApiExceptionFilter } from './common/filters/api-exception.filter.js';
import { requestIdMiddleware } from './common/http/request-context.js';
import type { ApiEnvConfig } from './config/env.config.js';

export function configureNestApp(app: INestApplication, envConfig: ApiEnvConfig): void {
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.disable('x-powered-by');
  expressApp.set('trust proxy', 1);

  app.use(requestIdMiddleware);
  app.use(json({ limit: '256kb' }));
  app.use(urlencoded({ extended: true, limit: '256kb' }));

  app.enableCors({
    origin: [...envConfig.corsOrigins],
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
  });

  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'api/v1/health', method: RequestMethod.GET },
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
      { path: 'api/v1/health/live', method: RequestMethod.GET },
      { path: 'api/v1/health/ready', method: RequestMethod.GET },
    ],
  });

  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();
}
