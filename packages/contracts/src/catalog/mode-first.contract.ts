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
    labelVi: 'Đối kháng',
    summaryVi: 'Người chơi hoặc đội đối đầu trực tiếp trong các trận đấu theo nhánh.',
    resultModelVi: 'Thắng / thua / hòa từ trạng thái bàn chơi authoritative trên server.',
    verificationSummaryVi:
      'Client gửi action + expectedStateVersion; MatchEngine kiểm tra lượt và luật.',
    engine: 'MatchEngine',
    expectedStageType: 'head_to_head_bracket',
    typicalFormats: ['one_vs_one', 'two_vs_two', 'free_for_all', 'team_vs_team'],
    roadmapGames: [
      { gameKey: 'caro', displayName: 'Cờ caro', formats: ['one_vs_one'], priority: 'P0' },
      { gameKey: 'chess', displayName: 'Cờ vua', formats: ['one_vs_one'], priority: 'P1' },
      { gameKey: 'battleship', displayName: 'Bắn thuyền', formats: ['one_vs_one'], priority: 'P1' },
      { gameKey: 'uno', displayName: 'UNO', formats: ['free_for_all'], priority: 'P2' },
    ],
  },
  {
    playMode: 'elimination',
    labelVi: 'Loại dần',
    summaryVi: 'Mỗi người tự giải thử thách độc lập; xếp hạng để chọn nhóm đi tiếp qua từng vòng.',
    resultModelVi: 'Trạng thái hoàn thành, thời gian (elapsed_ms), số bước/lỗi, hoặc DNF.',
    verificationSummaryVi:
      'Server cấp seed/challenge riêng; EliminationEngine xác minh lời giải hoặc chuỗi bước.',
    engine: 'EliminationEngine',
    expectedStageType: 'completion_elimination',
    typicalFormats: ['solo'],
    roadmapGames: [
      {
        gameKey: 'sliding-puzzle',
        displayName: 'Ghép hình / Sliding Puzzle',
        formats: ['solo'],
        priority: 'P0',
      },
      { gameKey: 'pikachu-matching', displayName: 'Pikachu', formats: ['solo'], priority: 'P0' },
      { gameKey: 'sudoku', displayName: 'Sudoku', formats: ['solo'], priority: 'P1' },
      { gameKey: 'water-sort', displayName: 'Water Sort', formats: ['solo'], priority: 'P1' },
    ],
  },
  {
    playMode: 'score_attack',
    labelVi: 'Thi đấu tính điểm',
    summaryVi: 'Mỗi người thi đấu trong khung thời gian hoặc số lượt cố định để đạt điểm cao nhất.',
    resultModelVi:
      'Điểm số đã kiểm chứng, tổng hợp lượt chơi (best / sum / average) và metric phụ.',
    verificationSummaryVi:
      'Server kiểm tra deadline, xác thực telemetry/plausibility và xếp bảng điểm theo batch.',
    engine: 'ScoreEngine',
    expectedStageType: 'score_leaderboard',
    typicalFormats: ['solo'],
    roadmapGames: [
      {
        gameKey: 'flappy-bird',
        displayName: 'Flappy Bird (Prototype)',
        formats: ['solo'],
        priority: 'P0',
      },
      { gameKey: 'block-blast', displayName: 'Block Blast', formats: ['solo'], priority: 'P1' },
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
    titleVi: 'Chọn loại hình chơi',
    descriptionVi: 'Chọn Đối kháng, Loại dần hoặc Thi đấu tính điểm trước khi xem danh mục game.',
  },
  {
    stepNumber: 2,
    key: 'select_games',
    titleVi: 'Lọc & chọn game tương thích',
    descriptionVi:
      'Catalog chỉ hiển thị game đã publish có supportedPlayModes khớp với loại hình đã chọn.',
  },
  {
    stepNumber: 3,
    key: 'configure_rules',
    titleVi: 'Cấu hình format & luật vòng đấu',
    descriptionVi:
      'Chọn participantFormat (solo, 1v1, 2v2, FFA...), thời lượng, tiêu chí xếp hạng và qua vòng.',
  },
  {
    stepNumber: 4,
    key: 'room_info_create',
    titleVi: 'Thông tin phòng & tạo phòng',
    descriptionVi:
      'Thiết lập tên phòng, quyền riêng tư, mật khẩu Argon2id, sức chứa và khóa playMode.',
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
