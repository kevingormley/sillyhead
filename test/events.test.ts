// The events each move reports, in order.

import { describe, expect, it } from 'vitest';
import { applyMove } from '../src/engine/engine.ts';
import type { GameEvent, GameState, Move } from '../src/engine/types.ts';
import { game } from './helpers.ts';

function eventsOf(state: GameState, move: Move): GameEvent[] {
  const result = applyMove(state, move);
  if (!result.ok) throw new Error(result.error);
  return result.events;
}

describe('events', () => {
  it('swap', () => {
    const s = game({ phase: 'quickdraw', players: [{ hand: '3H 9C', faceUp: 'KD' }, { hand: '4C' }] });
    expect(eventsOf(s, { type: 'swap', player: 'p1', handCard: '9C', faceUpCard: 'KD' })).toEqual([
      { type: 'swapped', player: 'p1', handCard: '9C', faceUpCard: 'KD' },
    ]);
  });

  it('quickdraw with hand and face-up 3s, a refill and a draw', () => {
    const s = game({
      phase: 'quickdraw',
      players: [{ hand: '3H 9C KD', faceUp: '3S 8D JH' }, { hand: '4C' }],
      deck: '4H 5H',
    });
    expect(eventsOf(s, { type: 'play', player: 'p1', cards: ['3H', '3S'], refill: ['9C'] })).toEqual([
      { type: 'played', player: 'p1', cards: ['3H', '3S'], from: 'handAndFaceUp' },
      { type: 'refilled', player: 'p1', cards: ['9C'] },
      { type: 'drew', player: 'p1', count: 2 },
    ]);
  });

  it('a 10 burns, then the player draws', () => {
    const s = game({ players: [{ hand: '10C 4C 5C' }, { hand: '3D' }], pile: '9H', deck: 'JC' });
    expect(eventsOf(s, { type: 'play', player: 'p1', cards: ['10C'] })).toEqual([
      { type: 'played', player: 'p1', cards: ['10C'], from: 'hand' },
      { type: 'burned', player: 'p1', reason: 'ten' },
      { type: 'drew', player: 'p1', count: 1 },
    ]);
  });

  it('four of a kind burns', () => {
    const s = game({ players: [{ hand: 'QS 4C' }, { hand: '3D' }], pile: 'QC QD QH' });
    expect(eventsOf(s, { type: 'play', player: 'p1', cards: ['QS'] })).toContainEqual({
      type: 'burned', player: 'p1', reason: 'fourOfAKind',
    });
  });

  it('a failed flip reveals the card, then picks up', () => {
    const s = game({ players: [{ faceDown: '4C KC' }, { hand: '3D' }], pile: '8H 9H' });
    expect(eventsOf(s, { type: 'flip', player: 'p1', index: 0 })).toEqual([
      { type: 'flipFailed', player: 'p1', card: '4C' },
      { type: 'pickedUp', player: 'p1', count: 2 },
    ]);
  });

  it('a timeout, then the automatic move', () => {
    const s = game({ players: [{ hand: '4C' }, { hand: '3D' }], pile: '9H' });
    expect(eventsOf(s, { type: 'timeout', player: 'p1' })).toEqual([
      { type: 'timedOut', player: 'p1', strikes: 1 },
      { type: 'pickedUp', player: 'p1', count: 1 },
    ]);
  });

  it('a skipped turn under the strikes rule', () => {
    const s = game({ rules: { timeoutPenalty: 'strikes' }, players: [{ hand: '4C', strikes: 1 }, { hand: '3D' }] });
    expect(eventsOf(s, { type: 'timeout', player: 'p1' })).toEqual([
      { type: 'timedOut', player: 'p1', strikes: 2 },
      { type: 'skipped', player: 'p1' },
    ]);
  });

  it('autoPlay for a disconnected player', () => {
    const s = game({ players: [{ hand: '4C 9C' }, { hand: '3D' }], pile: '8H' });
    expect(eventsOf(s, { type: 'autoPlay', player: 'p1' })).toEqual([
      { type: 'autoPlayed', player: 'p1' },
      { type: 'played', player: 'p1', cards: ['9C'], from: 'hand' },
    ]);
  });

  it('going out and the end of the game', () => {
    const s = game({ players: [{ faceUp: 'KC' }, { hand: '3D' }], pile: '8H' });
    expect(eventsOf(s, { type: 'play', player: 'p1', cards: ['KC'] })).toEqual([
      { type: 'played', player: 'p1', cards: ['KC'], from: 'faceUp' },
      { type: 'wentOut', player: 'p1', place: 1 },
      { type: 'gameOver', finishOrder: ['p1', 'p2'] },
    ]);
  });
});
