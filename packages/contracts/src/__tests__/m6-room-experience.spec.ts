import { describe, expect, it } from 'vitest';
import {
  BUILTIN_GAME_MANIFESTS,
  CreateRoomRequestSchema,
  PublicRoomListItemSchema,
  ROOM_EXPERIENCE_CATEGORIES,
} from '../index.js';

describe('M6 Contracts — 4 Room Experience Categories, Dynamic Game Configs & Public Lobby', () => {
  it('exposes 4 clear room experience categories mapped cleanly to mode-first invariants', () => {
    expect(ROOM_EXPERIENCE_CATEGORIES.map((c) => c.category)).toEqual([
      'duel_1v1',
      'party_ffa',
      'elimination',
      'score_attack',
    ]);
    const duel = ROOM_EXPERIENCE_CATEGORIES.find((c) => c.category === 'duel_1v1')!;
    const party = ROOM_EXPERIENCE_CATEGORIES.find((c) => c.category === 'party_ffa')!;
    expect(duel.playMode).toBe('head_to_head');
    expect(duel.defaultFormat).toBe('one_vs_one');
    expect(party.playMode).toBe('head_to_head');
    expect(party.defaultFormat).toBe('free_for_all');
  });

  it('provides dynamic uiConfigFields on every builtin game manifest', () => {
    for (const manifest of BUILTIN_GAME_MANIFESTS) {
      expect(Array.isArray(manifest.uiConfigFields)).toBe(true);
      expect(manifest.uiConfigFields.length).toBeGreaterThan(0);
    }
  });

  it('validates atomic CreateRoomRequest with initialStages and turnDurationSeconds', () => {
    const parsed = CreateRoomRequestSchema.parse({
      playMode: 'head_to_head',
      name: 'Bàn Cờ Cá Ngựa 3 Ghế',
      visibility: 'public',
      maxPlayers: 3,
      turnDurationSeconds: 20,
      initialStages: [
        {
          name: 'Bàn Cá Ngựa',
          gameVersionId: '21111111-1111-4111-8111-111111111111',
          participantFormat: 'free_for_all',
          durationSeconds: 900,
          maxAttempts: 1,
          gameConfig: { horsesPerPlayer: 3 },
        },
      ],
    });
    expect(parsed.turnDurationSeconds).toBe(20);
    expect(parsed.initialStages).toHaveLength(1);
    expect(parsed.initialStages?.[0]?.gameConfig).toEqual({ horsesPerPlayer: 3 });
  });

  it('validates PublicRoomListItemSchema for live lobby discovery', () => {
    const item = PublicRoomListItemSchema.parse({
      id: '11111111-1111-4111-8111-111111111111',
      roomCode: 'ABCD2345',
      name: 'Phòng Đua Top',
      playMode: 'head_to_head',
      participantFormat: 'free_for_all',
      gameKey: 'co-ca-ngua',
      gameName: 'Cờ Cá Ngựa',
      status: 'waiting',
      hasPassword: false,
      activePlayers: 2,
      maxPlayers: 4,
      allowSpectators: true,
      ownerPlayerId: '22222222-2222-4222-8222-222222222222',
      hostDisplayName: 'Thanh',
      createdAt: new Date().toISOString(),
    });
    expect(item.gameKey).toBe('co-ca-ngua');
  });
});
