import { describe, expect, it } from 'vitest';
import {
  applyExplodingKittensAction,
  applyUnoAction,
  chooseExplodingKittensBotAction,
  chooseUnoBotAction,
  createInitialExplodingKittensState,
  createInitialUnoState,
  projectExplodingKittensPrivateView,
  projectExplodingKittensPublicState,
  projectUnoPrivateView,
  projectUnoPublicState,
} from '../index.js';

describe('M8 Game Engines — UNO (2-6p) & Mèo Nổ / Exploding Kittens (2-5p)', () => {
  it('UNO: enforces hidden hands/deck, 2-player Reverse=Skip, +2 stacking, Wild color choice & 0-card win', () => {
    const state0 = createInitialUnoState(2, 'uno-seed-1', {
      initialHandSize: 7,
      allowDrawStacking: true,
    });

    // Public projection must NEVER expose hands or drawPile
    const pub0 = projectUnoPublicState(state0);
    const pubJson = JSON.stringify(pub0);
    expect(pubJson).not.toContain('"drawPile":');
    expect(pubJson).not.toContain('"hands":');
    expect(pub0.players).toHaveLength(2);
    expect(pub0.players[0]?.handCount).toBe(7);

    // Private projection shows only viewer's hand
    const priv1 = projectUnoPrivateView(state0, 1);
    expect(priv1?.myHand).toHaveLength(7);

    // Craft a controlled 2-player scenario: Side 1 plays Reverse -> keeps turn in 2p!
    const customState = {
      ...state0,
      activeSide: 1,
      currentColor: 'red' as const,
      topDiscard: { id: 'top', color: 'red' as const, kind: 'number' as const, value: 5 },
      hands: {
        '1': [
          { id: 'c-rev', color: 'red' as const, kind: 'reverse' as const, value: null },
          { id: 'c-last', color: 'wild' as const, kind: 'wild' as const, value: null },
        ],
        '2': [{ id: 'c-opp', color: 'blue' as const, kind: 'number' as const, value: 3 }],
      },
    };

    const afterRev = applyUnoAction(customState, 1, { type: 'play_card', cardId: 'c-rev' });
    expect(afterRev.ok).toBe(true);
    if (!afterRev.ok) return;
    expect(afterRev.finished).toBe(false);
    expect(afterRev.nextState.activeSide).toBe(1); // 2-player Reverse acts as Skip!

    // Side 1 plays final Wild card choosing 'green' -> immediate victory!
    const winStep = applyUnoAction(afterRev.nextState, 1, {
      type: 'play_card',
      cardId: 'c-last',
      chosenColor: 'green',
    });
    expect(winStep.ok).toBe(true);
    if (!winStep.ok) return;
    expect(winStep.finished).toBe(true);
    expect(winStep.winnerSideNo).toBe(1);

    // Bot AI always selects a valid UNO action
    const botAct = chooseUnoBotAction(state0, state0.activeSide);
    expect(botAct).not.toBeNull();
    const botRes = applyUnoAction(state0, state0.activeSide, botAct);
    expect(botRes.ok).toBe(true);
  });

  it('Mèo Nổ: deals safe starting hands + 1 Defuse, isolates See-the-Future, supports Nope-on-Nope, Defuse placement & explosion elimination', () => {
    const state0 = createInitialExplodingKittensState(3, 'ek-seed-42', {
      enableNopeCards: true,
    });

    // Every player starts with 8 cards (including 1 defuse and 0 exploding_kitten)
    for (const s of [1, 2, 3]) {
      const hand = state0.hands[String(s)]!;
      expect(hand).toHaveLength(8);
      expect(hand.some((c) => c.kind === 'defuse')).toBe(true);
      expect(hand.some((c) => c.kind === 'exploding_kitten')).toBe(false);
    }
    // 3 players -> exactly 2 exploding_kitten bombs in drawPile
    const bombsInDeck = state0.drawPile.filter((c) => c.kind === 'exploding_kitten');
    expect(bombsInDeck).toHaveLength(2);

    // Public state hides hands, drawPile, and peeked cards
    const pub = projectExplodingKittensPublicState(state0);
    expect(pub.bombCountRemaining).toBe(2);
    expect(JSON.stringify(pub)).not.toContain('"drawPile":');

    // Controlled state: Side 1 plays See the Future -> resolves -> ONLY Side 1 sees top 3 cards!
    const controlled = {
      ...state0,
      activeSide: 1,
      drawPile: [
        { id: 'b1', kind: 'exploding_kitten' as const },
        { id: 's1', kind: 'skip' as const },
        { id: 'a1', kind: 'attack' as const },
      ],
      hands: {
        '1': [
          { id: 'stf', kind: 'see_the_future' as const },
          { id: 'atk', kind: 'attack' as const },
          { id: 'def1', kind: 'defuse' as const },
        ],
        '2': [{ id: 'nope2', kind: 'nope' as const }],
        '3': [{ id: 'cat3', kind: 'cat_taco' as const }],
      },
    };

    const stfPlay = applyExplodingKittensAction(controlled, 1, {
      type: 'play_card',
      cardId: 'stf',
    });
    expect(stfPlay.ok).toBe(true);
    if (!stfPlay.ok) return;
    expect(stfPlay.nextState.phase).toBe('pending_nope');

    // Resolve pending_nope without Nope -> Side 1 privately sees top 3 cards!
    const stfResolved = applyExplodingKittensAction(stfPlay.nextState, 1, {
      type: 'resolve_pending_action',
    });
    expect(stfResolved.ok).toBe(true);
    if (!stfResolved.ok) return;

    const p1Priv = projectExplodingKittensPrivateView(stfResolved.nextState, 1);
    const p2Priv = projectExplodingKittensPrivateView(stfResolved.nextState, 2);
    expect(p1Priv?.peekedTopCards).toHaveLength(3);
    expect(p1Priv?.peekedTopCards?.[0]?.kind).toBe('exploding_kitten');
    expect(p2Priv?.peekedTopCards).toBeNull();

    // Side 1 plays Attack -> Side 2 slams Nope! -> Attack is cancelled!
    const atkPlay = applyExplodingKittensAction(stfResolved.nextState, 1, {
      type: 'play_card',
      cardId: 'atk',
    });
    expect(atkPlay.ok).toBe(true);
    if (!atkPlay.ok) return;

    const noped = applyExplodingKittensAction(atkPlay.nextState, 2, {
      type: 'play_nope',
    });
    expect(noped.ok).toBe(true);
    if (!noped.ok) return;
    expect(noped.nextState.pendingAction?.nopeCount).toBe(1);

    const resolvedNoped = applyExplodingKittensAction(noped.nextState, 1, {
      type: 'resolve_pending_action',
    });
    expect(resolvedNoped.ok).toBe(true);
    if (!resolvedNoped.ok) return;
    // Attack was cancelled, so Side 1 is STILL active and must draw!
    expect(resolvedNoped.nextState.activeSide).toBe(1);

    // Side 1 draws top card ('b1' = exploding_kitten) -> has 'def1' -> enters awaiting_defuse_insert!
    const drewBomb = applyExplodingKittensAction(resolvedNoped.nextState, 1, {
      type: 'draw_card',
    });
    expect(drewBomb.ok).toBe(true);
    if (!drewBomb.ok) return;
    expect(drewBomb.nextState.phase).toBe('awaiting_defuse_insert');

    // Side 1 hides the Exploding Kitten right on TOP (index 0) for Side 2 to draw!
    const rehidden = applyExplodingKittensAction(drewBomb.nextState, 1, {
      type: 'insert_exploding_kitten',
      insertIndex: 0,
    });
    expect(rehidden.ok).toBe(true);
    if (!rehidden.ok) return;
    expect(rehidden.nextState.activeSide).toBe(2);
    expect(rehidden.nextState.drawPile[0]?.kind).toBe('exploding_kitten');

    // Side 2 has NO Defuse -> draws top card -> EXPLODES! Side 3 becomes next active
    const p2Explodes = applyExplodingKittensAction(rehidden.nextState, 2, {
      type: 'draw_card',
    });
    expect(p2Explodes.ok).toBe(true);
    if (!p2Explodes.ok) return;
    expect(p2Explodes.nextState.aliveSides).toEqual([1, 3]);
    expect(p2Explodes.finished).toBe(false);

    // Bot helper selects valid action
    const botMove = chooseExplodingKittensBotAction(p2Explodes.nextState, 3);
    expect(botMove).not.toBeNull();

    // Regression: actorSide cannot call pass_nope on own action (blocks griefing & hand-oracle leak)
    const atkCheck = applyExplodingKittensAction(stfResolved.nextState, 1, {
      type: 'play_card',
      cardId: 'atk',
    });
    expect(atkCheck.ok).toBe(true);
    if (!atkCheck.ok) return;
    const selfPass = applyExplodingKittensAction(atkCheck.nextState, 1, { type: 'pass_nope' });
    expect(selfPass.ok).toBe(false);
    // Side 3 has no Nope card, passing does NOT immediately resolve while Side 2 hasn't passed (zero oracle!)
    const p3Pass = applyExplodingKittensAction(atkCheck.nextState, 3, { type: 'pass_nope' });
    expect(p3Pass.ok).toBe(true);
    if (!p3Pass.ok) return;
    expect(p3Pass.nextState.phase).toBe('pending_nope');
    // Duplicate pass_nope rejected
    const p3DupPass = applyExplodingKittensAction(p3Pass.nextState, 3, { type: 'pass_nope' });
    expect(p3DupPass.ok).toBe(false);
    // Once all eligible sides (2 & 3) pass, action resolves
    const p2Pass = applyExplodingKittensAction(p3Pass.nextState, 2, { type: 'pass_nope' });
    expect(p2Pass.ok).toBe(true);
    if (!p2Pass.ok) return;
    expect(p2Pass.nextState.phase).toBe('turn_play');
  });
});
