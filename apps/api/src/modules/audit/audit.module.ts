import { Global, Inject, Injectable, Module } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.module.js';

export interface CreateAuditLogInput {
  readonly actorPlayerId?: string | null;
  readonly actorAuthUserId?: string | null;
  readonly actorType: 'player' | 'admin' | 'system';
  readonly roomId?: string | null;
  readonly tournamentId?: string | null;
  readonly stageId?: string | null;
  readonly action: string;
  readonly reason?: string | null;
  readonly metadata?: Prisma.InputJsonObject;
  readonly requestId?: string | null;
}

@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly prismaService: PrismaService) {}

  async record(input: CreateAuditLogInput, tx?: Prisma.TransactionClient): Promise<void> {
    const writer = tx ?? this.prismaService.db;
    await writer.auditLog.create({
      data: {
        actorPlayerId: input.actorPlayerId ?? null,
        actorAuthUserId: input.actorAuthUserId ?? null,
        actorType: input.actorType,
        roomId: input.roomId ?? null,
        tournamentId: input.tournamentId ?? null,
        stageId: input.stageId ?? null,
        action: input.action,
        reason: input.reason ?? null,
        metadata: input.metadata ?? {},
        requestId: input.requestId ?? null,
      },
    });
  }
}

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
