import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ApiErrorEnvelopeSchema,
  LivenessResponseSchema,
  ReadinessResponseSchema,
  type DatabaseHealthCheck,
} from '@thanhgaming/contracts';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { configureNestApp } from '../bootstrap.js';
import { API_ENV_CONFIG, validateApiEnv } from '../config/env.config.js';
import { PrismaService } from '../database/prisma.module.js';

async function createTestApp(mockDbCheck: DatabaseHealthCheck): Promise<INestApplication> {
  const envConfig = validateApiEnv({ NODE_ENV: 'test' });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(API_ENV_CONFIG)
    .useValue(envConfig)
    .overrideProvider(PrismaService)
    .useValue({
      checkHealth: async () => mockDbCheck,
      onModuleDestroy: async () => undefined,
    })
    .compile();

  const app = moduleRef.createNestApplication({ bodyParser: false });
  configureNestApp(app, envConfig);
  await app.init();
  return app;
}

describe('Health endpoints & exception envelope', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('returns 200 OK liveness payload on both /api/v1/health/live and /health/live', async () => {
    app = await createTestApp({
      status: 'not_configured',
      latencyMs: null,
      reason: 'DATABASE_NOT_CONFIGURED',
    });

    const server = app.getHttpServer();

    for (const path of ['/api/v1/health/live', '/health/live']) {
      const res = await request(server).get(path).expect(200);
      expect(res.headers['x-request-id']).toBeDefined();
      const parsed = LivenessResponseSchema.safeParse(res.body);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.data.status).toBe('ok');
        expect(parsed.data.data.service).toBe('thanhgaming-api');
      }
    }
  });

  it('returns 503 Service Unavailable when database is not configured', async () => {
    app = await createTestApp({
      status: 'not_configured',
      latencyMs: null,
      reason: 'DATABASE_NOT_CONFIGURED',
    });

    const res = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
    const parsed = ReadinessResponseSchema.safeParse(res.body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.data.status).toBe('not_ready');
      expect(parsed.data.data.checks.database.status).toBe('not_configured');
    }
  });

  it('returns 200 OK when database readiness check succeeds across all readiness aliases', async () => {
    app = await createTestApp({
      status: 'up',
      latencyMs: 3.4,
    });

    for (const path of ['/health', '/health/ready', '/api/v1/health', '/api/v1/health/ready']) {
      const res = await request(app.getHttpServer()).get(path).expect(200);
      const parsed = ReadinessResponseSchema.safeParse(res.body);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.data.status).toBe('ready');
        expect(parsed.data.data.checks.database.status).toBe('up');
      }
    }
  });

  it('formats unknown routes and malformed JSON bodies using canonical ApiErrorEnvelope (never 500)', async () => {
    app = await createTestApp({
      status: 'up',
      latencyMs: 1.2,
    });

    const customRequestId = '550e8400-e29b-41d4-a716-446655440000';
    const notFoundRes = await request(app.getHttpServer())
      .get('/api/v1/unknown-route')
      .set('x-request-id', customRequestId)
      .expect(404);

    expect(notFoundRes.headers['x-request-id']).toBe(customRequestId);
    const parsed404 = ApiErrorEnvelopeSchema.safeParse(notFoundRes.body);
    expect(parsed404.success).toBe(true);
    if (parsed404.success) {
      expect(parsed404.data.error.code).toBe('NOT_FOUND');
      expect(parsed404.data.error.requestId).toBe(customRequestId);
    }

    const malformedJsonRes = await request(app.getHttpServer())
      .post('/api/v1/rooms/join')
      .set('Content-Type', 'application/json')
      .send('{broken_json')
      .expect(400);

    const parsed400 = ApiErrorEnvelopeSchema.safeParse(malformedJsonRes.body);
    expect(parsed400.success).toBe(true);
    if (parsed400.success) {
      expect(parsed400.data.error.code).toBe('VALIDATION_ERROR');
    }
  });
});
