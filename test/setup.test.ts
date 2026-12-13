// Dealing, the quickdraw start and swapping.

import { describe, expect, it } from 'vitest';
import { cardId, seededRng } from '../src/engine/cards.ts';
import { applyMove, autoQuickdrawMove, computeStartRank, createGame } from '../src/engine/engine.ts';
import { DEFAULT_RULES } from '../src/engine/rules.ts';
import { game, ids, ok, refused } from './helpers.ts';

describe('dealing', () => {
  it('deals 3 face-down, 3 face-up and 3 hand cards to each player', () => {
    const s = createGame(['a', 'b', 'c', 'd'], seededRng(1));
    for (const p of s.players) {
      expect(p.faceDown).toHaveLength(3);
      expect(p.faceUp).toHaveLength(3);
      expect(p.hand).toHaveLength(3);
    }
    expect(s.deck).toHaveLength(52 - 4 * 9);
  });

  it('uses every card of one 52-card deck exactly once', () => {
    const s = createGame(['a', 'b', 'c'], seededRng(2));
    const all = [...s.deck, ...s.players.flatMap((p) => [...p.hand, ...p.faceUp, ...p.faceDown])];
    expect(new Set(all.map(cardId)).size).toBe(52);
    expect(all).toHaveLength(52);
  });

  it('starts in the quickdraw with nobody to move and nobody locked in', () => {
    const s = createGame(['a', 'b'], seededRng(3));
    expect(s.phase).toBe('quickdraw');
    expect(s.turn).toBeNull();
    expect(s.pile).toEqual([]);
    expect(s.players.every((p) => !p.hasHadFirstTurn)).toBe(true);
  });

  it('gives the same deal for the same seed', () => {
    expect(createGame(['a', 'b'], seededRng(42))).toEqual(createGame(['a', 'b'], seededRng(42)));
  });

  it('uses the default rules unless told otherwise', () => {
    expect(createGame(['a', 'b'], seededRng(1)).rules).toEqual(DEFAULT_RULES);
    expect(createGame(['a', 'b'], seededRng(1), { timeoutPenalty: 'strikes' }).rules.timeoutPenalty).toBe('strikes');
  });

  it('allows 2 to 4 players with unique names', () => {
    expect(() => createGame(['a'], seededRng(1))).toThrow();
    expect(() => createGame(['a', 'b', 'c', 'd', 'e'], seededRng(1))).toThrow();
    expect(() => createGame(['a', 'a'], seededRng(1))).toThrow();
  });
});

describe('start rank', () => {
  it('is 3 when anyone holds a 3 in hand or face up', () => {
    const s = game({ phase: 'quickdraw', players: [{ hand: '5H 9C KD', faceUp: '3S 8D 8H' }, { hand: '4C' }] });
    expect(computeStartRank(s.players)).toBe(3);
  });

  it('moves up to 4, 5 and so on when nobody holds a 3', () => {
    const s = game({ phase: 'quickdraw', players: [{ hand: '6H 9C', faceUp: 'KD' }, { hand: '5C 5D' }] });
    expect(computeStartRank(s.players)).toBe(5);
  });

  it('ignores face-down cards, which nobody can see', () => {
    const s = game({ phase: 'quickdraw', players: [{ hand: '6H', faceDown: '3C' }, { hand: '7C' }] });
    expect(computeStartRank(s.players)).toBe(6);
  });
});

describe('quickdraw', () => {
  const dealt = () =>
    game({
      phase: 'quickdraw',
      players: [
        { hand: '3H 9C KD', faceUp: '3S 8D JH', faceDown: '2C 4C 5C' },
        { hand: '3D 6C 6D', faceUp: '7H 9H QH', faceDown: '2D 4D 5D' },
        { hand: '4S 6S AS', faceUp: '5S 9S QS', faceDown: '2S 7S 8S' },
      ],
      deck: '4H 5H 10C 10D',
    });

  it('lets the first player to play a 3 from hand start; they draw up and play passes on', () => {
    const s = ok(applyMove(dealt(), { type: 'play', player: 'p2', cards: ['3D'] }));
    expect(s.phase).toBe('playing');
    expect(ids(s.pile)).toBe('3D');
    expect(ids(s.players[1]!.hand)).toBe('6C 6D 4H');
    expect(s.turn).toBe(2);
    expect(s.players[1]!.hasHadFirstTurn).toBe(true);
  });

  it('refuses a card that is not the start rank', () => {
    refused(applyMove(dealt(), { type: 'play', player: 'p3', cards: ['4S'] }), /3/);
  });

  it('allows several 3s together, from hand and face-up mixed', () => {
    const s = ok(applyMove(dealt(), { type: 'play', player: 'p1', cards: ['3H', '3S'], refill: ['9C'] }));
    expect(ids(s.pile)).toBe('3H 3S');
    expect(ids(s.players[0]!.faceUp)).toBe('8D JH 9C');
    expect(ids(s.players[0]!.hand)).toBe('KD 4H 5H');
  });

  it('makes a player who played a face-up 3 refill face-up from hand before drawing', () => {
    const start = dealt();
    refused(applyMove(start, { type: 'play', player: 'p1', cards: ['3S'] }), /refill/i);
    refused(applyMove(start, { type: 'play', player: 'p1', cards: ['3S'], refill: ['8D'] }), /hand/i);
    const s = ok(applyMove(start, { type: 'play', player: 'p1', cards: ['3S'], refill: ['KD'] }));
    expect(ids(s.players[0]!.faceUp)).toBe('8D JH KD');
    expect(ids(s.players[0]!.hand)).toBe('3H 9C 4H');
    expect(s.players[0]!.hand).toHaveLength(3);
  });

  it('refuses a refill when no face-up card was played', () => {
    refused(applyMove(dealt(), { type: 'play', player: 'p1', cards: ['3H'], refill: ['9C'] }), /refill/i);
  });

  it('is won by whoever reaches the server first; the loser now has to wait their turn', () => {
    const s = ok(applyMove(dealt(), { type: 'play', player: 'p2', cards: ['3D'] }));
    refused(applyMove(s, { type: 'play', player: 'p1', cards: ['3H'] }), /turn/i);
  });

  it('refuses moves other than swaps and the start play during the quickdraw', () => {
    refused(applyMove(dealt(), { type: 'pickup', player: 'p1' }));
  });
});

describe('swapping', () => {
  it('exchanges a hand card with a face-up card', () => {
    const start = game({ phase: 'quickdraw', players: [{ hand: '3H 9C', faceUp: 'KD 8D' }, { hand: '4C' }] });
    const s = ok(applyMove(start, { type: 'swap', player: 'p1', handCard: '9C', faceUpCard: 'KD' }));
    expect(ids(s.players[0]!.hand)).toBe('3H KD');
    expect(ids(s.players[0]!.faceUp)).toBe('9C 8D');
  });

  it("refuses cards that aren't where the move says", () => {
    const start = game({ phase: 'quickdraw', players: [{ hand: '3H 9C', faceUp: 'KD 8D' }, { hand: '4C' }] });
    refused(applyMove(start, { type: 'swap', player: 'p1', handCard: 'KD', faceUpCard: '9C' }));
  });

  it('stays open for others after the quickdraw is won, until their own first turn', () => {
    const start = game({
      phase: 'quickdraw',
      players: [{ hand: '3H 9C KD', faceUp: 'JD JS JC' }, { hand: '5D 6C', faceUp: 'AH' }, { hand: '7C 8C', faceUp: 'QC' }],
    });
    let s = ok(applyMove(start, { type: 'play', player: 'p1', cards: ['3H'] }));
    refused(applyMove(s, { type: 'swap', player: 'p1', handCard: '9C', faceUpCard: 'JD' }), /first turn/i);
    // p3 isn't up yet and can still swap.
    s = ok(applyMove(s, { type: 'swap', player: 'p3', handCard: '7C', faceUpCard: 'QC' }));
    // p2 is up, can still swap, then plays and is locked in.
    s = ok(applyMove(s, { type: 'swap', player: 'p2', handCard: '6C', faceUpCard: 'AH' }));
    s = ok(applyMove(s, { type: 'play', player: 'p2', cards: ['5D'] }));
    refused(applyMove(s, { type: 'swap', player: 'p2', handCard: 'AH', faceUpCard: '6C' }), /first turn/i);
  });
});

describe('automatic quickdraw (nobody played in time)', () => {
  it('plays for the first player in seat order holding the start rank, from hand if possible', () => {
    const s = game({ phase: 'quickdraw', players: [{ hand: '4C 9C KD' }, { hand: '5D 6C', faceUp: '3S 8D JH' }, { hand: '3H 7C 8C' }] });
    expect(autoQuickdrawMove(s)).toEqual({ type: 'play', player: 'p2', cards: ['3S'], refill: ['5D'] });
    ok(applyMove(s, autoQuickdrawMove(s)));
    const handFirst = game({ phase: 'quickdraw', players: [{ hand: '3D 9C', faceUp: '3S' }, { hand: '4C' }] });
    expect(autoQuickdrawMove(handFirst)).toEqual({ type: 'play', player: 'p1', cards: ['3D'] });
  });

  it('always produces a legal move on a real deal', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = createGame(['a', 'b', 'c', 'd'], seededRng(seed));
      ok(applyMove(s, autoQuickdrawMove(s)));
    }
  });
});
