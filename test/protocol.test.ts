// The player view and client message parsing.

import { describe, expect, it } from 'vitest';
import { parseClientMessage } from '../src/protocol/messages.ts';
import { viewFor } from '../src/protocol/view.ts';
import { game } from './helpers.ts';

describe('viewFor', () => {
  const table = () =>
    game({
      players: [
        { hand: '4C 9C', faceUp: 'KD', faceDown: '2C 3C 5C' },
        { hand: 'AH AS JH', faceUp: '8D 8H', faceDown: '6D' },
      ],
      pile: '7S 8S',
      deck: 'QC QD',
    });

  it('shows your own hand but only counts for other hands, face-down cards and the deck', () => {
    const v = viewFor(table(), 'p1');
    expect(v.hand).toEqual(['4C', '9C']);
    expect(v.seats[1]).toMatchObject({ id: 'p2', handCount: 3, faceUp: ['8D', '8H'], faceDownCount: 1 });
    expect(v.seats[0]).toMatchObject({ handCount: 2, faceUp: ['KD'], faceDownCount: 3 });
    expect(v.pile).toEqual(['7S', '8S']);
    expect(v.deckCount).toBe(2);
  });

  it('never contains a card the player should not see', () => {
    const json = JSON.stringify(viewFor(table(), 'p1'));
    for (const hidden of ['AH', 'AS', 'JH', '2C', '3C', '5C', '6D', 'QC', 'QD']) {
      expect(json).not.toContain(`"${hidden}"`);
    }
  });

  it('hints: your turn, with playable cards', () => {
    expect(viewFor(table(), 'p1').hints).toEqual({ canSwap: false, playable: ['9C'], canPickUp: false, canFlip: false });
  });

  it('hints: your turn, nothing playable', () => {
    const s = game({ players: [{ hand: '4C 5C' }, { hand: '3D' }], pile: 'KH' });
    expect(viewFor(s, 'p1').hints).toMatchObject({ playable: [], canPickUp: true });
  });

  it('hints: face-down cards', () => {
    const s = game({ players: [{ faceDown: '4C' }, { hand: '3D' }], pile: 'KH' });
    expect(viewFor(s, 'p1').hints).toMatchObject({ canFlip: true, canPickUp: false });
  });

  it("hints: not your turn means nothing to do, apart from a swap if you haven't had a turn", () => {
    const s = game({ players: [{ hand: '4C' }, { hand: '9D', faceUp: 'KD', hasHadFirstTurn: false }], pile: '3H' });
    expect(viewFor(s, 'p2').hints).toEqual({ canSwap: true, playable: [], canPickUp: false, canFlip: false });
  });

  it('hints: in the quickdraw, your start-rank cards from hand and face-up', () => {
    const s = game({ phase: 'quickdraw', players: [{ hand: '3H 9C', faceUp: '3S KD' }, { hand: '4C' }] });
    const v = viewFor(s, 'p1');
    expect(v.hints).toEqual({ canSwap: true, playable: ['3H', '3S'], canPickUp: false, canFlip: false });
    expect(v.turn).toBeNull();
    expect(v.startRank).toBe('3');
  });

  it('marks players who are out', () => {
    const s = game({ players: [{ hand: '4C' }, {}, { hand: '5D' }], finishOrder: ['p2'] });
    expect(viewFor(s, 'p1').seats.map((x) => x.out)).toEqual([false, true, false]);
  });

  it('does not mark the sillyhead as out: they still hold cards', () => {
    const s = game({ phase: 'finished', turn: null, players: [{}, { hand: '5D' }], finishOrder: ['p1', 'p2'] });
    expect(viewFor(s, 'p1').seats.map((x) => x.out)).toEqual([true, false]);
  });
});

describe('parseClientMessage', () => {
  const parse = (data: unknown) => parseClientMessage(JSON.stringify(data));

  it('accepts well-formed messages', () => {
    expect(parse({ type: 'play', cards: ['10H', '10S'] })).toEqual({ ok: true, message: { type: 'play', cards: ['10H', '10S'] } });
    expect(parse({ type: 'createRoom', nickname: 'Kev', public: false, settings: { turnSeconds: 45 } }).ok).toBe(true);
    expect(parse({ type: 'pickup', id: 'r7' }).ok).toBe(true);
  });

  it('tidies nicknames and room codes', () => {
    const r = parse({ type: 'joinRoom', code: ' qxbt ', nickname: '  Sam ' });
    expect(r).toEqual({ ok: true, message: { type: 'joinRoom', code: 'QXBT', nickname: 'Sam' } });
  });

  it('ignores unknown extra fields, so newer clients still work', () => {
    expect(parse({ type: 'pickup', emoji: '🎉' })).toEqual({ ok: true, message: { type: 'pickup' } });
  });

  it('refuses broken or invalid messages with a reason', () => {
    expect(parseClientMessage('{nope')).toMatchObject({ ok: false, error: 'Not valid JSON' });
    expect(parse({ type: 'cheat' }).ok).toBe(false);
    expect(parse({ type: 'play', cards: ['11H'] })).toMatchObject({ ok: false, error: /card/ });
    expect(parse({ type: 'play', cards: [] }).ok).toBe(false);
    expect(parse({ type: 'joinRoom', code: 'OOOO', nickname: 'x' }).ok).toBe(false);
    expect(parse({ type: 'createRoom', nickname: '   ', public: true }).ok).toBe(false);
    expect(parse({ type: 'createRoom', nickname: 'a'.repeat(21), public: true }).ok).toBe(false);
    expect(parse({ type: 'createRoom', nickname: 'a', public: true, settings: { turnSeconds: 5 } }).ok).toBe(false);
  });

  it("refuses moves only the server may make", () => {
    expect(parse({ type: 'timeout' }).ok).toBe(false);
    expect(parse({ type: 'autoPlay' }).ok).toBe(false);
  });

  it('passes the request id back with errors', () => {
    expect(parse({ type: 'flip', index: 9, id: 'r1' })).toMatchObject({ ok: false, id: 'r1' });
  });

  it('refuses oversized messages before parsing', () => {
    expect(parseClientMessage(' '.repeat(5000))).toMatchObject({ ok: false, error: 'Message too large' });
  });
});
