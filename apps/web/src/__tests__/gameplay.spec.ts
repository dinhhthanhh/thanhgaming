import type { MatchView } from '@thanhgaming/contracts';
import { describe, expect, it } from 'vitest';
import { groupWordHint } from '../features/games/word-hint';
import {
  BIRD_X,
  BIRD_RADIUS,
  PIPE_WIDTH,
  clearedPipe,
  touchesPipe,
} from '../features/games/flight';
import { emptyMatchState, reduceMatches } from '../features/tournament/match-state';

function board(stateVersion: number, matchId = 'match'): MatchView {
  return {
    matchId,
    stageId: 'stage',
    roundNumber: 1,
    matchNumber: 1,
    status: 'in_progress',
    outcome: null,
    winnerSideNo: null,
    sides: [],
    sessionId: null,
    stateVersion,
    activeSideNo: null,
    activePlayerId: null,
    publicState: {},
    myPrivateState: null,
    turnDeadlineAt: null,
    deadlineAt: null,
    serverNow: new Date(0).toISOString(),
  };
}

describe('live game state', () => {
  const hand = { cards: [1, 2] };
  const privateEvent = {
    type: 'private',
    event: { matchId: 'match', stateVersion: 2, myPrivateState: hand },
  } as const;
  const initial = reduceMatches(emptyMatchState, { type: 'snapshot', matches: [board(1)] });

  it('buffers early private events for the right match and version only', () => {
    const pending = reduceMatches(initial, privateEvent);
    const other = reduceMatches(pending, { type: 'update', match: board(2, 'other') });
    expect(other.matches.map((m) => m.myPrivateState)).toEqual([null, null]);
    const updated = reduceMatches(other, { type: 'update', match: board(2) });
    expect(updated.matches.map((m) => m.myPrivateState)).toEqual([hand, null]);
    expect(updated.pending.size).toBe(0);
    expect(initial.pending.size).toBe(0);
  });

  it('keeps a late hand across a duplicate public acknowledgement, never across turns', () => {
    const update = { type: 'update', match: board(2) } as const;
    const dealt = reduceMatches(reduceMatches(initial, update), privateEvent);
    const duplicate = reduceMatches(dealt, update);
    expect(duplicate.matches[0]?.myPrivateState).toEqual(hand);
    const next = reduceMatches(duplicate, { type: 'update', match: board(3) });
    expect(next.matches[0]?.myPrivateState).toBeNull();
    expect(reduceMatches(next, privateEvent)).toBe(next);
    expect(reduceMatches(next, update).matches).toEqual(next.matches);
  });

  it('respects the server snapshot on reconnect without rolling back a more recent move', () => {
    const updated = reduceMatches(initial, {
      type: 'update',
      match: { ...board(2), myPrivateState: hand },
    });
    expect(reduceMatches(updated, { type: 'snapshot', matches: [board(1)] }).matches).toEqual(
      updated.matches,
    );
    expect(reduceMatches(updated, { type: 'snapshot', matches: [board(2)] }).matches).toEqual([
      board(2),
    ]);
  });

  it('discards buffered private data on stage reset', () => {
    const pending = reduceMatches(initial, privateEvent);
    const reset = reduceMatches(pending, { type: 'reset' });
    expect(reduceMatches(reset, { type: 'update', match: board(2) }).matches).toEqual([board(2)]);
  });
});

describe('flight geometry', () => {
  it('checks the circular hitbox against both pipe corners', () => {
    // Nearest corner is 12 px away horizontally. A 5 px vertical gap is tangential.
    for (const edge of [BIRD_X + 12, BIRD_X - PIPE_WIDTH - 12]) {
      expect(touchesPipe(edge, 210, 60, 157)).toBe(false);
      expect(touchesPipe(edge, 210, 60, 154)).toBe(true);
      expect(touchesPipe(edge, 210, 60, 263)).toBe(false);
      expect(touchesPipe(edge, 210, 60, 266)).toBe(true);
    }
  });

  it('awards a point only after the entire bird clears the pipe', () => {
    const x = BIRD_X - PIPE_WIDTH - BIRD_RADIUS;
    expect(clearedPipe(x + 1)).toBe(false);
    expect(touchesPipe(x + 1, 210, 60, 140)).toBe(true);
    expect(clearedPipe(x)).toBe(true);
    expect(touchesPipe(x, 210, 60, 140)).toBe(false);
  });
});

describe('Vietnamese word hints', () => {
  it('renders separate groups for con mèo without relying on literal triple spaces', () => {
    expect(groupWordHint({ maskedWord: '_ _ _   _ _ _', wordPartLengths: [3, 3] }).join(' ')).toBe(
      '___ ___',
    );
    expect(groupWordHint({ maskedWord: '_ o _ m _ _', wordPartLengths: [3, 3] }).join(' ')).toBe(
      '_o_ m__',
    );
  });
  it('keeps accents and syllables aligned when server hints are revealed', () => {
    expect(
      groupWordHint({
        maskedWord: '_ ấ _   _ _ ú _   _ _ _   đ _ _ _'.normalize('NFD'),
        wordPartLengths: [3, 4, 3, 4],
      }).join(' '),
    ).toBe('_ấ_ __ú_ ___ đ___');
  });
});
