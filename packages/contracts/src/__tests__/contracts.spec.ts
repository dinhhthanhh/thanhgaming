import { describe, expect, it } from 'vitest';
import {
  ApiErrorEnvelopeSchema,
  CreateRoomRequestSchema,
  DisplayNameSchema,
  GameListQuerySchema,
  JoinRoomRequestSchema,
  LivenessResponseSchema,
  PLAY_MODE_CATALOG,
  ParticipantFormatSchema,
  PlayModeDescriptorSchema,
  PlayModeSchema,
  ROOM_CREATION_WIZARD_STEPS,
  ReadinessResponseSchema,
  UpdateProfileRequestSchema,
  getExpectedStageType,
  validateModeCompatibility,
} from '../index.js';

describe('@thanhgaming/contracts — Mode-first & M1 schemas', () => {
  it('accepts only the three canonical playMode values and rejects legacy solo/team modes', () => {
    expect(PlayModeSchema.safeParse('head_to_head').success).toBe(true);
    expect(PlayModeSchema.safeParse('elimination').success).toBe(true);
    expect(PlayModeSchema.safeParse('score_attack').success).toBe(true);

    expect(PlayModeSchema.safeParse('solo').success).toBe(false);
    expect(PlayModeSchema.safeParse('team').success).toBe(false);
  });

  it('keeps participantFormat on an independent axis', () => {
    for (const format of ['solo', 'one_vs_one', 'two_vs_two', 'free_for_all', 'team_vs_team']) {
      expect(ParticipantFormatSchema.safeParse(format).success).toBe(true);
    }
    expect(ParticipantFormatSchema.safeParse('elimination').success).toBe(false);
  });

  it('validates all catalog entries and wizard ordering (playMode first)', () => {
    expect(PLAY_MODE_CATALOG).toHaveLength(3);
    for (const item of PLAY_MODE_CATALOG) {
      expect(PlayModeDescriptorSchema.safeParse(item).success).toBe(true);
      expect(item.expectedStageType).toBe(getExpectedStageType(item.playMode));
    }

    expect(ROOM_CREATION_WIZARD_STEPS.map((s) => s.key)).toEqual([
      'select_play_mode',
      'select_games',
      'configure_rules',
      'room_info_create',
    ]);
  });

  it('enforces single playMode per room/tournament and stage/game compatibility', () => {
    expect(
      validateModeCompatibility({
        roomPlayMode: 'elimination',
        stagePlayMode: 'elimination',
        stageType: 'completion_elimination',
        participantFormat: 'solo',
        supportedPlayModes: ['elimination'],
        supportedFormats: ['solo'],
      }),
    ).toEqual({ valid: true });

    expect(
      validateModeCompatibility({
        roomPlayMode: 'elimination',
        stagePlayMode: 'head_to_head',
        stageType: 'head_to_head_bracket',
        participantFormat: 'one_vs_one',
        supportedPlayModes: ['head_to_head'],
        supportedFormats: ['one_vs_one'],
      }),
    ).toMatchObject({
      valid: false,
      code: 'STAGE_PLAY_MODE_MUST_MATCH_TOURNAMENT',
    });

    expect(
      validateModeCompatibility({
        roomPlayMode: 'elimination',
        stagePlayMode: 'elimination',
        stageType: 'completion_elimination',
        participantFormat: 'solo',
        supportedPlayModes: ['head_to_head'],
        supportedFormats: ['one_vs_one'],
      }),
    ).toMatchObject({
      valid: false,
      code: 'GAME_MODE_INCOMPATIBLE',
    });

    expect(
      validateModeCompatibility({
        roomPlayMode: 'head_to_head',
        stagePlayMode: 'head_to_head',
        stageType: 'head_to_head_bracket',
        participantFormat: 'two_vs_two',
        supportedPlayModes: ['head_to_head'],
        supportedFormats: ['one_vs_one'],
      }),
    ).toMatchObject({
      valid: false,
      code: 'PARTICIPANT_FORMAT_UNSUPPORTED',
    });

    expect(
      validateModeCompatibility({
        roomPlayMode: 'score_attack',
        stagePlayMode: 'score_attack',
        stageType: 'completion_elimination',
        participantFormat: 'solo',
        supportedPlayModes: ['score_attack'],
        supportedFormats: ['solo'],
      }),
    ).toMatchObject({
      valid: false,
      code: 'STAGE_TYPE_DOES_NOT_MATCH_PLAY_MODE',
    });
  });

  it('sanitizes DisplayNameSchema and rejects HTML/control characters', () => {
    const valid = DisplayNameSchema.safeParse('  Minh   Player  ');
    expect(valid).toEqual({ success: true, data: 'Minh Player' });

    expect(DisplayNameSchema.safeParse('<script>alert(1)</script>').success).toBe(false);
    expect(DisplayNameSchema.safeParse('Bad\u0000Name').success).toBe(false);
    expect(DisplayNameSchema.safeParse('   ').success).toBe(false);
    expect(UpdateProfileRequestSchema.safeParse({}).success).toBe(false);
  });

  it('enforces playMode in GameListQuerySchema and CreateRoomRequestSchema, and normalizes roomCode', () => {
    expect(GameListQuerySchema.safeParse({}).success).toBe(false);
    expect(GameListQuerySchema.safeParse({ playMode: 'score_attack' }).success).toBe(true);

    expect(CreateRoomRequestSchema.safeParse({ name: 'Phòng Thi Đấu' }).success).toBe(false);
    const parsedCreate = CreateRoomRequestSchema.safeParse({
      playMode: 'head_to_head',
      name: '  Giải   Caro  ',
      password: '',
    });
    expect(parsedCreate.success).toBe(true);
    if (parsedCreate.success) {
      expect(parsedCreate.data.name).toBe('Giải Caro');
      expect(parsedCreate.data.password).toBeUndefined();
      expect(parsedCreate.data.visibility).toBe('private');
      expect(parsedCreate.data.maxPlayers).toBeUndefined();
    }

    const parsedJoin = JoinRoomRequestSchema.safeParse({
      roomCode: ' abcd2345 ',
      displayName: 'Khách Mời',
    });
    expect(parsedJoin.success).toBe(true);
    if (parsedJoin.success) {
      expect(parsedJoin.data.roomCode).toBe('ABCD2345');
    }
  });

  it('validates canonical API error and health response envelopes', () => {
    const requestId = '550e8400-e29b-41d4-a716-446655440000';

    expect(
      LivenessResponseSchema.safeParse({
        data: {
          status: 'ok',
          service: 'thanhgaming-api',
          environment: 'test',
          uptimeSeconds: 12.5,
          serverNow: '2026-12-06T09:00:00.000Z',
        },
        meta: { requestId },
      }).success,
    ).toBe(true);

    expect(
      ReadinessResponseSchema.safeParse({
        data: {
          status: 'not_ready',
          service: 'thanhgaming-api',
          serverNow: '2026-12-06T09:00:00.000Z',
          checks: {
            database: {
              status: 'not_configured',
              latencyMs: null,
              reason: 'DATABASE_NOT_CONFIGURED',
            },
          },
        },
        meta: { requestId },
      }).success,
    ).toBe(true);

    expect(
      ApiErrorEnvelopeSchema.safeParse({
        error: {
          code: 'GAME_MODE_INCOMPATIBLE',
          message: 'Game không tương thích playMode.',
          details: { playMode: 'elimination' },
          requestId,
        },
      }).success,
    ).toBe(true);
  });
});
