import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureNestApp } from './bootstrap.js';
import { API_ENV_CONFIG, type ApiEnvConfig } from './config/env.schema.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
  });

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

void bootstrap();
