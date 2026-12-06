import { z } from 'zod';
import { createApiSuccessEnvelopeSchema } from '../common/api-envelope.js';
import {
  EngineKindSchema,
  type EngineKind,
  ParticipantFormatSchema,
  type ParticipantFormat,
  PlayModeSchema,
  type PlayMode,
  StageTypeSchema,
  type StageType,
} from '../common/enums.js';

export const STAGE_TYPE_BY_PLAY_MODE: Readonly<Record<PlayMode, StageType>> = {
  head_to_head: 'head_to_head_bracket',
  elimination: 'completion_elimination',
  score_attack: 'score_leaderboard',
};

export const ENGINE_BY_PLAY_MODE: Readonly<Record<PlayMode, EngineKind>> = {
  head_to_head: 'MatchEngine',
  elimination: 'EliminationEngine',
  score_attack: 'ScoreEngine',
};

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
    labelVi: 'Đối kháng trực tiếp',
    summaryVi:
      'Mở bàn đấu trực tiếp theo đúng số ghế của trò chơi (Caro 2 người, Cá Ngựa 2–4 người). Ai vào sau ngồi xem chờ hết ván vào chơi!',
    resultModelVi: 'Phân định thắng / thua ngay trên bàn chơi; hết ván mở ván mới đổi ghế dễ dàng.',
    verificationSummaryVi:
      'Hệ thống kiểm tra từng nước đi và xúc xắc theo đúng lượt chơi để đảm bảo công bằng.',
    engine: 'MatchEngine',
    expectedStageType: 'head_to_head_bracket',
    typicalFormats: ['one_vs_one', 'free_for_all', 'two_vs_two', 'team_vs_team'],
    roadmapGames: [
      { gameKey: 'caro', displayName: 'Cờ Caro 5 Ô', formats: ['one_vs_one'], priority: 'P0' },
      {
        gameKey: 'co-ca-ngua',
        displayName: 'Cờ Cá Ngựa',
        formats: ['free_for_all'],
        priority: 'P0',
      },
      { gameKey: 'chess', displayName: 'Cờ Vua', formats: ['one_vs_one'], priority: 'P1' },
      { gameKey: 'uno', displayName: 'UNO', formats: ['free_for_all'], priority: 'P2' },
    ],
  },
  {
    playMode: 'elimination',
    labelVi: 'Vượt ải loại dần',
    summaryVi: 'Tất cả cùng giải một thử thách; nhóm hoàn thành nhanh nhất bước tiếp vào vòng sau.',
    resultModelVi: 'Xếp hạng theo thời gian hoàn thành nhanh nhất và số bước thực hiện.',
    verificationSummaryVi:
      'Mỗi người nhận đề bài công bằng; hệ thống tự động chấm kết quả hoàn thành.',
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
    resultModelVi: 'Xếp hạng từ cao xuống thấp theo thành tích điểm tốt nhất của bạn.',
    verificationSummaryVi: 'Hệ thống kiểm tra thời gian thi đấu và ghi nhận điểm hợp lệ tự động.',
    engine: 'ScoreEngine',
    expectedStageType: 'score_leaderboard',
    typicalFormats: ['solo'],
    roadmapGames: [
      {
        gameKey: 'flappy-bird',
        displayName: 'Chim Bay Vượt Ống',
        formats: ['solo'],
        priority: 'P0',
      },
      { gameKey: 'block-blast', displayName: 'Xếp Gạch Nổ', formats: ['solo'], priority: 'P1' },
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
    titleVi: 'Chọn kiểu thi đấu',
    descriptionVi: 'Chọn Đối kháng, Vượt ải loại dần hoặc Đua điểm cao cho phòng của bạn.',
  },
  {
    stepNumber: 2,
    key: 'select_games',
    titleVi: 'Chọn trò chơi',
    descriptionVi: 'Xem các trò chơi phù hợp với kiểu thi đấu vừa chọn.',
  },
  {
    stepNumber: 3,
    key: 'configure_rules',
    titleVi: 'Chọn thể thức chơi',
    descriptionVi: 'Thiết lập đấu đơn hay đấu cặp và thời gian thi đấu mỗi vòng.',
  },
  {
    stepNumber: 4,
    key: 'room_info_create',
    titleVi: 'Đặt tên & mở phòng',
    descriptionVi: 'Đặt tên phòng, mật khẩu (nếu cần) và nhận mã phòng mời bạn bè.',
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

export function isStageTypeCompatibleWithPlayMode(
  playMode: PlayMode,
  stageType: StageType,
): boolean {
  return STAGE_TYPE_BY_PLAY_MODE[playMode] === stageType;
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
