import type {
  GameExecutionModel,
  ParticipantFormat,
  PlayMode,
  ResultValidationStrategy,
} from '../common/enums.js';

export interface BuiltinGameManifest {
  readonly gameKey: 'caro' | 'co-ca-ngua' | 'sliding-puzzle' | 'pikachu-matching' | 'flappy-bird';
  readonly version: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly supportedPlayModes: readonly PlayMode[];
  readonly supportedFormats: readonly ParticipantFormat[];
  readonly minPlayers: number;
  readonly maxPlayers: number;
  readonly executionModel: GameExecutionModel;
  readonly validationStrategy: ResultValidationStrategy;
  readonly requiresRealtimeSync: boolean;
  readonly defaultDurationSeconds: number;
  readonly defaultMaxAttempts: number;
  readonly configSchema: Record<string, unknown>;
  readonly defaultConfig: Record<string, unknown>;
}

export const BUILTIN_GAME_MANIFESTS: readonly BuiltinGameManifest[] = [
  {
    gameKey: 'caro',
    version: '1.0.0',
    name: 'Cờ Caro 5 Ô',
    description:
      'Đấu trí 1 chọi 1 trên bàn cờ 15x15. Ai xếp đủ 5 quân liên tiếp trước sẽ chiến thắng!',
    category: 'board',
    supportedPlayModes: ['head_to_head'],
    supportedFormats: ['one_vs_one'],
    minPlayers: 2,
    maxPlayers: 2,
    executionModel: 'server_authoritative_turn_based',
    validationStrategy: 'server_authoritative',
    requiresRealtimeSync: true,
    defaultDurationSeconds: 600,
    defaultMaxAttempts: 1,
    configSchema: { boardSize: 'number (9..19)', winLength: 'number (4..5)' },
    defaultConfig: { boardSize: 15, winLength: 5 },
  },
  {
    gameKey: 'co-ca-ngua',
    version: '1.0.0',
    name: 'Cờ Cá Ngựa',
    description:
      'Đua ngựa 2 đến 4 người! Tung xúc xắc 1 hoặc 6 để xuất chuồng, đá ngựa đối phương và đưa đủ 2 ngựa về đích trước!',
    category: 'board',
    supportedPlayModes: ['head_to_head'],
    supportedFormats: ['free_for_all'],
    minPlayers: 2,
    maxPlayers: 4,
    executionModel: 'server_authoritative_turn_based',
    validationStrategy: 'server_authoritative',
    requiresRealtimeSync: true,
    defaultDurationSeconds: 900,
    defaultMaxAttempts: 1,
    configSchema: { horsesPerPlayer: 'number (1..4)' },
    defaultConfig: { horsesPerPlayer: 2 },
  },
  {
    gameKey: 'sliding-puzzle',
    version: '1.0.0',
    name: 'Xếp Hình Trượt Số',
    description:
      'Trượt các ô số về đúng thứ tự từ 1 đến hết trong thời gian ngắn nhất để vượt qua vòng loại!',
    category: 'puzzle',
    supportedPlayModes: ['elimination'],
    supportedFormats: ['solo'],
    minPlayers: 1,
    maxPlayers: 100,
    executionModel: 'client_completion_verified',
    validationStrategy: 'seeded_action_replay',
    requiresRealtimeSync: false,
    defaultDurationSeconds: 180,
    defaultMaxAttempts: 1,
    configSchema: { gridSize: '3 | 4', shuffleMoves: 'number (15..120)' },
    defaultConfig: { gridSize: 3, shuffleMoves: 36 },
  },
  {
    gameKey: 'pikachu-matching',
    version: '1.0.0',
    name: 'Nối Hình Pikachu',
    description:
      'Tìm và nối các cặp biểu tượng giống nhau với tối đa 2 góc rẽ để dọn sạch bàn chơi nhanh nhất!',
    category: 'puzzle',
    supportedPlayModes: ['elimination'],
    supportedFormats: ['solo'],
    minPlayers: 1,
    maxPlayers: 100,
    executionModel: 'client_completion_verified',
    validationStrategy: 'seeded_action_replay',
    requiresRealtimeSync: false,
    defaultDurationSeconds: 210,
    defaultMaxAttempts: 1,
    configSchema: { rows: 'number (4..8)', cols: 'number (4..8)', iconTypes: 'number (6..12)' },
    defaultConfig: { rows: 6, cols: 6, iconTypes: 9 },
  },
  {
    gameKey: 'flappy-bird',
    version: '1.0.0',
    name: 'Chim Bay Vượt Ống',
    description:
      'Chạm hoặc nhấn phím Cách để giữ chú chim bay qua nhiều cột ống nhất trước khi hết giờ!',
    category: 'arcade',
    supportedPlayModes: ['score_attack'],
    supportedFormats: ['solo'],
    minPlayers: 1,
    maxPlayers: 100,
    executionModel: 'client_timed_verified',
    validationStrategy: 'plausibility_checks',
    requiresRealtimeSync: false,
    defaultDurationSeconds: 150,
    defaultMaxAttempts: 3,
    configSchema: { pipeGap: 'number (110..170)', pipeSpeed: 'number (1.8..4.5)' },
    defaultConfig: { pipeGap: 142, pipeSpeed: 2.5 },
  },
] as const;
