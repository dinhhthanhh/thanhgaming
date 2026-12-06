import {
  Controller,
  Get,
  HttpStatus,
  Inject,
  Injectable,
  Module,
  Param,
  Query,
  Req,
} from '@nestjs/common';
import {
  type GameCatalogItem,
  GameListQuerySchema,
  type GameListResponse,
  type GameVersionDetailResponse,
  PLAY_MODE_CATALOG,
  type PlayModesListResponse,
} from '@thanhgaming/contracts';
import { DomainException, parseWithSchema } from '../../common/errors/domain.exception.js';
import {
  getOrCreateRequestId,
  type RequestWithContext,
} from '../../common/http/request-context.js';
import { PrismaService } from '../../database/prisma.module.js';

function toJsonObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

@Injectable()
export class CatalogService {
  constructor(@Inject(PrismaService) private readonly prismaService: PrismaService) {}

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

    const items: GameCatalogItem[] = slice.map((row) => ({
      gameVersionId: row.id,
      gameKey: row.game.gameKey,
      version: row.version,
      name: row.game.name,
      description: row.game.description,
      category: row.game.category,
      thumbnailUrl: row.game.thumbnailUrl,
      supportedPlayModes: row.supportedPlayModes,
      supportedFormats: row.supportedFormats,
      minPlayers: row.minPlayers,
      maxPlayers: row.maxPlayers,
      executionModel: row.executionModel,
      validationStrategy: row.validationStrategy,
      configSchema: toJsonObject(row.configSchema),
      defaultConfig: toJsonObject(row.defaultConfig),
    }));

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

    return {
      gameVersionId: row.id,
      gameKey: row.game.gameKey,
      version: row.version,
      name: row.game.name,
      description: row.game.description,
      category: row.game.category,
      thumbnailUrl: row.game.thumbnailUrl,
      supportedPlayModes: row.supportedPlayModes,
      supportedFormats: row.supportedFormats,
      minPlayers: row.minPlayers,
      maxPlayers: row.maxPlayers,
      executionModel: row.executionModel,
      validationStrategy: row.validationStrategy,
      configSchema: toJsonObject(row.configSchema),
      defaultConfig: toJsonObject(row.defaultConfig),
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
