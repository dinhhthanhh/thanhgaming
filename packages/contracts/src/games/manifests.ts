import { z } from 'zod';
import type {
  GameExecutionModel,
  ParticipantFormat,
  PlayMode,
  ResultValidationStrategy,
} from '../common/enums.js';

export const RoomExperienceCategorySchema = z.enum([
  'duel_1v1',
  'party_ffa',
  'elimination',
  'score_attack',
]);
export type RoomExperienceCategory = z.infer<typeof RoomExperienceCategorySchema>;

export const GameConfigFieldOptionSchema = z.object({
  value: z.union([z.string(), z.number()]),
  labelVi: z.string().min(1),
});
export type GameConfigFieldOption = z.infer<typeof GameConfigFieldOptionSchema>;

export const GameConfigFieldDescriptorSchema = z.object({
  key: z.string().min(1),
  labelVi: z.string().min(1),
  hintVi: z.string().optional(),
  kind: z.enum(['number', 'boolean', 'select']),
  defaultValue: z.union([z.number(), z.boolean(), z.string()]),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  options: z.array(GameConfigFieldOptionSchema).optional(),
});
export type GameConfigFieldDescriptor = z.infer<typeof GameConfigFieldDescriptorSchema>;

export type BuiltinGameKey =
  | 'caro'
  | 'co-ca-ngua'
  | 'uno'
  | 'exploding-kittens'
  | 'draw-and-guess'
  | 'sliding-puzzle'
  | 'pikachu-matching'
  | 'flappy-bird'
  | 'block-blast';

export interface BuiltinGameManifest {
  readonly gameKey: BuiltinGameKey;
  readonly version: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly experienceCategory: RoomExperienceCategory;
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
  readonly uiConfigFields: readonly GameConfigFieldDescriptor[];
}

export const BUILTIN_GAME_MANIFESTS: readonly BuiltinGameManifest[] = [
  {
    gameKey: 'caro',
    version: '1.0.0',
    name: 'Cờ Caro 5 Ô',
    description:
      'Đấu trí 1 chọi 1 trên bàn cờ 15x15 (hoặc 19x19). Có thể mở bàn tay đôi 2 người hoặc giải đấu chia nhánh 4–16 người!',
    category: 'board',
    experienceCategory: 'duel_1v1',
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
    uiConfigFields: [
      {
        key: 'boardSize',
        labelVi: 'Kích thước bàn cờ',
        kind: 'select',
        defaultValue: 15,
        options: [
          { value: 11, labelVi: '11 × 11 (Đánh nhanh)' },
          { value: 15, labelVi: '15 × 15 (Chuẩn thi đấu)' },
          { value: 19, labelVi: '19 × 19 (Bàn rộng chiến thuật)' },
        ],
      },
      {
        key: 'winLength',
        labelVi: 'Số quân liên tiếp để thắng',
        kind: 'select',
        defaultValue: 5,
        options: [
          { value: 5, labelVi: '5 quân liên tiếp (Chuẩn)' },
          { value: 4, labelVi: '4 quân liên tiếp (Nhịp siêu tốc)' },
        ],
      },
    ],
  },
  {
    gameKey: 'co-ca-ngua',
    version: '1.0.0',
    name: 'Cờ Cá Ngựa',
    description:
      'Bàn cờ chữ thập 4 màu chuẩn Việt Nam (2–4 người)! Ai cũng chọn 1 trong 4 chuồng màu, tung 1 hoặc 6 để xuất chuồng, không nhảy cóc quân khác, đá ngựa đối phương và xếp đủ ngựa lên ô đích 1→6!',
    category: 'party',
    experienceCategory: 'party_ffa',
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
    defaultConfig: { horsesPerPlayer: 4 },
    uiConfigFields: [
      {
        key: 'horsesPerPlayer',
        labelVi: 'Số ngựa mỗi chuồng',
        hintVi: 'Chuẩn truyền thống là 4 ngựa (xếp đủ ô 3→6).',
        kind: 'select',
        defaultValue: 4,
        options: [
          { value: 2, labelVi: '2 ngựa (Ván nhanh ~5 phút, ô đích 5→6)' },
          { value: 3, labelVi: '3 ngựa (Cân não, ô đích 4→6)' },
          { value: 4, labelVi: '4 ngựa (Chuẩn truyền thống, ô đích 3→6)' },
        ],
      },
    ],
  },
  {
    gameKey: 'draw-and-guess',
    version: '1.0.0',
    name: 'Vẽ & Đoán Từ',
    description:
      'Lần lượt từng người chọn từ Dễ (100đ), Trung bình (125đ), Khó (150đ) từ kho từ tiếng Việt vô hạn rồi vẽ trực tiếp cho cả phòng đoán không dấu! Đoán càng nhanh điểm càng cao, gần đúng báo riêng không lộ chat.',
    category: 'party',
    experienceCategory: 'party_ffa',
    supportedPlayModes: ['head_to_head'],
    supportedFormats: ['free_for_all'],
    minPlayers: 2,
    maxPlayers: 10,
    executionModel: 'server_authoritative_turn_based',
    validationStrategy: 'server_authoritative',
    requiresRealtimeSync: true,
    defaultDurationSeconds: 900,
    defaultMaxAttempts: 1,
    configSchema: {
      rounds: 'number (1..5)',
      drawDurationSeconds: 'number (45..120)',
      allowCustomWords: 'boolean',
    },
    defaultConfig: { rounds: 2, drawDurationSeconds: 75, allowCustomWords: true },
    uiConfigFields: [
      {
        key: 'rounds',
        labelVi: 'Số vòng chơi (mỗi người vẽ 1 lần/vòng)',
        kind: 'select',
        defaultValue: 2,
        options: [
          { value: 1, labelVi: '1 vòng (Chơi nhanh)' },
          { value: 2, labelVi: '2 vòng (Chuẩn vui nhộn)' },
          { value: 3, labelVi: '3 vòng (Đại tiệc họa sĩ)' },
        ],
      },
      {
        key: 'drawDurationSeconds',
        labelVi: 'Thời gian mỗi lượt vẽ',
        kind: 'select',
        defaultValue: 75,
        options: [
          { value: 60, labelVi: '60 giây (Nhịp nhanh)' },
          { value: 75, labelVi: '75 giây (Chuẩn)' },
          { value: 90, labelVi: '90 giây (Thoải mái sáng tạo)' },
        ],
      },
      {
        key: 'allowCustomWords',
        labelVi: 'Cho phép người vẽ tự nhập từ khóa riêng',
        kind: 'boolean',
        defaultValue: true,
      },
    ],
  },
  {
    gameKey: 'uno',
    version: '1.0.0',
    name: 'Bài UNO Sắc Màu',
    description:
      'Đánh bài cùng màu / cùng số cho từ 2 đến 6 người! Đổi chiều, cấm lượt, chồng bài phạt +2/+4 và giành chiến thắng khi đánh hết bài trên tay!',
    category: 'party',
    experienceCategory: 'party_ffa',
    supportedPlayModes: ['head_to_head'],
    supportedFormats: ['free_for_all'],
    minPlayers: 2,
    maxPlayers: 6,
    executionModel: 'server_authoritative_turn_based',
    validationStrategy: 'server_authoritative',
    requiresRealtimeSync: true,
    defaultDurationSeconds: 900,
    defaultMaxAttempts: 1,
    configSchema: {
      initialHandSize: 'number (5..10)',
      allowDrawStacking: 'boolean',
    },
    defaultConfig: { initialHandSize: 7, allowDrawStacking: true },
    uiConfigFields: [
      {
        key: 'initialHandSize',
        labelVi: 'Số lá bài chia lúc đầu',
        kind: 'select',
        defaultValue: 7,
        options: [
          { value: 5, labelVi: '5 lá (Ván nhanh 3 phút)' },
          { value: 7, labelVi: '7 lá (Chuẩn quốc tế)' },
          { value: 9, labelVi: '9 lá (Đại chiến dài hơi)' },
        ],
      },
      {
        key: 'allowDrawStacking',
        labelVi: 'Cho phép chồng bài phạt (+2 đè +2, +4 đè +2/+4)',
        hintVi: 'Bật lên để dồn +4, +6, +8 cực kỳ kịch tính!',
        kind: 'boolean',
        defaultValue: true,
      },
    ],
  },
  {
    gameKey: 'exploding-kittens',
    version: '1.0.0',
    name: 'Mèo Nổ Đấu Trí',
    description:
      'Party thẻ bài sinh tồn 2 đến 5 người! Nhìn trước 3 lá, Tấn công ép đối thủ rút 2 lượt, đập bàn lá "Không!", Gỡ Bom và gài lại Mèo Nổ vào chồng bài!',
    category: 'party',
    experienceCategory: 'party_ffa',
    supportedPlayModes: ['head_to_head'],
    supportedFormats: ['free_for_all'],
    minPlayers: 2,
    maxPlayers: 5,
    executionModel: 'server_authoritative_turn_based',
    validationStrategy: 'server_authoritative',
    requiresRealtimeSync: true,
    defaultDurationSeconds: 900,
    defaultMaxAttempts: 1,
    configSchema: {
      enableNopeCards: 'boolean',
    },
    defaultConfig: { enableNopeCards: true },
    uiConfigFields: [
      {
        key: 'enableNopeCards',
        labelVi: 'Bật lá "Không!" (Nope — 3 giây chặn đòn đối thủ)',
        hintVi: 'Tắt nếu muốn nhịp đánh bài siêu tốc không chờ chặn đòn.',
        kind: 'boolean',
        defaultValue: true,
      },
    ],
  },
  {
    gameKey: 'sliding-puzzle',
    version: '1.0.0',
    name: 'Xếp Hình Trượt Số',
    description:
      'Trượt các ô số về đúng thứ tự từ 1 đến hết bằng chuột, chạm vuốt hoặc phím mũi tên trong thời gian ngắn nhất!',
    category: 'puzzle',
    experienceCategory: 'elimination',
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
    uiConfigFields: [
      {
        key: 'gridSize',
        labelVi: 'Kích thước bảng số',
        kind: 'select',
        defaultValue: 3,
        options: [
          { value: 3, labelVi: '3 × 3 (8 ô số — Dễ làm quen)' },
          { value: 4, labelVi: '4 × 4 (15 ô số — Thử thách cao thủ)' },
        ],
      },
      {
        key: 'shuffleMoves',
        labelVi: 'Độ xáo trộn đề bài',
        kind: 'select',
        defaultValue: 36,
        options: [
          { value: 24, labelVi: 'Nhẹ (24 bước xáo)' },
          { value: 36, labelVi: 'Vừa (36 bước xáo — Chuẩn)' },
          { value: 70, labelVi: 'Khó (70 bước xáo)' },
        ],
      },
    ],
  },
  {
    gameKey: 'pikachu-matching',
    version: '1.0.0',
    name: 'Nối Hình Pikachu',
    description:
      'Tìm và nối các cặp biểu tượng giống nhau với tối đa 2 góc rẽ để dọn sạch bàn chơi nhanh nhất!',
    category: 'puzzle',
    experienceCategory: 'elimination',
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
    uiConfigFields: [
      {
        key: 'rows',
        labelVi: 'Số hàng bàn chơi',
        kind: 'select',
        defaultValue: 6,
        options: [
          { value: 4, labelVi: '4 hàng (Nhanh gọn)' },
          { value: 6, labelVi: '6 hàng (Chuẩn thi đấu)' },
          { value: 8, labelVi: '8 hàng (Đại chiến tinh mắt)' },
        ],
      },
      {
        key: 'cols',
        labelVi: 'Số cột bàn chơi',
        kind: 'select',
        defaultValue: 6,
        options: [
          { value: 6, labelVi: '6 cột (Chuẩn)' },
          { value: 8, labelVi: '8 cột (Bàn lớn)' },
        ],
      },
      {
        key: 'iconTypes',
        labelVi: 'Số loại biểu tượng',
        kind: 'select',
        defaultValue: 9,
        options: [
          { value: 6, labelVi: '6 loại hình (Dễ tìm cặp)' },
          { value: 9, labelVi: '9 loại hình (Cân bằng)' },
          { value: 12, labelVi: '12 loại hình (Siêu thử thách)' },
        ],
      },
    ],
  },
  {
    gameKey: 'flappy-bird',
    version: '1.0.0',
    name: 'Chim Bay Vượt Ống',
    description:
      'Chạm màn hình hoặc nhấn phím Cách để giữ chú chim bay qua nhiều cột ống nhất trước khi hết giờ!',
    category: 'arcade',
    experienceCategory: 'score_attack',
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
    uiConfigFields: [
      {
        key: 'pipeGap',
        labelVi: 'Độ rộng khe ống',
        kind: 'select',
        defaultValue: 142,
        options: [
          { value: 158, labelVi: 'Rộng thoáng (Dễ thở)' },
          { value: 142, labelVi: 'Tiêu chuẩn (142px)' },
          { value: 120, labelVi: 'Khe hẹp (Hardcore!)' },
        ],
      },
      {
        key: 'pipeSpeed',
        labelVi: 'Tốc độ bay',
        kind: 'select',
        defaultValue: 2.5,
        options: [
          { value: 2.1, labelVi: 'Thư thả' },
          { value: 2.5, labelVi: 'Chuẩn giải đấu' },
          { value: 3.3, labelVi: 'Siêu tốc' },
        ],
      },
    ],
  },
  {
    gameKey: 'block-blast',
    version: '1.0.0',
    name: 'Xếp Gạch Nổ (Block Blast)',
    description:
      'Đặt 3 khối gạch mỗi lượt lên bàn 8×8 để xóa hàng/cột liên hoàn (Combo Streak) và đua điểm cao nhất với bạn bè!',
    category: 'arcade',
    experienceCategory: 'score_attack',
    supportedPlayModes: ['score_attack'],
    supportedFormats: ['solo'],
    minPlayers: 1,
    maxPlayers: 100,
    executionModel: 'client_timed_verified',
    validationStrategy: 'seeded_action_replay',
    requiresRealtimeSync: false,
    defaultDurationSeconds: 180,
    defaultMaxAttempts: 3,
    configSchema: { gridSize: '8' },
    defaultConfig: { gridSize: 8 },
    uiConfigFields: [
      {
        key: 'gridSize',
        labelVi: 'Kích thước bàn xếp gạch',
        hintVi: 'Tất cả người chơi nhận chung chuỗi khay 3 gạch theo seed của vòng đấu.',
        kind: 'select',
        defaultValue: 8,
        options: [{ value: 8, labelVi: '8 × 8 (Chuẩn Block Blast Arcade)' }],
      },
    ],
  },
] as const;

export function getBuiltinManifestByKey(gameKey: string): BuiltinGameManifest | undefined {
  return BUILTIN_GAME_MANIFESTS.find((m) => m.gameKey === gameKey);
}
