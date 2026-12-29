import { Global, Module } from '@nestjs/common';
import { DrawWordService } from './draw-word.service.js';
import { EliminationEngineService } from './elimination-engine.service.js';
import { GameRegistryService } from './game-registry.service.js';
import { MatchEngineService } from './match-engine.service.js';
import { ScoreEngineService } from './score-engine.service.js';

@Global()
@Module({
  providers: [
    DrawWordService,
    GameRegistryService,
    MatchEngineService,
    EliminationEngineService,
    ScoreEngineService,
  ],
  exports: [
    DrawWordService,
    GameRegistryService,
    MatchEngineService,
    EliminationEngineService,
    ScoreEngineService,
  ],
})
export class EnginesModule {}
