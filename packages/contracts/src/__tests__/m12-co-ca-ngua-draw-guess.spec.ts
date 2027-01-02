import { describe, expect, it } from 'vitest';
import {
  CO_CA_NGUA_COLORS,
  CO_CA_NGUA_HOME_COORDS,
  CO_CA_NGUA_RING_COORDS,
  DrawAndGuessConfigSchema,
  HOME_START_PROGRESS,
  TRACK_LEN,
  VIETNAMESE_CA_DAO_HARD_WORDS,
  VIETNAMESE_SCENE_WORDS,
  VIETNAMESE_EASY_WORDS,
  VIETNAMESE_MEDIUM_WORDS,
  applyCoCaNguaAction,
  applyDrawAndGuessAction,
  classifyVietnameseGuess,
  computeMaxHintsForWord,
  createInitialCoCaNguaState,
  createInitialDrawAndGuessState,
  formatMaskedWord,
  getBuiltinManifestByKey,
  isFamilyFriendlyVietnameseWord,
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
    expect(classifyVietnameseGuess('CONMEO', 'con mèo')).toBe('exact');
    expect(classifyVietnameseGuess('      gauTruc thaDIEU', 'gấu trúc thả diều')).toBe('exact');
    expect(classifyVietnameseGuess('gấu trúc'.normalize('NFD'), 'gấu trúc')).toBe('exact');
    expect(classifyVietnameseGuess('con mo', 'con mèo')).toBe('close');
    expect(classifyVietnameseGuess('tra sua', 'uống trà sữa')).toBe('close');
    expect(classifyVietnameseGuess('dan gay tai', 'đàn gảy tai trâu')).toBe('close');
    expect(classifyVietnameseGuess('dan gay tai trau', 'đàn gảy tai trâu')).toBe('exact');
    expect(classifyVietnameseGuess('máy bay', 'con mèo')).toBe('miss');

    expect(computeMaxHintsForWord('gà')).toBe(0);
    expect(computeMaxHintsForWord('mèo')).toBe(1);
    expect(computeMaxHintsForWord('con mèo')).toBe(2);
    expect(computeMaxHintsForWord('bạch tuộc')).toBe(3);
    expect(formatMaskedWord('con mèo', [1, 4])).toBe('_ o _   m _ _');
  });

  it('generates non-repeating Vietnamese dictionary & Ca dao choices across 35 turns', () => {
    const used: string[] = [];
    for (let t = 0; t < 35; t += 1) {
      const choices = pickWordChoicesForTurn(`unlimited-seed:${t}`, used);
      expect(choices[0].difficulty).toBe('easy');
      expect(choices[0].drawerMaxPoints).toBe(100);
      expect(choices[1].difficulty).toBe('medium');
      expect(choices[1].drawerMaxPoints).toBe(125);
      expect(choices[2].difficulty).toBe('hard');
      expect(choices[2].drawerMaxPoints).toBe(150);
      const isScene = choices[2].category === 'Tình huống vui';
      expect(isScene ? VIETNAMESE_SCENE_WORDS : VIETNAMESE_CA_DAO_HARD_WORDS).toContain(
        choices[2].word,
      );
      for (const opt of choices) {
        const norm = normalizeVietnameseGuess(opt.word);
        expect(used.includes(norm)).toBe(false);
        used.push(norm);
      }
    }
  });

  it('rejects custom words, awards 100/125/150 drawer points, hides close guesses, and records turnHistory', () => {
    let state = createInitialDrawAndGuessState(3, 'dg-seed-1', {
      rounds: 1,
      drawDurationSeconds: 60,
    });

    // Public projection hides wordChoices & secretWord
    const pubChoosing = projectDrawGuessPublicState(state);
    expect(pubChoosing.maskedWord).toBe('');
    expect(pubChoosing.turnHistory).toEqual([]);
    expect(projectDrawGuessPrivateView(state, 1)?.wordChoices).toHaveLength(3);
    expect(projectDrawGuessPrivateView(state, 2)?.wordChoices).toBeUndefined();

    // Custom words are strictly disallowed
    const customAttempt = applyDrawAndGuessAction(
      state,
      1,
      { type: 'choose_custom_word', word: 'tự nhập', difficulty: 'hard' },
      1_000,
    );
    expect(customAttempt.ok).toBe(false);

    // Drawer picks the Hard Ca dao / Thành ngữ option (150đ)
    const hardWord = state.wordChoices[2].word;
    const hardNorm = normalizeVietnameseGuess(hardWord);
    const startRes = applyDrawAndGuessAction(
      state,
      1,
      { type: 'choose_word', choiceIndex: 2 },
      1_000,
    );
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    state = startRes.nextState;
    expect(state.wordCategory).toBe(state.wordChoices[2].category);

    // Player 2 sends a CLOSE guess -> NOT visible in publicChat, private notice only!
    const closeGuess = hardNorm.slice(0, -1);
    const closeRes = applyDrawAndGuessAction(
      state,
      2,
      { type: 'submit_guess', text: closeGuess },
      5_000,
    );
    expect(closeRes.ok).toBe(true);
    if (!closeRes.ok) return;
    state = closeRes.nextState;
    expect(state.publicChat.some((m) => m.text.includes(closeGuess))).toBe(false);
    expect(projectDrawGuessPrivateView(state, 2)?.privateNotice?.kind).toBe('close');
    expect(projectDrawGuessPrivateView(state, 3)?.privateNotice).toBeNull();

    // Player 2 guesses fast without diacritics -> highest guesser score!
    const fastExact = applyDrawAndGuessAction(
      state,
      2,
      { type: 'submit_guess', text: hardNorm },
      6_000,
    );
    expect(fastExact.ok).toBe(true);
    if (!fastExact.ok) return;
    state = fastExact.nextState;

    // Player 3 guesses slower -> lower score, and ALL guessers done -> drawer gets full 150đ!
    const slowExact = applyDrawAndGuessAction(
      state,
      3,
      { type: 'submit_guess', text: hardWord },
      46_000,
    );
    expect(slowExact.ok).toBe(true);
    if (!slowExact.ok) return;
    state = slowExact.nextState;

    expect(state.phase).toBe('round_reveal');
    expect(state.drawerAwardedPoints).toBe(150);
    expect(state.scores['1']).toBe(150);
    expect((state.scores['2'] ?? 0) > (state.scores['3'] ?? 0)).toBe(true);
    expect(state.turnHistory).toHaveLength(1);
    expect(state.turnHistory[0]?.word).toBe(hardWord);
    expect(state.turnHistory[0]?.difficulty).toBe('hard');
    expect(state.turnHistory[0]?.drawerPoints).toBe(150);
    expect(state.turnHistory[0]?.pointsBySide['1']).toBe(150);
    expect(state.turnHistory[0]?.pointsBySide['2']).toBe(state.scores['2']);
    expect(state.turnHistory[0]?.pointsBySide['3']).toBe(state.scores['3']);

    // Advance to turn 2, pick Easy, timeout with 0 guessers -> turnHistory logs 0đ for every side
    const nextTurn = applyDrawAndGuessAction(state, 1, { type: 'advance_phase' }, 53_000);
    expect(nextTurn.ok).toBe(true);
    if (!nextTurn.ok) return;
    state = nextTurn.nextState;
    expect(state.phase).toBe('choosing_word');
    expect(state.turnHistory).toHaveLength(1);

    const easyStart = applyDrawAndGuessAction(
      state,
      state.drawerSide,
      { type: 'choose_word', choiceIndex: 0 },
      54_000,
    );
    expect(easyStart.ok).toBe(true);
    if (!easyStart.ok) return;
    const timeoutRes = applyDrawAndGuessAction(
      easyStart.nextState,
      easyStart.nextState.drawerSide,
      { type: 'advance_phase' },
      114_000,
    );
    expect(timeoutRes.ok).toBe(true);
    if (!timeoutRes.ok) return;
    expect(timeoutRes.nextState.turnHistory).toHaveLength(2);
    expect(timeoutRes.nextState.turnHistory[1]?.pointsBySide).toEqual({ '1': 0, '2': 0, '3': 0 });
  });

  it('keeps the tiers distinct and favors familiar sayings in the hard slot', () => {
    expect(VIETNAMESE_EASY_WORDS).toContain('con mèo');
    expect(VIETNAMESE_EASY_WORDS.every((w) => w.split(' ').length <= 3)).toBe(true);
    expect(VIETNAMESE_MEDIUM_WORDS).toContain('đánh cầu lông');
    expect(VIETNAMESE_CA_DAO_HARD_WORDS).toContain('ếch ngồi đáy giếng');
    expect(VIETNAMESE_SCENE_WORDS).toContain('gấu trúc thả diều');
    const hard = Array.from({ length: 500 }, (_, i) => pickWordChoicesForTurn('pool-' + i, [])[2]);
    const sayings = hard.filter((w) => VIETNAMESE_CA_DAO_HARD_WORDS.includes(w.word));
    expect(sayings.length).toBeGreaterThan(250);
    expect(sayings.length).toBeLessThan(450);
    expect(hard).toEqual(
      Array.from({ length: 500 }, (_, i) => pickWordChoicesForTurn('pool-' + i, [])[2]),
    );
  });

  it('never repeats any offered answer in a 10-player, 5-round match with every reroll', () => {
    let state = createInitialDrawAndGuessState(10, 'full-room', { rounds: 5 });
    const seen = new Set<string>();
    function act(action: Record<string, unknown>) {
      const result = applyDrawAndGuessAction(state, state.drawerSide, action, 1000);
      if (!result.ok) throw new Error(result.reason);
      state = result.nextState;
      return result.finished;
    }
    for (let t = 0; t < 50; t++) {
      for (let roll = 0; roll < 4; roll++) {
        if (roll) act({ type: 'reroll_words' });
        for (const opt of state.wordChoices) {
          const key = normalizeVietnameseGuess(opt.word).replaceAll(' ', '');
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
      }
      act({ type: 'choose_word', choiceIndex: t % 3 });
      act({ type: 'advance_phase' });
      expect(act({ type: 'advance_phase' })).toBe(t === 49);
    }
    expect(seen.size).toBe(600);
  });

  it('ships >1,000 clean, unique, family-friendly entries per difficulty tier and 1–5 rounds / 60-80-100s setup options', () => {
    expect(VIETNAMESE_EASY_WORDS.length).toBeGreaterThan(1000);
    expect(VIETNAMESE_MEDIUM_WORDS.length).toBeGreaterThan(1000);
    expect(VIETNAMESE_CA_DAO_HARD_WORDS.length).toBeGreaterThanOrEqual(200);
    expect(VIETNAMESE_CA_DAO_HARD_WORDS.length + VIETNAMESE_SCENE_WORDS.length).toBeGreaterThan(
      1100,
    );

    const allEntries = [
      ...VIETNAMESE_EASY_WORDS,
      ...VIETNAMESE_MEDIUM_WORDS,
      ...VIETNAMESE_CA_DAO_HARD_WORDS,
      ...VIETNAMESE_SCENE_WORDS,
    ];
    const cleanLowerViRegex =
      /^[a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ\s]+$/;
    const seen = new Set<string>();

    for (const entry of allEntries) {
      expect(entry).toBe(entry.toLowerCase().trim());
      expect(entry).toMatch(cleanLowerViRegex);
      expect(isFamilyFriendlyVietnameseWord(entry)).toBe(true);
      expect(entry).toBe(entry.normalize('NFC').replace(/\s+/g, ' '));
      const norm = normalizeVietnameseGuess(entry).replaceAll(' ', '');
      expect(norm.length).toBeGreaterThan(0);
      expect(seen.has(norm)).toBe(false);
      seen.add(norm);
    }
    expect(seen.size).toBe(allEntries.length);

    const manifest = getBuiltinManifestByKey('draw-and-guess');
    expect(manifest).toBeDefined();
    expect(manifest?.defaultConfig).toEqual({ rounds: 2, drawDurationSeconds: 80 });

    const roundsField = manifest?.uiConfigFields.find((f) => f.key === 'rounds');
    const durationField = manifest?.uiConfigFields.find((f) => f.key === 'drawDurationSeconds');
    expect(roundsField?.options?.map((o) => o.value)).toEqual([1, 2, 3, 4, 5]);
    expect(durationField?.defaultValue).toBe(80);
    expect(durationField?.options?.map((o) => o.value)).toEqual([60, 80, 100]);

    expect(DrawAndGuessConfigSchema.parse({})).toEqual({ rounds: 2, drawDurationSeconds: 80 });
  });
});
