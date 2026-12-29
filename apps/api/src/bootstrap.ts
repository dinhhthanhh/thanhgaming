import { type INestApplication, RequestMethod } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Express } from 'express';
import { json, urlencoded } from 'express';
import type { ServerOptions } from 'socket.io';
import { ApiExceptionFilter } from './common/filters/api-exception.filter.js';
import { requestIdMiddleware } from './common/http/request-context.js';
import type { ApiEnvConfig } from './config/env.config.js';

class ConfiguredSocketIoAdapter extends IoAdapter {
  constructor(
    app: INestApplication,
    private readonly corsOrigins: readonly string[],
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions) {
    const merged: Partial<ServerOptions> = {
      ...options,
      path: options?.path ?? '/socket.io',
      cors: {
        origin: [...this.corsOrigins],
        credentials: true,
      },
      maxHttpBufferSize: 64 * 1024,
      pingInterval: 25_000,
      pingTimeout: 20_000,
    };
    return super.createIOServer(port, merged as ServerOptions);
  }
}

export function configureNestApp(app: INestApplication, envConfig: ApiEnvConfig): void {
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.disable('x-powered-by');
  expressApp.set('trust proxy', envConfig.trustProxyHops);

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

  app.useWebSocketAdapter(new ConfiguredSocketIoAdapter(app, envConfig.corsOrigins));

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
