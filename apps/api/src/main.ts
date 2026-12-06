import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureNestApp } from './bootstrap.js';
import { API_ENV_CONFIG, type ApiEnvConfig } from './config/env.config.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const envConfig = app.get<ApiEnvConfig>(API_ENV_CONFIG);

  configureNestApp(app, envConfig);
  await app.listen(envConfig.port, '0.0.0.0');

  logger.log(
    JSON.stringify({
      event: 'api_started',
      port: envConfig.port,
      nodeEnv: envConfig.nodeEnv,
      databaseConfigured: envConfig.isDatabaseConfigured,
    }),
  );
}

bootstrap().catch((err: unknown) => {
  process.stderr.write(
    `${JSON.stringify({
      event: 'api_bootstrap_failed',
      error: err instanceof Error ? err.message : 'Unknown bootstrap failure',
    })}\n`,
  );
  process.exit(1);
});
