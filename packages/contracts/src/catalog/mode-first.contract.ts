import { z } from 'zod';
import { createApiSuccessEnvelopeSchema } from '../common/api-envelope.js';
import {
  EngineKindSchema,
  ParticipantFormatSchema,
  type ParticipantFormat,
  PlayModeSchema,
  type PlayMode,
  StageTypeSchema,
  type StageType,
} from '../common/enums.js';
import { RoomExperienceCategorySchema, type RoomExperienceCategory } from '../games/manifests.js';

export const STAGE_TYPE_BY_PLAY_MODE: Readonly<Record<PlayMode, StageType>> = {
  head_to_head: 'head_to_head_bracket',
  elimination: 'completion_elimination',
  score_attack: 'score_leaderboard',
};

export const RoomExperienceDescriptorSchema = z.object({
  category: RoomExperienceCategorySchema,
  playMode: PlayModeSchema,
  defaultFormat: ParticipantFormatSchema,
  labelVi: z.string().min(1),
  badgeVi: z.string().min(1),
  summaryVi: z.string().min(1),
  seatHintVi: z.string().min(1),
});
export type RoomExperienceDescriptor = z.infer<typeof RoomExperienceDescriptorSchema>;

export const ROOM_EXPERIENCE_CATEGORIES: readonly RoomExperienceDescriptor[] = [
  {
    category: 'duel_1v1',
    playMode: 'head_to_head',
    defaultFormat: 'one_vs_one',
    labelVi: 'Đối kháng 1 chọi 1',
    badgeVi: 'Tay đôi / Chia nhánh',
    summaryVi: 'Đấu Caro cùng một người bạn hoặc chia cặp để thi đấu loại trực tiếp.',
    seatHintVi: 'Bàn 2 người hoặc giải đấu tối đa 32 người',
  },
  {
    category: 'party_ffa',
    playMode: 'head_to_head',
    defaultFormat: 'free_for_all',
    labelVi: 'Chơi theo nhóm',
    badgeVi: '2–10 người tùy trò chơi',
    summaryVi:
      'Rủ bạn bè chơi UNO, Mèo Nổ, Cờ Cá Ngựa hoặc Vẽ & Đoán Từ. Có thể thêm người chơi máy khi thiếu bạn.',
    seatHintVi: 'Từ 2 đến 10 người tùy trò chơi. Khán giả có thể xem trực tiếp.',
  },
  {
    category: 'elimination',
    playMode: 'elimination',
    defaultFormat: 'solo',
    labelVi: 'Vượt Ải Loại Dần',
    badgeVi: 'Đua tốc độ nhiều vòng',
    summaryVi:
      'Đua thời gian với Nối Hình hoặc Trượt Số. Hoàn thành thử thách thật nhanh để giành suất đi tiếp.',
    seatHintVi: 'Từ 1 đến 100 người cùng giải đố',
  },
  {
    category: 'score_attack',
    playMode: 'score_attack',
    defaultFormat: 'solo',
    labelVi: 'Đua Điểm Cao',
    badgeVi: 'Săn kỷ lục bảng vàng',
    summaryVi:
      'Thi tài ghi điểm cao nhất trong thời gian quy định (Xếp Gạch Nổ Block Blast, Chim Bay Flappy Bird).',
    seatHintVi: 'Chơi 1 hoặc nhiều lượt lấy thành tích cao nhất',
  },
] as const;

export function getExperienceDescriptor(
  category: RoomExperienceCategory,
): RoomExperienceDescriptor {
  return (
    ROOM_EXPERIENCE_CATEGORIES.find((c) => c.category === category) ??
    ROOM_EXPERIENCE_CATEGORIES[0]!
  );
}

export const PlayModeDescriptorSchema = z.object({
  playMode: PlayModeSchema,
  labelVi: z.string().min(1),
  summaryVi: z.string().min(1),
  resultModelVi: z.string().min(1),
  verificationSummaryVi: z.string().min(1),
  engine: EngineKindSchema,
  expectedStageType: StageTypeSchema,
  typicalFormats: z.array(ParticipantFormatSchema).min(1),
  roadmapGames: z.array(
    z.object({
      gameKey: z.string().min(1),
      displayName: z.string().min(1),
      formats: z.array(ParticipantFormatSchema).min(1),
      priority: z.enum(['P0', 'P1', 'P2']),
    }),
  ),
});
export type PlayModeDescriptor = z.infer<typeof PlayModeDescriptorSchema>;

export const PLAY_MODE_CATALOG: readonly PlayModeDescriptor[] = [
  {
    playMode: 'head_to_head',
    labelVi: 'Đối kháng và chơi nhóm',
    summaryVi: 'Đấu Caro tay đôi hoặc cùng nhóm bạn chơi UNO, Mèo Nổ, Cờ Cá Ngựa và Vẽ & Đoán Từ.',
    resultModelVi:
      'Phân định thắng / thua trực tiếp trên bàn chơi, lưu tỉ số tích lũy qua nhiều ván liên tiếp.',
    verificationSummaryVi: 'Máy chủ kiểm tra lượt chơi. Chỉ bạn thấy bài trên tay mình.',
    engine: 'MatchEngine',
    expectedStageType: 'head_to_head_bracket',
    typicalFormats: ['one_vs_one', 'free_for_all', 'two_vs_two', 'team_vs_team'],
    roadmapGames: [
      { gameKey: 'caro', displayName: 'Cờ Caro', formats: ['one_vs_one'], priority: 'P0' },
      {
        gameKey: 'uno',
        displayName: 'Bài UNO Sắc Màu (2–6 người)',
        formats: ['free_for_all'],
        priority: 'P0',
      },
      {
        gameKey: 'exploding-kittens',
        displayName: 'Mèo Nổ Đấu Trí (2–5 người)',
        formats: ['free_for_all'],
        priority: 'P0',
      },
      {
        gameKey: 'co-ca-ngua',
        displayName: 'Cờ Cá Ngựa (2–4 người)',
        formats: ['free_for_all'],
        priority: 'P0',
      },
      {
        gameKey: 'draw-and-guess',
        displayName: 'Vẽ & Đoán Từ (2–10 người)',
        formats: ['free_for_all'],
        priority: 'P0',
      },
    ],
  },
  {
    playMode: 'elimination',
    labelVi: 'Vượt ải loại dần',
    summaryVi: 'Tất cả cùng giải một thử thách; nhóm hoàn thành nhanh nhất bước tiếp vào vòng sau.',
    resultModelVi: 'Xếp hạng theo thời gian hoàn thành nhanh nhất và số bước thực hiện.',
    verificationSummaryVi:
      'Mỗi người nhận đề bài công bằng sau đếm ngược 3-2-1; hệ thống tự động chấm kết quả.',
    engine: 'EliminationEngine',
    expectedStageType: 'completion_elimination',
    typicalFormats: ['solo'],
    roadmapGames: [
      {
        gameKey: 'sliding-puzzle',
        displayName: 'Xếp Hình Trượt Số',
        formats: ['solo'],
        priority: 'P0',
      },
      {
        gameKey: 'pikachu-matching',
        displayName: 'Nối Hình Pikachu',
        formats: ['solo'],
        priority: 'P0',
      },
      { gameKey: 'sudoku', displayName: 'Sudoku', formats: ['solo'], priority: 'P1' },
      { gameKey: 'water-sort', displayName: 'Rót Nước Màu', formats: ['solo'], priority: 'P1' },
    ],
  },
  {
    playMode: 'score_attack',
    labelVi: 'Đua điểm cao',
    summaryVi: 'Chơi trong thời gian quy định để săn kỷ lục điểm số cao nhất trên bảng xếp hạng.',
    resultModelVi: 'Chủ phòng chọn cách tính điểm theo lượt tốt nhất hoặc tổng điểm các lượt.',
    verificationSummaryVi:
      'Hệ thống kiểm tra từng nước đặt gạch hoặc tốc độ ghi điểm khi bay, rồi xếp hạng khi hết giờ.',
    engine: 'ScoreEngine',
    expectedStageType: 'score_leaderboard',
    typicalFormats: ['solo'],
    roadmapGames: [
      {
        gameKey: 'block-blast',
        displayName: 'Xếp Gạch Nổ (Block Blast 8×8)',
        formats: ['solo'],
        priority: 'P0',
      },
      {
        gameKey: 'flappy-bird',
        displayName: 'Chim Bay Vượt Ống',
        formats: ['solo'],
        priority: 'P0',
      },
    ],
  },
] as const;

export const PlayModesListResponseSchema = createApiSuccessEnvelopeSchema(
  z.array(PlayModeDescriptorSchema),
);
export type PlayModesListResponse = z.infer<typeof PlayModesListResponseSchema>;

export interface WizardStepDescriptor {
  readonly stepNumber: 1 | 2 | 3 | 4;
  readonly key: 'select_play_mode' | 'select_games' | 'configure_rules' | 'room_info_create';
  readonly titleVi: string;
  readonly descriptionVi: string;
}

export const ROOM_CREATION_WIZARD_STEPS: readonly WizardStepDescriptor[] = [
  {
    stepNumber: 1,
    key: 'select_play_mode',
    titleVi: 'Chọn kiểu chơi',
    descriptionVi: 'Chọn Đối kháng 1v1, Chơi theo nhóm, Vượt ải loại dần hoặc Đua điểm cao.',
  },
  {
    stepNumber: 2,
    key: 'select_games',
    titleVi: 'Chọn trò chơi',
    descriptionVi: 'Chọn trò chơi yêu thích hoặc ghép chuỗi nhiều vòng thử thách.',
  },
  {
    stepNumber: 3,
    key: 'configure_rules',
    titleVi: 'Chọn luật chơi',
    descriptionVi: 'Chọn thời gian, số lượt và các tùy chọn của trò chơi.',
  },
  {
    stepNumber: 4,
    key: 'room_info_create',
    titleVi: 'Mời bạn vào phòng',
    descriptionVi: 'Gửi mã phòng cho bạn bè. Khi mọi người đã sẵn sàng, hãy bắt đầu ván đầu tiên.',
  },
] as const;

export type ModeCompatibilityErrorCode =
  | 'STAGE_PLAY_MODE_MUST_MATCH_TOURNAMENT'
  | 'GAME_MODE_INCOMPATIBLE'
  | 'PARTICIPANT_FORMAT_UNSUPPORTED'
  | 'STAGE_TYPE_DOES_NOT_MATCH_PLAY_MODE';

export interface ModeCompatibilityCheckInput {
  readonly roomPlayMode: PlayMode;
  readonly stagePlayMode: PlayMode;
  readonly stageType: StageType;
  readonly participantFormat: ParticipantFormat;
  readonly supportedPlayModes: readonly PlayMode[];
  readonly supportedFormats: readonly ParticipantFormat[];
}

export type ModeCompatibilityCheckResult =
  | { readonly valid: true }
  | { readonly valid: false; readonly code: ModeCompatibilityErrorCode; readonly message: string };

export function getExpectedStageType(playMode: PlayMode): StageType {
  return STAGE_TYPE_BY_PLAY_MODE[playMode];
}

export function validateModeCompatibility(
  input: ModeCompatibilityCheckInput,
): ModeCompatibilityCheckResult {
  if (input.stagePlayMode !== input.roomPlayMode) {
    return {
      valid: false,
      code: 'STAGE_PLAY_MODE_MUST_MATCH_TOURNAMENT',
      message: 'MVP yêu cầu tất cả vòng đấu dùng chung một playMode với phòng và giải đấu.',
    };
  }
  if (!input.supportedPlayModes.includes(input.stagePlayMode)) {
    return {
      valid: false,
      code: 'GAME_MODE_INCOMPATIBLE',
      message: 'Phiên bản game đã chọn không hỗ trợ loại hình chơi của phòng.',
    };
  }
  if (!input.supportedFormats.includes(input.participantFormat)) {
    return {
      valid: false,
      code: 'PARTICIPANT_FORMAT_UNSUPPORTED',
      message: 'Phiên bản game đã chọn không hỗ trợ định dạng người tham gia này.',
    };
  }
  const expectedStageType = STAGE_TYPE_BY_PLAY_MODE[input.stagePlayMode];
  if (input.stageType !== expectedStageType) {
    return {
      valid: false,
      code: 'STAGE_TYPE_DOES_NOT_MATCH_PLAY_MODE',
      message: `Loại vòng đấu phải là "${expectedStageType}" khi playMode là "${input.stagePlayMode}".`,
    };
  }
  return { valid: true };
}
