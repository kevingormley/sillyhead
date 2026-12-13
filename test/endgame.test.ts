// Face-down cards, finishing, timeout penalties and purity.

import { describe, expect, it } from 'vitest';
import { applyMove } from '../src/engine/engine.ts';
import { game, ids, ok, refused } from './helpers.ts';

describe('face-down (blind) cards', () => {
  it('plays the flipped card when it is legal', () => {
    const start = game({ players: [{ faceDown: '4C KC' }, { hand: '3D' }], pile: '9H' });
    const s = ok(applyMove(start, { type: 'flip', player: 'p1', index: 1 }));
    expect(ids(s.pile)).toBe('9H KC');
    expect(ids(s.players[0]!.faceDown)).toBe('4C');
    expect(s.turn).toBe(1);
  });

  it('picks up the pile plus the flipped card when it is not legal', () => {
    const start = game({ players: [{ faceDown: '4C KC' }, { hand: '3D' }], pile: '9H' });
    const s = ok(applyMove(start, { type: 'flip', player: 'p1', index: 0 }));
    expect(ids(s.players[0]!.hand)).toBe('9H 4C');
    expect(ids(s.players[0]!.faceDown)).toBe('KC');
    expect(s.pile).toEqual([]);
    expect(s.turn).toBe(1);
  });

  it('applies special cards when flipped: a 10 burns and goes again', () => {
    const start = game({ players: [{ faceDown: '10C KC' }, { hand: '3D' }], pile: 'AH' });
    const s = ok(applyMove(start, { type: 'flip', player: 'p1', index: 0 }));
    expect(s.pile).toEqual([]);
    expect(s.turn).toBe(0);
  });

  it('is refused while hand or face-up cards remain', () => {
    refused(applyMove(game({ players: [{ faceUp: '5C', faceDown: '4C' }, { hand: '3D' }] }), { type: 'flip', player: 'p1', index: 0 }));
    refused(applyMove(game({ players: [{ hand: '5C', faceDown: '4C' }, { hand: '3D' }] }), { type: 'flip', player: 'p1', index: 0 }));
  });

  it('refuses a position that does not exist', () => {
    refused(applyMove(game({ players: [{ faceDown: '4C' }, { hand: '3D' }] }), { type: 'flip', player: 'p1', index: 1 }));
  });

  it('cannot be avoided by picking up instead', () => {
    const start = game({ players: [{ faceDown: '4C' }, { hand: '3D' }], pile: '9H' });
    refused(applyMove(start, { type: 'pickup', player: 'p1' }), /flip/i);
  });
});

describe('finishing', () => {
  it('puts a player with no cards left out, and skips them from then on', () => {
    const start = game({ players: [{ hand: '4D 5D' }, { faceDown: 'KC' }, { hand: '9S' }], turn: 1, pile: '8H' });
    const s = ok(applyMove(start, { type: 'flip', player: 'p2', index: 0 }));
    expect(s.finishOrder).toEqual(['p2']);
    expect(s.phase).toBe('playing');
    expect(s.turn).toBe(2);
    const next = ok(applyMove(s, { type: 'pickup', player: 'p3' }));
    expect(next.turn).toBe(0);
    const after = ok(applyMove(next, { type: 'play', player: 'p1', cards: ['4D'] }));
    expect(after.turn).toBe(2);
  });

  it('allows finishing on a special card; a finishing burn passes the turn on', () => {
    const start = game({ players: [{ hand: '4D' }, { faceDown: '10C' }, { hand: '9S' }], turn: 1, pile: 'AH' });
    const s = ok(applyMove(start, { type: 'flip', player: 'p2', index: 0 }));
    expect(s.finishOrder).toEqual(['p2']);
    expect(s.pile).toEqual([]);
    expect(s.turn).toBe(2);
  });

  it('ends the game when one player is left, recording the full finishing order', () => {
    const start = game({ players: [{ hand: '4D' }, { faceUp: 'KC' }, { hand: '9S' }], turn: 1, pile: '8H', finishOrder: [] });
    let s = ok(applyMove(start, { type: 'play', player: 'p2', cards: ['KC'] }));
    s = ok(applyMove(s, { type: 'pickup', player: 'p3' }));
    s = ok(applyMove(s, { type: 'play', player: 'p1', cards: ['4D'] }));
    expect(s.phase).toBe('finished');
    expect(s.finishOrder).toEqual(['p2', 'p1', 'p3']);
    expect(s.turn).toBeNull();
    refused(applyMove(s, { type: 'play', player: 'p3', cards: ['9S'] }), /over/i);
  });
});

describe('timeouts: autoPlay (the default)', () => {
  const timeout = { type: 'timeout', player: 'p1' } as const;

  it('plays all copies of the lowest legal card and adds a strike', () => {
    const start = game({ players: [{ hand: '4C 9C 9D KC 2C' }, { hand: '3D' }], pile: '8H' });
    const s = ok(applyMove(start, timeout));
    expect(ids(s.pile)).toBe('8H 9C 9D');
    expect(s.players[0]!.strikes).toBe(1);
    expect(s.turn).toBe(1);
  });

  it('uses 2s and 10s last, 2 before 10', () => {
    const highest = ok(applyMove(game({ players: [{ hand: '2C 10C AC' }, { hand: '3D' }], pile: 'KH' }), timeout));
    expect(ids(highest.pile)).toBe('KH AC');
    const special = ok(applyMove(game({ players: [{ hand: '2C 10C 4C' }, { hand: '3D' }], pile: 'AH' }), timeout));
    expect(ids(special.pile)).toBe('AH 2C');
  });

  it('respects an active 7', () => {
    const s = ok(applyMove(game({ players: [{ hand: '4C 9C' }, { hand: '3D' }], pile: '7H', sevenActive: true }), timeout));
    expect(ids(s.pile)).toBe('7H 4C');
  });

  it('picks up when nothing is legal, so waiting out the clock gains nothing', () => {
    const start = game({ players: [{ hand: '4C' }, { hand: '3D' }], pile: '9H', deck: 'JC' });
    const s = ok(applyMove(start, timeout));
    expect(ids(s.players[0]!.hand)).toBe('4C 9H');
    expect(s.deck).toHaveLength(1);
    expect(s.players[0]!.strikes).toBe(1);
  });

  it('flips the first face-down card', () => {
    const s = ok(applyMove(game({ players: [{ faceDown: 'KC 4C' }, { hand: '3D' }], pile: '9H' }), timeout));
    expect(ids(s.pile)).toBe('9H KC');
  });

  it('keeps counting strikes until the player plays a card themselves', () => {
    const start = game({ players: [{ hand: '4C 9C', strikes: 1 }, { hand: '3D' }], pile: '3H' });
    expect(ok(applyMove(start, timeout)).players[0]!.strikes).toBe(2);
    expect(ok(applyMove(start, { type: 'play', player: 'p1', cards: ['9C'] })).players[0]!.strikes).toBe(0);
  });

  it('resets strikes when the player picks up themselves, but not on a swap', () => {
    const start = game({ players: [{ hand: '4C', strikes: 2 }, { hand: '3D' }], pile: '9H' });
    expect(ok(applyMove(start, { type: 'pickup', player: 'p1' })).players[0]!.strikes).toBe(0);
    const swapper = game({ players: [{ hand: '3D' }, { hand: '4C', faceUp: '9C', strikes: 2, hasHadFirstTurn: false }], pile: '3H' });
    expect(ok(applyMove(swapper, { type: 'swap', player: 'p2', handCard: '4C', faceUpCard: '9C' })).players[1]!.strikes).toBe(2);
  });

  it('only applies to the player whose turn it is', () => {
    refused(applyMove(game({ players: [{ hand: '4C' }, { hand: '3D' }] }), { type: 'timeout', player: 'p2' }), /turn/i);
  });
});

describe('autoPlay for a disconnected player', () => {
  it('makes the same move as a timeout but adds no strike', () => {
    const start = game({ players: [{ hand: '4C 9C', strikes: 1 }, { hand: '3D' }], pile: '8H' });
    const s = ok(applyMove(start, { type: 'autoPlay', player: 'p1' }));
    expect(ids(s.pile)).toBe('8H 9C');
    expect(s.players[0]!.strikes).toBe(1);
  });
});

describe('timeouts: strikes (optional rule)', () => {
  const rules = { timeoutPenalty: 'strikes' } as const;
  const timeout = { type: 'timeout', player: 'p1' } as const;

  it('strike 1 draws one card when the player could have played', () => {
    const start = game({ rules, players: [{ hand: 'AC' }, { hand: '3D' }], pile: '9H', deck: 'JC QC' });
    const s = ok(applyMove(start, timeout));
    expect(ids(s.players[0]!.hand)).toBe('AC JC');
    expect(ids(s.pile)).toBe('9H');
    expect(s.players[0]!.strikes).toBe(1);
    expect(s.turn).toBe(1);
  });

  it('strike 1 picks up the pile when the player could not play', () => {
    const start = game({ rules, players: [{ hand: '4C' }, { hand: '3D' }], pile: '9H', deck: 'JC' });
    const s = ok(applyMove(start, timeout));
    expect(ids(s.players[0]!.hand)).toBe('4C 9H');
    expect(s.deck).toHaveLength(1);
  });

  it('strike 1 picks up the pile when the deck is empty', () => {
    const s = ok(applyMove(game({ rules, players: [{ hand: 'AC' }, { hand: '3D' }], pile: '9H' }), timeout));
    expect(ids(s.players[0]!.hand)).toBe('AC 9H');
  });

  it('strike 2 picks up the pile, even if the player could have played', () => {
    const start = game({ rules, players: [{ hand: 'AC', strikes: 1 }, { hand: '3D' }], pile: '9H', deck: 'JC' });
    const s = ok(applyMove(start, timeout));
    expect(ids(s.players[0]!.hand)).toBe('AC 9H');
    expect(s.players[0]!.strikes).toBe(2);
  });

  it('skips the turn when a pickup is due but the pile is empty', () => {
    const s = ok(applyMove(game({ rules, players: [{ hand: 'AC', strikes: 1 }, { hand: '3D' }] }), timeout));
    expect(ids(s.players[0]!.hand)).toBe('AC');
    expect(s.turn).toBe(1);
  });

  it('ends an active 7 restriction', () => {
    const start = game({ rules, players: [{ hand: '4C' }, { hand: '9D' }], pile: '7H', sevenActive: true, deck: 'JC' });
    const s = ok(applyMove(start, timeout));
    expect(s.sevenActive).toBe(false);
    ok(applyMove(s, { type: 'play', player: 'p2', cards: ['9D'] }));
  });
});

describe('purity', () => {
  it('never changes the state it was given', () => {
    const start = game({ players: [{ hand: '10C 4C' }, { hand: '3D' }], pile: '9H', deck: 'JC' });
    const copy = structuredClone(start);
    ok(applyMove(start, { type: 'play', player: 'p1', cards: ['10C'] }));
    ok(applyMove(start, { type: 'play', player: 'p1', cards: ['10C'] }));
    expect(start).toEqual(copy);
  });

  it('refuses an unknown player', () => {
    refused(applyMove(game({ players: [{ hand: '4C' }, { hand: '3D' }] }), { type: 'pickup', player: 'zz' }), /player/i);
  });
});
