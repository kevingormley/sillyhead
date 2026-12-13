// Tests for the browser client's logic: selection, the connection's
// reconnecting, saved sessions and the game log. No browser needed.

import { describe, expect, it, vi } from 'vitest';
import { sortCards } from './cards.ts';
import { Connection, socketUrl, type SocketLike } from './connection.ts';
import { describe as line } from './log.ts';
import type { PlayerView } from './protocol.ts';
import { canPlay, canSwap, playMessage, prune, refillCount, swapMessage, toggle } from './selection.ts';
import { cleanCode, codeFromPath, load, save } from './session.ts';

function view(over: Partial<PlayerView> = {}, hints: Partial<PlayerView['hints']> = {}): PlayerView {
  return {
    you: 'me',
    phase: 'playing',
    rules: { timeoutPenalty: 'autoPlay' },
    startRank: '3',
    turn: 'me',
    sevenActive: false,
    pile: [],
    deckCount: 10,
    burnedCount: 0,
    hand: ['4C', '9C', '9D', 'QH'],
    seats: [
      { id: 'me', handCount: 4, faceUp: ['KD', '3S', '5H'], faceDownCount: 3, strikes: 0, canSwap: false, out: false },
      { id: 'sam', handCount: 3, faceUp: ['8D'], faceDownCount: 3, strikes: 0, canSwap: false, out: false },
    ],
    finishOrder: [],
    ...over,
    hints: { canSwap: false, playable: ['9C', '9D', 'QH'], canPickUp: false, canFlip: false, ...hints },
  };
}

describe('selection', () => {
  it('picks playable cards of one rank, and a new rank starts over', () => {
    const v = view();
    let sel = toggle(v, [], '9C');
    sel = toggle(v, sel, '9D');
    expect(sel).toEqual(['9C', '9D']);
    expect(canPlay(v, sel)).toBe(true);
    expect(toggle(v, sel, 'QH')).toEqual(['QH']);
    expect(toggle(v, sel, '9C')).toEqual(['9D']);
    expect(toggle(v, sel, '4C')).toEqual(sel); // not playable: ignored
    expect(canPlay(v, [])).toBe(false);
  });

  it('allows a hand card and a face-up card to be swapped while swapping is open', () => {
    const v = view({ phase: 'quickdraw', turn: null }, { canSwap: true, playable: ['3S'] });
    let sel = toggle(v, [], '4C');
    sel = toggle(v, sel, 'KD');
    expect(canSwap(v, sel)).toBe(true);
    expect(swapMessage(v, sel)).toEqual({ type: 'swap', handCard: '4C', faceUpCard: 'KD' });
    expect(canSwap(v, ['4C', '9C'])).toBe(false); // two hand cards
    expect(canPlay(v, sel)).toBe(false);
    expect(canSwap(view(), ['4C', 'KD'])).toBe(false); // swapping closed
  });

  it('works out the quickdraw refill when 3s come from face-up', () => {
    const v = view({ phase: 'quickdraw', hand: ['3H', '9C'] }, { playable: ['3H', '3S'] });
    expect(refillCount(v, ['3H'])).toBe(0);
    expect(refillCount(v, ['3S'])).toBe(1);
    expect(refillCount(v, ['3H', '3S'])).toBe(1);
    expect(refillCount(view({ hand: ['3H'] }), ['3S'])).toBe(0); // not the quickdraw
    expect(playMessage(['3S'], ['9C'])).toEqual({ type: 'play', cards: ['3S'], refill: ['9C'] });
    expect(playMessage(['3S'])).toEqual({ type: 'play', cards: ['3S'] });
  });

  it('drops cards that are no longer usable after a new snapshot', () => {
    expect(prune(view({}, { playable: ['QH'] }), ['9C', 'QH'])).toEqual(['QH']);
  });
});

describe('cards', () => {
  it('sorts low to high with 2s and 10s last', () => {
    expect(sortCards(['2H', 'AS', '10C', '3D', 'JC', '3C'])).toEqual(['3C', '3D', 'JC', 'AS', '2H', '10C']);
  });
});

describe('session', () => {
  it('saves and loads, and survives junk in storage', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(load(storage)).toEqual({ nickname: '', token: null, code: null });
    save(storage, { nickname: 'Kev', token: 't1', code: 'QXBT' });
    expect(load(storage)).toEqual({ nickname: 'Kev', token: 't1', code: 'QXBT' });
    store.set('sillyhead', '{nope');
    expect(load(storage).token).toBeNull();
  });

  it('reads room codes from typing and from links', () => {
    expect(cleanCode(' qxbt ')).toBe('QXBT');
    expect(cleanCode('QXB')).toBeNull();
    expect(cleanCode('QXBI')).toBeNull(); // no I in codes
    expect(codeFromPath('/room/mzrt')).toBe('MZRT');
    expect(codeFromPath('/room/MZRT/')).toBe('MZRT');
    expect(codeFromPath('/')).toBeNull();
  });
});

describe('log', () => {
  const name = (id: string) => (id === 'me' ? 'You' : 'Sam');
  it('writes readable lines and skips draws', () => {
    expect(line({ type: 'played', player: 'sam', cards: ['9C', '9D'], from: 'hand' }, name)).toBe('Sam played 9♣ 9♦');
    expect(line({ type: 'pickedUp', player: 'me', count: 1 }, name)).toBe('You picked up 1 card');
    expect(line({ type: 'swapped', player: 'sam', handCard: 'QH', faceUpCard: '6C' }, name)).toBe('Sam put Q♥ face up, took 6♣');
    expect(line({ type: 'drew', player: 'me', count: 2 }, name)).toBeNull();
    expect(line({ type: 'wentOut', player: 'sam', place: 2 }, name)).toBe('Sam is out, 2nd');
    expect(line({ type: 'gameOver', finishOrder: ['sam', 'me'] }, name)).toBe('Game over. You are the sillyhead!');
  });
});

describe('connection', () => {
  class FakeSocket implements SocketLike {
    sent: string[] = [];
    onopen: SocketLike['onopen'] = null;
    onmessage: SocketLike['onmessage'] = null;
    onclose: SocketLike['onclose'] = null;
    onerror: SocketLike['onerror'] = null;
    send(data: string) {
      this.sent.push(data);
    }
    close() {
      this.onclose?.({});
    }
    receive(message: object) {
      this.onmessage?.({ data: JSON.stringify(message) });
    }
  }

  function setup() {
    const sockets: FakeSocket[] = [];
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const statuses: string[] = [];
    const messages: unknown[] = [];
    const conn = new Connection({
      url: 'ws://x/ws',
      onStatus: (s) => statuses.push(s),
      onMessage: (m) => messages.push(m),
      createSocket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      setTimer: (fn, ms) => timers.push({ fn, ms }),
      clearTimer: vi.fn(),
    });
    conn.start();
    return { conn, sockets, timers, statuses, messages };
  }

  it('becomes ready on hello, sends with ids, and passes messages on', () => {
    const { conn, sockets, statuses, messages } = setup();
    expect(conn.send({ type: 'listRooms' })).toBeNull(); // not ready yet
    sockets[0]!.receive({ type: 'hello', protocol: 1 });
    expect(statuses).toEqual(['ready']);
    expect(conn.send({ type: 'listRooms' })).toBe('r1');
    expect(JSON.parse(sockets[0]!.sent[0]!)).toEqual({ type: 'listRooms', id: 'r1' });
    sockets[0]!.receive({ type: 'rooms', rooms: [] });
    expect(messages).toEqual([{ type: 'rooms', rooms: [] }]);
  });

  it('reconnects with growing delays, and resets them after a good connection', () => {
    const { sockets, timers, statuses } = setup();
    sockets[0]!.close();
    expect(timers.map((t) => t.ms)).toEqual([500]);
    timers[0]!.fn();
    sockets[1]!.close();
    expect(timers.map((t) => t.ms)).toEqual([500, 1000]);
    timers[1]!.fn();
    sockets[2]!.receive({ type: 'hello', protocol: 1 });
    sockets[2]!.close();
    expect(timers.at(-1)!.ms).toBe(500);
    expect(statuses).toEqual(['ready', 'connecting']);
  });

  it('wakes up early when asked, and gives up on a different protocol version', () => {
    const { conn, sockets, timers, statuses } = setup();
    sockets[0]!.close();
    conn.wake();
    expect(sockets).toHaveLength(2);
    sockets[1]!.receive({ type: 'hello', protocol: 2 });
    expect(statuses.at(-1)).toBe('incompatible');
    expect(timers).toHaveLength(1); // no retry after the close
  });

  it('builds the socket address from the page address', () => {
    expect(socketUrl({ protocol: 'https:', host: 'cards.example.com' })).toBe('wss://cards.example.com/ws');
    expect(socketUrl({ protocol: 'http:', host: 'pi.local:8080' })).toBe('ws://pi.local:8080/ws');
  });
});
