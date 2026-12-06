import { Global, Module } from '@nestjs/common';
import { EliminationEngineService } from './elimination-engine.service.js';
import { GameRegistryService } from './game-registry.service.js';
import { MatchEngineService } from './match-engine.service.js';
import { ScoreEngineService } from './score-engine.service.js';

@Global()
@Module({
  providers: [
    GameRegistryService,
    MatchEngineService,
    EliminationEngineService,
    ScoreEngineService,
  ],
  exports: [GameRegistryService, MatchEngineService, EliminationEngineService, ScoreEngineService],
})
export class EnginesModule {}
