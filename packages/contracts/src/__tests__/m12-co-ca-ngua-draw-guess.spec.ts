import { describe, expect, it } from 'vitest';
import {
  CO_CA_NGUA_COLORS,
  CO_CA_NGUA_HOME_COORDS,
  CO_CA_NGUA_RING_COORDS,
  HOME_START_PROGRESS,
  TRACK_LEN,
  applyCoCaNguaAction,
  applyDrawAndGuessAction,
  classifyVietnameseGuess,
  computeMaxHintsForWord,
  createInitialCoCaNguaState,
  createInitialDrawAndGuessState,
  formatMaskedWord,
  normalizeVietnameseGuess,
  pickWordChoicesForTurn,
  projectDrawGuessPrivateView,
  projectDrawGuessPublicState,
} from '../index.js';

describe('M12 — Cờ Cá Ngựa 4-color cross board & Vietnamese rules', () => {
  it('defines exact 56 outer ring coordinates and 4×6 home ladder coordinates without overlap', () => {
    expect(CO_CA_NGUA_RING_COORDS).toHaveLength(TRACK_LEN);
    const seen = new Set<string>();
    for (const [r, c] of CO_CA_NGUA_RING_COORDS) {
      const k = `${r}:${c}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
    for (const color of CO_CA_NGUA_COLORS) {
      expect(CO_CA_NGUA_HOME_COORDS[color]).toHaveLength(6);
      for (const [r, c] of CO_CA_NGUA_HOME_COORDS[color]) {
        const k = `${r}:${c}`;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
    }
  });

  it('lets 2 players choose from all 4 colored stables, blocks jumping over other horses, and wins at 3..6 for 4 horses', () => {
    let state = createInitialCoCaNguaState(2, { horsesPerPlayer: 4 });
    expect(state.phase).toBe('choose_color');
    expect(state.availableColors).toEqual(['red', 'blue', 'yellow', 'green']);

    // Player 1 chooses green
    const c1 = applyCoCaNguaAction(state, 1, { type: 'choose_color', color: 'green' });
    expect(c1.ok).toBe(true);
    if (!c1.ok) return;
    state = c1.nextState;
    expect(state.phase).toBe('choose_color');
    expect(state.availableColors).toEqual(['red', 'blue', 'yellow']);

    // Player 2 cannot pick already-taken green
    const dup = applyCoCaNguaAction(state, 2, { type: 'choose_color', color: 'green' });
    expect(dup.ok).toBe(false);

    // Player 2 chooses red -> transitions to need_roll, activeSide = 1
    const c2 = applyCoCaNguaAction(state, 2, { type: 'choose_color', color: 'red' });
    expect(c2.ok).toBe(true);
    if (!c2.ok) return;
    state = c2.nextState;
    expect(state.phase).toBe('need_roll');
    expect(state.activeSide).toBe(1);

    // Blocking rule test: place Side 1 horse at prog 0 (ring 42) and Side 2 horse at ring 44 (Side 2 prog 44)
    const blockedState = {
      ...state,
      players: [
        { ...state.players[0]!, horses: [0, -1, -1, -1] }, // green offset 42 -> ring 42
        { ...state.players[1]!, horses: [44, -1, -1, -1] }, // red offset 0 -> ring 44
      ],
    };
    const rBlock = applyCoCaNguaAction(blockedState, 1, { type: 'roll_dice' }, 4);
    expect(rBlock.ok).toBe(true);
    if (!rBlock.ok) return;
    // Cannot jump over enemy at ring 44 -> validTokens is empty -> turn passes to Side 2
    expect(rBlock.nextState.validTokens).toEqual([]);
    expect(rBlock.nextState.activeSide).toBe(2);

    // Direct climb from entrance cell 55 into home slot d (dice 4 -> progress 59, slot 4)
    const entranceState = {
      ...state,
      players: [
        { ...state.players[0]!, horses: [55, 61, 60, 59] },
        { ...state.players[1]!, horses: [-1, -1, -1, -1] },
      ],
    };
    // Slot 4 (59) is occupied -> cannot roll 4 onto 59 or jump to 5..6; rolling 3 climbs to slot 3 (58) and WINS!
    const rWin = applyCoCaNguaAction(entranceState, 1, { type: 'roll_dice' }, 3);
    expect(rWin.ok).toBe(true);
    if (!rWin.ok) return;
    expect(rWin.nextState.validTokens).toEqual([0]);
    const mWin = applyCoCaNguaAction(rWin.nextState, 1, { type: 'move_token', tokenIndex: 0 });
    expect(mWin.ok).toBe(true);
    if (!mWin.ok) return;
    expect(mWin.finished).toBe(true);
    expect(mWin.winnerSideNo).toBe(1);
    expect(mWin.nextState.players[0]!.horses[0]).toBe(HOME_START_PROGRESS + 2);
  });
});

describe('M12 — Vẽ & Đoán Từ (unlimited words, hints, diacritic-free & close guess)', () => {
  it('supports diacritic-free Vietnamese exact matching, close guesses, and capped progressive hints', () => {
    expect(normalizeVietnameseGuess('Đàn Guitar!')).toBe('dan guitar');
    expect(classifyVietnameseGuess('con meo', 'con mèo')).toBe('exact');
    expect(classifyVietnameseGuess('con mo', 'con mèo')).toBe('close');
    expect(classifyVietnameseGuess('tra sua', 'uống trà sữa')).toBe('close');
    expect(classifyVietnameseGuess('máy bay', 'con mèo')).toBe('miss');

    expect(computeMaxHintsForWord('gà')).toBe(0);
    expect(computeMaxHintsForWord('mèo')).toBe(1);
    expect(computeMaxHintsForWord('con mèo')).toBe(2);
    expect(computeMaxHintsForWord('bạch tuộc')).toBe(3);
    expect(formatMaskedWord('con mèo', [1, 4])).toBe('_ o _   m _ _');
  });

  it('generates non-repeating Vietnamese word choices across 35 turns', () => {
    const used: string[] = [];
    for (let t = 0; t < 35; t += 1) {
      const choices = pickWordChoicesForTurn(`unlimited-seed:${t}`, used);
      expect(choices[0].difficulty).toBe('easy');
      expect(choices[0].drawerMaxPoints).toBe(100);
      expect(choices[1].difficulty).toBe('medium');
      expect(choices[1].drawerMaxPoints).toBe(125);
      expect(choices[2].difficulty).toBe('hard');
      expect(choices[2].drawerMaxPoints).toBe(150);
      for (const opt of choices) {
        const norm = normalizeVietnameseGuess(opt.word);
        expect(used.includes(norm)).toBe(false);
        used.push(norm);
      }
    }
  });

  it('awards 100/125/150 drawer points, speed-based guesser points, hides close guesses from public chat', () => {
    let state = createInitialDrawAndGuessState(3, 'dg-seed-1', {
      rounds: 1,
      drawDurationSeconds: 60,
      allowCustomWords: true,
    });

    // Public projection hides wordChoices & secretWord
    const pubChoosing = projectDrawGuessPublicState(state);
    expect(pubChoosing.maskedWord).toBe('');
    expect(projectDrawGuessPrivateView(state, 1)?.wordChoices).toHaveLength(3);
    expect(projectDrawGuessPrivateView(state, 2)?.wordChoices).toBeUndefined();

    // Drawer picks hard custom word (150đ)
    const startRes = applyDrawAndGuessAction(
      state,
      1,
      { type: 'choose_custom_word', word: 'phi hành gia', difficulty: 'hard' },
      1_000,
    );
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    state = startRes.nextState;

    // Player 2 sends a CLOSE guess -> NOT visible in publicChat, private notice only!
    const closeRes = applyDrawAndGuessAction(
      state,
      2,
      { type: 'submit_guess', text: 'phi hanh' },
      5_000,
    );
    expect(closeRes.ok).toBe(true);
    if (!closeRes.ok) return;
    state = closeRes.nextState;
    expect(state.publicChat.some((m) => m.text.includes('phi hanh'))).toBe(false);
    expect(projectDrawGuessPrivateView(state, 2)?.privateNotice?.kind).toBe('close');
    expect(projectDrawGuessPrivateView(state, 3)?.privateNotice).toBeNull();

    // Player 2 guesses fast without diacritics -> highest guesser score!
    const fastExact = applyDrawAndGuessAction(
      state,
      2,
      { type: 'submit_guess', text: 'phi hanh gia' },
      6_000,
    );
    expect(fastExact.ok).toBe(true);
    if (!fastExact.ok) return;
    state = fastExact.nextState;

    // Player 3 guesses slower -> lower score, and ALL guessers done -> drawer gets full 150đ!
    const slowExact = applyDrawAndGuessAction(
      state,
      3,
      { type: 'submit_guess', text: 'phi hành gia' },
      46_000,
    );
    expect(slowExact.ok).toBe(true);
    if (!slowExact.ok) return;
    state = slowExact.nextState;

    expect(state.phase).toBe('round_reveal');
    expect(state.drawerAwardedPoints).toBe(150);
    expect(state.scores['1']).toBe(150);
    expect((state.scores['2'] ?? 0) > (state.scores['3'] ?? 0)).toBe(true);
  });
});
