// Normal turns and the special cards.

import { describe, expect, it } from 'vitest';
import { applyMove } from '../src/engine/engine.ts';
import type { GameState } from '../src/engine/types.ts';
import { game, ids, ok, refused } from './helpers.ts';

const play = (s: GameState, player: string, ...cards: string[]) =>
  applyMove(s, { type: 'play', player, cards });

describe('playing on the pile', () => {
  const onPile = (pile: string, hand: string) =>
    game({ players: [{ hand, faceDown: '4C' }, { hand: '9D', faceDown: '4D' }], pile });

  it('must beat or match the top card', () => {
    refused(play(onPile('9H', '8C'), 'p1', '8C'), /beat/i);
    ok(play(onPile('9H', '9C'), 'p1', '9C'));
    ok(play(onPile('9H', 'JC'), 'p1', 'JC'));
  });

  it('treats ace as high', () => {
    ok(play(onPile('KH', 'AC'), 'p1', 'AC'));
    refused(play(onPile('AH', 'KC'), 'p1', 'KC'));
  });

  it('accepts anything on an empty pile', () => {
    ok(play(onPile('', '4C'), 'p1', '4C'));
  });

  it('allows several cards of one rank, but not mixed ranks', () => {
    const s = ok(play(onPile('5H', '8C 8S 9C'), 'p1', '8C', '8S'));
    expect(ids(s.pile)).toBe('5H 8C 8S');
    refused(play(onPile('5H', '8C 9C'), 'p1', '8C', '9C'), /rank/i);
  });

  it('does not force playing every card of a rank', () => {
    const s = ok(play(onPile('5H', '8C 8S 9C'), 'p1', '8C'));
    expect(ids(s.players[0]!.hand)).toBe('8S 9C');
  });

  it('refuses a play out of turn, or of cards the player does not have', () => {
    refused(play(onPile('5H', '8C'), 'p2', '9D'), /turn/i);
    refused(play(onPile('5H', '8C'), 'p1', 'QD'));
    refused(play(onPile('5H', '8C'), 'p1'));
  });

  it('passes the turn clockwise', () => {
    const s = ok(play(onPile('5H', '8C'), 'p1', '8C'));
    expect(s.turn).toBe(1);
  });

  it('draws back up to 3 in hand while the deck lasts', () => {
    const start = game({ players: [{ hand: '6C 6D 9C 9D' }, { hand: '4D' }], deck: 'JC QC KC' });
    expect(ids(ok(play(start, 'p1', '6C', '6D')).players[0]!.hand)).toBe('9C 9D JC');
    const short = game({ players: [{ hand: '6C 6D 9C' }, { hand: '4D' }], deck: 'JC' });
    const s = ok(play(short, 'p1', '6C', '6D'));
    expect(ids(s.players[0]!.hand)).toBe('9C JC');
    expect(s.deck).toEqual([]);
  });
});

describe('playing from face-up cards', () => {
  it('is refused while the player still has hand cards', () => {
    const s = game({ players: [{ hand: '4C', faceUp: '9H' }, { hand: '4D' }] });
    refused(play(s, 'p1', '9H'), /hand/i);
  });

  it('is allowed once hand and deck are empty, several of a rank at once', () => {
    const start = game({ players: [{ faceUp: '9H 9S KD', faceDown: '4C' }, { hand: '4D' }], pile: '5C' });
    const s = ok(play(start, 'p1', '9H', '9S'));
    expect(ids(s.players[0]!.faceUp)).toBe('KD');
  });

  it('cannot be combined with hand cards outside the quickdraw', () => {
    const s = game({ players: [{ hand: '9C', faceUp: '9H' }, { hand: '4D' }] });
    refused(play(s, 'p1', '9C', '9H'));
  });
});

describe('picking up', () => {
  it('takes the whole pile into hand and ends the turn when nothing can be played', () => {
    const start = game({ players: [{ hand: '4C 5C' }, { hand: '4D' }], pile: '8H QH' });
    const s = ok(applyMove(start, { type: 'pickup', player: 'p1' }));
    expect(ids(s.players[0]!.hand)).toBe('4C 5C 8H QH');
    expect(s.pile).toEqual([]);
    expect(s.turn).toBe(1);
  });

  it('is refused when the player could play (special cards count)', () => {
    refused(applyMove(game({ players: [{ hand: '4C KC' }, { hand: '4D' }], pile: 'QH' }), { type: 'pickup', player: 'p1' }), /must play/i);
    refused(applyMove(game({ players: [{ hand: '4C 2C' }, { hand: '4D' }], pile: 'AH' }), { type: 'pickup', player: 'p1' }), /must play/i);
  });
});

describe('2 resets the pile', () => {
  it('can be played on anything, including a King or an active 7', () => {
    ok(play(game({ players: [{ hand: '2C 4C' }, { hand: '4D' }], pile: 'KH' }), 'p1', '2C'));
    ok(play(game({ players: [{ hand: '2C 4C' }, { hand: '4D' }], pile: '7H', sevenActive: true }), 'p1', '2C'));
  });

  it('lets the next player play anything', () => {
    const s = ok(play(game({ players: [{ hand: '2C 4C' }, { hand: '3D 5D' }], pile: 'AH' }), 'p1', '2C'));
    ok(play(s, 'p2', '3D'));
  });
});

describe('10 burns the pile', () => {
  it('can be played on anything, clears the pile and gives another turn', () => {
    const start = game({ players: [{ hand: '10C 4C' }, { hand: '3D' }], pile: '9H AH' });
    const s = ok(play(start, 'p1', '10C'));
    expect(s.pile).toEqual([]);
    expect(ids(s.burned)).toBe('9H AH 10C');
    expect(s.turn).toBe(0);
  });

  it('can be played on an active 7', () => {
    ok(play(game({ players: [{ hand: '10C 4C' }, { hand: '3D' }], pile: '7H', sevenActive: true }), 'p1', '10C'));
  });
});

describe('7 means seven or lower', () => {
  const afterSeven = (hand: string) =>
    ok(play(game({ players: [{ hand: '7C 4C' }, { hand, faceDown: '4D' }, { hand: 'KS', faceDown: '4S' }], pile: '5H' }), 'p1', '7C'));

  it('restricts the next player to 7 or lower', () => {
    const s = afterSeven('8D 3D');
    expect(s.sevenActive).toBe(true);
    refused(play(s, 'p2', '8D'), /7 or lower/i);
    ok(play(s, 'p2', '3D'));
  });

  it('ends after that one turn', () => {
    const s = ok(play(afterSeven('3D'), 'p2', '3D'));
    expect(s.sevenActive).toBe(false);
    ok(play(s, 'p3', 'KS'));
  });

  it('is passed on when the next player also plays a 7', () => {
    const s = ok(play(afterSeven('7D'), 'p2', '7D'));
    expect(s.sevenActive).toBe(true);
    refused(play(s, 'p3', 'KS'));
  });

  it('forces a pickup when the next player has nothing 7 or lower', () => {
    const s = afterSeven('8D KD');
    const after = ok(applyMove(s, { type: 'pickup', player: 'p2' }));
    expect(after.sevenActive).toBe(false);
  });
});

describe('four of a kind burns the pile', () => {
  it('burns when one player plays all four', () => {
    const start = game({ players: [{ hand: 'QC QD QH QS 4C' }, { hand: '3D' }], pile: '5H' });
    const s = ok(play(start, 'p1', 'QC', 'QD', 'QH', 'QS'));
    expect(s.pile).toEqual([]);
    expect(s.turn).toBe(0);
  });

  it('burns across players: a Queen, then three Queens', () => {
    const start = game({ players: [{ hand: 'QC 4C' }, { hand: 'QD QH QS 5D' }], pile: '5H' });
    let s = ok(play(start, 'p1', 'QC'));
    s = ok(play(s, 'p2', 'QD', 'QH', 'QS'));
    expect(s.pile).toEqual([]);
    expect(ids(s.burned)).toBe('5H QC QD QH QS');
    expect(s.turn).toBe(1);
  });

  it('counts any rank, including 2s and 7s', () => {
    expect(ok(play(game({ players: [{ hand: '2C 4C' }, { hand: '3D' }], pile: '2D 2H 2S' }), 'p1', '2C')).pile).toEqual([]);
    const sevens = ok(play(game({ players: [{ hand: '7C 4C' }, { hand: '3D' }], pile: '7D 7H 7S', sevenActive: true }), 'p1', '7C'));
    expect(sevens.pile).toEqual([]);
    expect(sevens.sevenActive).toBe(false);
    expect(sevens.turn).toBe(0);
  });

  it('needs the four directly on top of each other', () => {
    const s = ok(play(game({ players: [{ hand: 'QS 4C' }, { hand: '3D' }], pile: 'QC QD 2H QH' }), 'p1', 'QS'));
    expect(ids(s.pile)).toBe('QC QD 2H QH QS');
  });
});
