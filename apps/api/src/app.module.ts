import { Global, Module } from '@nestjs/common';
import { SecurityModule } from './common/security/rate-limiter.service.js';
import { API_ENV_CONFIG, loadLocalEnvFiles, validateApiEnv } from './config/env.config.js';
import { PrismaModule } from './database/prisma.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { EnginesModule } from './modules/engines/engines.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { RealtimeBusModule } from './modules/realtime/realtime-bus.service.js';
import { RealtimeModule } from './modules/realtime/realtime.gateway.js';
import { RoomsModule } from './modules/rooms/rooms.module.js';
import { TournamentsModule } from './modules/tournaments/tournaments.module.js';

loadLocalEnvFiles();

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
    ApiEnvModule,
    PrismaModule,
    SecurityModule,
    AuditModule,
    RealtimeBusModule,
    HealthModule,
    AuthModule,
    CatalogModule,
    EnginesModule,
    RoomsModule,
    TournamentsModule,
    RealtimeModule,
  ],
})
export class AppModule {}
