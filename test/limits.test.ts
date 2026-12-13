// Protection for a server open to the internet: message rates, connection
// caps, room caps and room-code guessing.

import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { ServerMessage } from '../src/protocol/messages.ts';
import { DEFAULT_CONFIG, loadConfig } from '../src/server/config.ts';
import { clientAddress, FailureCounter, TokenBucket } from '../src/server/limits.ts';
import { RoomManager, type Connection } from '../src/server/rooms.ts';
import { startServer } from '../src/server/server.ts';

describe('TokenBucket', () => {
  it('allows a burst, then refills at the steady rate', () => {
    let t = 0;
    const bucket = new TokenBucket(10, 3, () => t);
    expect([bucket.take(), bucket.take(), bucket.take(), bucket.take()]).toEqual([true, true, true, false]);
    t += 100; // 0.1 s at 10/s refills one token
    expect([bucket.take(), bucket.take()]).toEqual([true, false]);
    t += 60_000; // never more than the burst size
    expect([bucket.take(), bucket.take(), bucket.take(), bucket.take()]).toEqual([true, true, true, false]);
  });
});

describe('FailureCounter', () => {
  it('blocks a key at the limit and forgives once the window passes', () => {
    let t = 0;
    const c = new FailureCounter(3, 1000, () => t);
    c.record('a');
    c.record('a');
    expect(c.blocked('a')).toBe(false);
    c.record('a');
    expect(c.blocked('a')).toBe(true);
    expect(c.blocked('b')).toBe(false);
    t += 1001;
    expect(c.blocked('a')).toBe(false);
  });
});

describe('clientAddress', () => {
  it('uses the socket address unless a trusted proxy says otherwise', () => {
    expect(clientAddress('10.0.0.1', '1.2.3.4', false)).toBe('10.0.0.1');
    expect(clientAddress('10.0.0.1', '1.2.3.4', true)).toBe('1.2.3.4');
    // A client can't pick its own address: only our proxy's (last) entry counts.
    expect(clientAddress('10.0.0.1', '6.6.6.6, 1.2.3.4', true)).toBe('1.2.3.4');
    expect(clientAddress('10.0.0.1', undefined, true)).toBe('10.0.0.1');
    expect(clientAddress(undefined, undefined, false)).toBe('unknown');
  });
});

describe('config', () => {
  it('reads the limits from the environment', () => {
    const c = loadConfig({ TRUST_PROXY: '1', MAX_ROOMS: '5', MAX_FAILED_JOINS: '3' });
    expect(c).toMatchObject({ trustProxy: true, maxRooms: 5, maxFailedJoins: 3, maxConnections: 500 });
    expect(loadConfig({}).trustProxy).toBe(false);
    expect(() => loadConfig({ MESSAGES_PER_SECOND: '0' })).toThrow(/MESSAGES_PER_SECOND/);
  });
});

class FakeConn implements Connection {
  messages: ServerMessage[] = [];
  ip: string;
  constructor(ip: string) {
    this.ip = ip;
  }
  send(message: ServerMessage) {
    this.messages.push(message);
  }
  lastError() {
    return this.messages.filter((m) => m.type === 'error').at(-1) as Extract<ServerMessage, { type: 'error' }> | undefined;
  }
}

describe('RoomManager limits', () => {
  it('refuses new rooms once the server is full', () => {
    const mgr = new RoomManager({ ...DEFAULT_CONFIG, maxRooms: 2 });
    for (const name of ['A', 'B', 'C']) {
      mgr.handle(new FakeConn('1.1.1.1'), JSON.stringify({ type: 'createRoom', nickname: name, public: false }));
    }
    const c = new FakeConn('1.1.1.1');
    mgr.handle(c, JSON.stringify({ type: 'createRoom', nickname: 'D', public: false }));
    expect(c.lastError()?.code).toBe('rateLimited');
    mgr.shutdown();
  });

  it('stops an address guessing room codes or tokens, but not others', () => {
    let t = 0;
    const mgr = new RoomManager({ ...DEFAULT_CONFIG, maxFailedJoins: 3 }, Math.random, () => t);
    const host = new FakeConn('9.9.9.9');
    mgr.handle(host, JSON.stringify({ type: 'createRoom', nickname: 'Host', public: false }));
    const code = (host.messages.find((m) => m.type === 'joined') as Extract<ServerMessage, { type: 'joined' }>).room.code;
    const wrong = code === 'AAAA' ? 'BBBB' : 'AAAA';

    const guesser = new FakeConn('6.6.6.6');
    mgr.handle(guesser, JSON.stringify({ type: 'joinRoom', code: wrong, nickname: 'G' }));
    mgr.handle(guesser, JSON.stringify({ type: 'resume', token: 'nope' }));
    expect(guesser.lastError()?.code).toBe('badToken');
    mgr.handle(guesser, JSON.stringify({ type: 'joinRoom', code: wrong, nickname: 'G' }));
    expect(guesser.lastError()?.code).toBe('roomNotFound');
    // Blocked now, even with the right code.
    mgr.handle(guesser, JSON.stringify({ type: 'joinRoom', code, nickname: 'G' }));
    expect(guesser.lastError()?.code).toBe('rateLimited');
    expect(guesser.messages.some((m) => m.type === 'joined')).toBe(false);

    // Someone else is unaffected.
    const friend = new FakeConn('5.5.5.5');
    mgr.handle(friend, JSON.stringify({ type: 'joinRoom', code, nickname: 'Friend' }));
    expect(friend.messages.some((m) => m.type === 'joined')).toBe(true);

    // After 10 minutes the guesser may try again.
    t += 10 * 60_000 + 1;
    mgr.handle(guesser, JSON.stringify({ type: 'joinRoom', code, nickname: 'G' }));
    expect(guesser.messages.some((m) => m.type === 'joined')).toBe(true);
    mgr.shutdown();
  });
});

describe('server limits', () => {
  /** Opens a socket and collects what it receives until it closes. */
  function open(port: number) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const got: ServerMessage[] = [];
    ws.on('message', (d) => got.push(JSON.parse(d.toString())));
    const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
    const ready = new Promise((resolve) => ws.on('open', resolve));
    return { ws, got, closed, ready };
  }

  it('refuses connections over the per-address cap, and closes a flooding socket', async () => {
    const server = await startServer({
      ...DEFAULT_CONFIG,
      port: 0,
      host: '127.0.0.1',
      maxConnectionsPerIp: 2,
      messagesPerSecond: 5,
    });
    try {
      const a = open(server.port);
      const b = open(server.port);
      await Promise.all([a.ready, b.ready]);
      const c = open(server.port);
      expect(await c.closed).toBe(1013);
      expect(c.got.at(-1)).toMatchObject({ type: 'error', code: 'rateLimited' });

      // Burst allowance is 3x the rate (15); 40 at once is a flood.
      for (let i = 0; i < 40; i++) a.ws.send(JSON.stringify({ type: 'listRooms' }));
      expect(await a.closed).toBe(1008);
      expect(a.got.filter((m) => m.type === 'rooms').length).toBe(15);

      // A slot freed up, so a new connection is let in. (Give the server a
      // moment to see the close too.)
      await new Promise((r) => setTimeout(r, 50));
      const d = open(server.port);
      await d.ready;
      expect(d.got[0] ?? (await new Promise((r) => d.ws.once('message', (m) => r(JSON.parse(m.toString())))))).toMatchObject({ type: 'hello' });
      b.ws.close();
      d.ws.close();
    } finally {
      await server.close();
    }
  });
});
