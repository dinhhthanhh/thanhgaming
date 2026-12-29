import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BUILTIN_GAME_MANIFESTS,
  type BuiltinGameManifest,
  BlockBlastConfigSchema,
  CaroConfigSchema,
  CoCaNguaConfigSchema,
  DrawAndGuessConfigSchema,
  ExplodingKittensConfigSchema,
  FlappyBirdConfigSchema,
  UnoConfigSchema,
  PikachuConfigSchema,
  type PlayMode,
  SlidingPuzzleConfigSchema,
} from '@thanhgaming/contracts';
import { DomainException } from '../../common/errors/domain.exception.js';

@Injectable()
export class GameRegistryService {
  private readonly manifestsByKey = new Map<string, BuiltinGameManifest>(
    BUILTIN_GAME_MANIFESTS.map((m) => [`${m.gameKey}@${m.version}`, m]),
  );

  getManifest(gameKey: string, version: string): BuiltinGameManifest {
    const manifest = this.manifestsByKey.get(`${gameKey}@${version}`);
    if (!manifest) {
      throw new DomainException(
        'NOT_FOUND',
        `Trò chơi ${gameKey}@${version} chưa được kích hoạt trên hệ thống.`,
        HttpStatus.NOT_FOUND,
      );
    }
    return manifest;
  }

  validateStageGameConfig(
    gameKey: string,
    version: string,
    roomPlayMode: PlayMode,
    rawConfig: unknown,
  ): Record<string, unknown> {
    const manifest = this.getManifest(gameKey, version);
    if (!manifest.supportedPlayModes.includes(roomPlayMode)) {
      throw new DomainException(
        'GAME_MODE_INCOMPATIBLE',
        'Trò chơi này không thuộc kiểu thi đấu của phòng.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const parsed = (() => {
      switch (manifest.gameKey) {
        case 'caro':
          return CaroConfigSchema.safeParse(rawConfig ?? {});
        case 'co-ca-ngua':
          return CoCaNguaConfigSchema.safeParse(rawConfig ?? {});
        case 'sliding-puzzle':
          return SlidingPuzzleConfigSchema.safeParse(rawConfig ?? {});
        case 'pikachu-matching':
          return PikachuConfigSchema.safeParse(rawConfig ?? {});
        case 'flappy-bird':
          return FlappyBirdConfigSchema.safeParse(rawConfig ?? {});
        case 'block-blast':
          return BlockBlastConfigSchema.safeParse(rawConfig ?? {});
        case 'uno':
          return UnoConfigSchema.safeParse(rawConfig ?? {});
        case 'exploding-kittens':
          return ExplodingKittensConfigSchema.safeParse(rawConfig ?? {});
        case 'draw-and-guess':
          return DrawAndGuessConfigSchema.safeParse(rawConfig ?? {});
        default:
          throw new DomainException(
            'NOT_FOUND',
            `Trò chơi ${manifest.gameKey} chưa được kích hoạt schema cấu hình.`,
            HttpStatus.NOT_FOUND,
          );
      }
    })();

    if (!parsed.success) {
      throw new DomainException(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Cấu hình trò chơi không hợp lệ.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    return parsed.data as Record<string, unknown>;
  }
}
