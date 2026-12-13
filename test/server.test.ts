// End to end: a real server on a spare port, real WebSocket clients.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { ServerMessage } from '../src/protocol/messages.ts';
import { DEFAULT_CONFIG } from '../src/server/config.ts';
import { startServer, type RunningServer } from '../src/server/server.ts';

let server: RunningServer;

beforeAll(async () => {
  server = await startServer({ ...DEFAULT_CONFIG, port: 0, host: '127.0.0.1' });
});

afterAll(async () => {
  await server.close();
});

/** A client that queues incoming messages and lets a test wait for the next one of a type. */
async function client() {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  const inbox: ServerMessage[] = [];
  const waiting: Array<() => void> = [];
  ws.on('message', (data) => {
    inbox.push(JSON.parse(data.toString()));
    waiting.splice(0).forEach((wake) => wake());
  });
  await new Promise((resolve) => ws.on('open', resolve));
  return {
    send: (msg: object) => ws.send(JSON.stringify(msg)),
    async next<T extends ServerMessage['type']>(
      type: T,
      match: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true,
    ): Promise<Extract<ServerMessage, { type: T }>> {
      for (;;) {
        const i = inbox.findIndex((m) => m.type === type && match(m as Extract<ServerMessage, { type: T }>));
        if (i >= 0) return inbox.splice(i, 1)[0] as Extract<ServerMessage, { type: T }>;
        await new Promise<void>((wake) => waiting.push(wake));
      }
    },
    close: () => ws.close(),
  };
}

describe('server over WebSockets', () => {
  it('says hello, creates and joins a room, starts a game and refuses bad input', async () => {
    const kev = await client();
    expect(await kev.next('hello')).toEqual({ type: 'hello', protocol: 1 });
    kev.send({ type: 'createRoom', nickname: 'Kev', public: false });
    const { room } = await kev.next('joined');

    const sam = await client();
    sam.send({ type: 'joinRoom', code: room.code, nickname: 'Sam' });
    expect((await sam.next('joined')).room.players).toHaveLength(2);
    expect((await kev.next('room')).room.players.map((p) => p.nickname)).toEqual(['Kev', 'Sam']);

    kev.send({ type: 'startGame' });
    const [a, b] = await Promise.all([kev.next('state'), sam.next('state')]);
    expect(a.game.hand).toHaveLength(3);
    expect(b.game.hand).not.toEqual(a.game.hand);

    sam.send({ type: 'hack', id: 'x' });
    expect(await sam.next('error')).toMatchObject({ code: 'badMessage', replyTo: 'x' });

    kev.close();
    await sam.next('room', (m) => !m.room.players[0]!.connected); // times out if it never comes
    sam.close();
  });

  it('answers plain HTTP requests', async () => {
    const res = await fetch(`http://127.0.0.1:${server.port}/`);
    expect(await res.text()).toMatch(/Sillyhead/);
  });
});
