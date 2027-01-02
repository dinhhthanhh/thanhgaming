import {
  DrawCanvasCommandSchema,
  VIETNAMESE_EASY_WORDS,
  chooseDrawGuessBotAction,
  createInitialDrawAndGuessState,
  normalizeVietnameseGuess,
} from '@thanhgaming/contracts';
import { describe, expect, it } from 'vitest';
import { getBotDrawing, prepareBotPrompt } from '../modules/engines/draw-bot.js';
import { MatchEngineService } from '../modules/engines/match-engine.service.js';

describe('Draw & Guess bot illustrations', () => {
  it('pairs every sketch with one easy prompt and valid realtime commands', () => {
    const pictures = VIETNAMESE_EASY_WORDS.map(getBotDrawing).filter((strokes) => strokes.length);
    expect(pictures.length).toBeGreaterThanOrEqual(50);
    expect(new Set(pictures.map((pic) => JSON.stringify(pic))).size).toBe(pictures.length);
    for (const picture of pictures)
      for (const stroke of picture) DrawCanvasCommandSchema.parse(stroke);
    expect(getBotDrawing(null)).toEqual([]);
    expect(getBotDrawing('unexpected')).toEqual([]);
  });

  it('selects reproducible, different pictures throughout a full match, including timeouts', () => {
    const engine = new MatchEngineService();
    const initial = createInitialDrawAndGuessState(10, 'bot-turn', { rounds: 5 });
    const usedWordsNormalized: string[] = [];
    for (let turnIndex = 0; turnIndex < 50; turnIndex++) {
      const current = { ...initial, turnIndex, usedWordsNormalized };
      const state = prepareBotPrompt(current);
      expect(state.wordChoices).toEqual(prepareBotPrompt(current).wordChoices);
      const botAction = chooseDrawGuessBotAction(state, state.drawerSide, 1000)!;
      const { nextState } = engine.validateAndApplyAction({
        gameKey: 'draw-and-guess',
        currentState: state,
        currentStateVersion: 0,
        expectedStateVersion: 0,
        actorSideNo: state.drawerSide,
        action: turnIndex % 2 === 0 ? botAction : { type: 'advance_phase' },
        allowServerOnlyActions: true,
      });
      const word = nextState['secretWord'] as string;
      expect(VIETNAMESE_EASY_WORDS).toContain(word);
      expect(getBotDrawing(word).length).toBeGreaterThan(0);
      expect(usedWordsNormalized).not.toContain(normalizeVietnameseGuess(word));
      usedWordsNormalized.push(normalizeVietnameseGuess(word));
    }
  });
});
