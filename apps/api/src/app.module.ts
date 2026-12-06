import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { API_ENV_CONFIG, validateApiEnv } from './config/env.schema.js';
import { PrismaModule } from './database/prisma.module.js';
import { HealthModule } from './health/health.module.js';

@Global()
@Module({
  providers: [
    {
      provide: API_ENV_CONFIG,
      useFactory: () => validateApiEnv(process.env),
    },
  ],
  exports: [API_ENV_CONFIG],
})
class ApiEnvModule {}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        join(process.cwd(), '.env.local'),
        join(process.cwd(), '.env'),
        join(process.cwd(), '../../.env.local'),
        join(process.cwd(), '../../.env'),
      ],
    }),
    ApiEnvModule,
    PrismaModule,
    HealthModule,
  ],
})
export class AppModule {}
