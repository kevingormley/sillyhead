// Whole-game checks: play many random games with a simple bot and confirm
// properties that should always hold, whatever the cards.

import { describe, expect, it } from 'vitest';
import { cardId, seededRng } from '../src/engine/cards.ts';
import { applyMove, canPlayRank, createGame, playSource } from '../src/engine/engine.ts';
import type { GameState, Move } from '../src/engine/types.ts';
import { viewFor } from '../src/protocol/view.ts';

/** Specials (2 and 10) are worth saving, so a sensible bot plays them last. */
const keepValue = (rank: number) => (rank === 2 || rank === 10 ? 100 + rank : rank);

/**
 * A simple bot. Usually sensible: the lowest normal legal rank, all copies.
 * One time in five it plays a random legal card instead, to reach odd states.
 */
function botMove(s: GameState, rng: () => number): Move {
  // Now and then the server steps in for the player whose turn it is.
  if (s.phase === 'playing' && rng() < 0.1) {
    return { type: rng() < 0.5 ? 'timeout' : 'autoPlay', player: s.players[s.turn!]!.id };
  }
  if (s.phase === 'quickdraw') {
    const p = s.players.find((q) => [...q.hand, ...q.faceUp].some((c) => c.rank === s.startRank))!;
    const card = [...p.hand, ...p.faceUp].find((c) => c.rank === s.startRank)!;
    const fromFaceUp = p.faceUp.includes(card);
    const refill = fromFaceUp ? [cardId(p.hand[0]!)] : [];
    return { type: 'play', player: p.id, cards: [cardId(card)], refill };
  }
  const p = s.players[s.turn!]!;
  const source = playSource(p)!;
  if (source === 'faceDown') return { type: 'flip', player: p.id, index: Math.floor(rng() * p.faceDown.length) };
  const legal = p[source].filter((c) => canPlayRank(s, c.rank));
  if (legal.length === 0) return { type: 'pickup', player: p.id };
  if (rng() < 0.2) {
    const pick = legal[Math.floor(rng() * legal.length)]!;
    return { type: 'play', player: p.id, cards: [cardId(pick)] };
  }
  const lowest = legal.reduce((a, b) => (keepValue(b.rank) < keepValue(a.rank) ? b : a));
  const cards = legal.filter((c) => c.rank === lowest.rank);
  return { type: 'play', player: p.id, cards: cards.map(cardId) };
}

/** Every player's view must leave out other hands, all face-down cards and the deck. */
function checkNoLeaks(s: GameState): void {
  for (const me of s.players) {
    const json = JSON.stringify(viewFor(s, me.id));
    const hidden = [...s.deck, ...s.players.flatMap((p) => (p === me ? p.faceDown : [...p.hand, ...p.faceDown]))];
    for (const card of hidden) {
      if (json.includes(`"${cardId(card)}"`)) throw new Error(`${me.id} can see ${cardId(card)}`);
    }
  }
}

function countCards(s: GameState): number {
  return s.deck.length + s.pile.length + s.burned.length +
    s.players.reduce((n, p) => n + p.hand.length + p.faceUp.length + p.faceDown.length, 0);
}

describe('random full games', () => {
  it('always finish, keep all 52 cards, and never leave a player without a legal move or leak hidden cards, under both timeout rules', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = seededRng(seed);
      const players = ['a', 'b', 'c', 'd'].slice(0, 2 + (seed % 3));
      let s = createGame(players, rng, { timeoutPenalty: seed % 2 ? 'autoPlay' : 'strikes' });
      let moves = 0;
      while (s.phase !== 'finished') {
        const move = botMove(s, rng);
        const result = applyMove(s, move);
        if (!result.ok) throw new Error(`seed ${seed}, move ${moves}: ${JSON.stringify(move)} refused: ${result.error}`);
        s = result.state;
        expect(countCards(s)).toBe(52);
        checkNoLeaks(s);
        if (++moves > 5000) throw new Error(`seed ${seed}: game did not finish`);
      }
      expect(new Set(s.finishOrder)).toEqual(new Set(players));
      expect(s.finishOrder).toHaveLength(players.length);
    }
  });
});
