import {
  Controller,
  Get,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnModuleInit,
  Param,
  Query,
  Req,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  BUILTIN_GAME_MANIFESTS,
  type GameCatalogItem,
  GameListQuerySchema,
  type GameListResponse,
  type GameVersionDetailResponse,
  PLAY_MODE_CATALOG,
  type PlayModesListResponse,
  getBuiltinManifestByKey,
} from '@thanhgaming/contracts';
import { DomainException, parseWithSchema } from '../../common/errors/domain.exception.js';
import {
  getOrCreateRequestId,
  type RequestWithContext,
} from '../../common/http/request-context.js';
import { API_ENV_CONFIG, type ApiEnvConfig } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.module.js';

function toJsonObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

@Injectable()
export class CatalogService implements OnModuleInit {
  private readonly logger = new Logger(CatalogService.name);

  constructor(
    @Inject(PrismaService) private readonly prismaService: PrismaService,
    @Inject(API_ENV_CONFIG) private readonly envConfig: ApiEnvConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.envConfig.isDatabaseConfigured) {
      return;
    }
    try {
      await this.seedBuiltinCatalog();
    } catch (err) {
      this.logger.warn(
        `Skipped automatic game catalog seed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    }
  }

  async seedBuiltinCatalog(): Promise<void> {
    await Promise.all(
      BUILTIN_GAME_MANIFESTS.map(async (manifest) => {
        const game = await this.prismaService.db.game.upsert({
          where: { gameKey: manifest.gameKey },
          update: {
            name: manifest.name,
            description: manifest.description,
            category: manifest.category,
            isActive: true,
          },
          create: {
            gameKey: manifest.gameKey,
            name: manifest.name,
            description: manifest.description,
            category: manifest.category,
            isActive: true,
          },
          select: { id: true },
        });

        await this.prismaService.db.gameVersion.upsert({
          where: {
            gameId_version: {
              gameId: game.id,
              version: manifest.version,
            },
          },
          update: {
            supportedPlayModes: [...manifest.supportedPlayModes],
            supportedFormats: [...manifest.supportedFormats],
            executionModel: manifest.executionModel,
            validationStrategy: manifest.validationStrategy,
            minPlayers: manifest.minPlayers,
            maxPlayers: manifest.maxPlayers,
            requiresRealtimeSync: manifest.requiresRealtimeSync,
            configSchema: manifest.configSchema as Prisma.InputJsonObject,
            defaultConfig: manifest.defaultConfig as Prisma.InputJsonObject,
            isPublished: true,
          },
          create: {
            gameId: game.id,
            version: manifest.version,
            supportedPlayModes: [...manifest.supportedPlayModes],
            supportedFormats: [...manifest.supportedFormats],
            executionModel: manifest.executionModel,
            validationStrategy: manifest.validationStrategy,
            minPlayers: manifest.minPlayers,
            maxPlayers: manifest.maxPlayers,
            requiresRealtimeSync: manifest.requiresRealtimeSync,
            configSchema: manifest.configSchema as Prisma.InputJsonObject,
            resultSchema: {},
            defaultConfig: manifest.defaultConfig as Prisma.InputJsonObject,
            clientEntry: `@thanhgaming/games/${manifest.gameKey}`,
            isPublished: true,
            publishedAt: new Date(),
          },
        });
      }),
    );
  }

  async listCompatibleGames(rawQuery: unknown): Promise<{
    readonly items: GameCatalogItem[];
    readonly nextCursor: string | null;
  }> {
    const query = parseWithSchema(GameListQuerySchema, rawQuery);

    const rows = await this.prismaService.db.gameVersion.findMany({
      where: {
        isPublished: true,
        supportedPlayModes: { has: query.playMode },
        game: { isActive: true },
      },
      include: {
        game: {
          select: {
            gameKey: true,
            name: true,
            description: true,
            category: true,
            thumbnailUrl: true,
          },
        },
      },
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > query.limit;
    const slice = hasMore ? rows.slice(0, query.limit) : rows;
    const nextCursor = hasMore ? (slice[slice.length - 1]?.id ?? null) : null;

    const items: GameCatalogItem[] = slice.map((row) => {
      const builtin = getBuiltinManifestByKey(row.game.gameKey);
      return {
        gameVersionId: row.id,
        gameKey: row.game.gameKey,
        version: row.version,
        name: row.game.name,
        description: row.game.description,
        category: row.game.category,
        experienceCategory: builtin?.experienceCategory,
        thumbnailUrl: row.game.thumbnailUrl,
        supportedPlayModes: row.supportedPlayModes,
        supportedFormats: row.supportedFormats,
        minPlayers: row.minPlayers,
        maxPlayers: row.maxPlayers,
        executionModel: row.executionModel,
        validationStrategy: row.validationStrategy,
        configSchema: toJsonObject(row.configSchema),
        defaultConfig: toJsonObject(row.defaultConfig),
        uiConfigFields: builtin ? [...builtin.uiConfigFields] : [],
      };
    });

    return { items, nextCursor };
  }

  async getPublishedGameVersion(gameKey: string, version: string): Promise<GameCatalogItem> {
    const row = await this.prismaService.db.gameVersion.findFirst({
      where: {
        version,
        isPublished: true,
        game: { gameKey, isActive: true },
      },
      include: {
        game: {
          select: {
            gameKey: true,
            name: true,
            description: true,
            category: true,
            thumbnailUrl: true,
          },
        },
      },
    });

    if (!row) {
      throw new DomainException(
        'NOT_FOUND',
        'Không tìm thấy phiên bản game đã xuất bản.',
        HttpStatus.NOT_FOUND,
      );
    }

    const builtin = getBuiltinManifestByKey(row.game.gameKey);
    return {
      gameVersionId: row.id,
      gameKey: row.game.gameKey,
      version: row.version,
      name: row.game.name,
      description: row.game.description,
      category: row.game.category,
      experienceCategory: builtin?.experienceCategory,
      thumbnailUrl: row.game.thumbnailUrl,
      supportedPlayModes: row.supportedPlayModes,
      supportedFormats: row.supportedFormats,
      minPlayers: row.minPlayers,
      maxPlayers: row.maxPlayers,
      executionModel: row.executionModel,
      validationStrategy: row.validationStrategy,
      configSchema: toJsonObject(row.configSchema),
      defaultConfig: toJsonObject(row.defaultConfig),
      uiConfigFields: builtin ? [...builtin.uiConfigFields] : [],
    };
  }
}

@Controller()
export class CatalogController {
  constructor(@Inject(CatalogService) private readonly catalogService: CatalogService) {}

  @Get('play-modes')
  listPlayModes(@Req() req: RequestWithContext): PlayModesListResponse {
    return {
      data: [...PLAY_MODE_CATALOG],
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }

  @Get('games')
  async listGames(
    @Query() query: Record<string, unknown>,
    @Req() req: RequestWithContext,
  ): Promise<GameListResponse> {
    const page = await this.catalogService.listCompatibleGames(query);
    return {
      data: page.items,
      nextCursor: page.nextCursor,
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }

  @Get('games/:gameKey/versions/:version')
  async getGameVersion(
    @Param('gameKey') gameKey: string,
    @Param('version') version: string,
    @Req() req: RequestWithContext,
  ): Promise<GameVersionDetailResponse> {
    const detail = await this.catalogService.getPublishedGameVersion(gameKey, version);
    return {
      data: detail,
      meta: { requestId: getOrCreateRequestId(req) },
    };
  }
}

@Module({
  controllers: [CatalogController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
