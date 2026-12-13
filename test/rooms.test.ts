// The room manager: rooms, joining, turn timers, away, disconnects and leaving.
// Uses fake connections and Vitest's fake timers, so minutes pass instantly.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seededRng } from '../src/engine/cards.ts';
import type { ServerMessage } from '../src/protocol/messages.ts';
import { DEFAULT_CONFIG } from '../src/server/config.ts';
import { RoomManager, type Connection } from '../src/server/rooms.ts';

type Msg<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

class FakeConn implements Connection {
  messages: ServerMessage[] = [];
  send(message: ServerMessage) {
    this.messages.push(message);
  }
  all<T extends ServerMessage['type']>(type: T): Msg<T>[] {
    return this.messages.filter((m): m is Msg<T> => m.type === type);
  }
  last<T extends ServerMessage['type']>(type: T): Msg<T> | undefined {
    return this.all(type).at(-1);
  }
}

const config = { ...DEFAULT_CONFIG, disconnectGraceSeconds: 60, autoPlayDelayMs: 1000, emptyRoomMinutes: 10 };
let mgr: RoomManager;

beforeEach(() => {
  vi.useFakeTimers();
  mgr = new RoomManager(config, seededRng(7));
});

afterEach(() => {
  mgr.shutdown();
  vi.useRealTimers();
});

const send = (conn: FakeConn, msg: object) => mgr.handle(conn, JSON.stringify(msg));

function connect(): FakeConn {
  const c = new FakeConn();
  mgr.connect(c);
  return c;
}

/** A room with n players, P0 (host) to P(n-1). */
function room(n: number, settings?: object) {
  const conns = [connect()];
  send(conns[0]!, { type: 'createRoom', nickname: 'P0', public: false, settings });
  const code = conns[0]!.last('joined')!.room.code;
  for (let i = 1; i < n; i++) {
    const c = connect();
    send(c, { type: 'joinRoom', code, nickname: `P${i}` });
    conns.push(c);
  }
  return { conns, code, ids: conns.map((c) => c.last('joined')!.you) };
}

/**
 * A player who only reads the hints: play the first playable card, else pick
 * up, else flip. Returns true if it sent a move.
 */
function botAct(conn: FakeConn): boolean {
  const g = conn.last('state')?.game;
  if (!g || g.phase === 'finished') return false;
  const h = g.hints;
  if (g.phase === 'quickdraw') {
    const card = h.playable.find((c) => g.hand.includes(c)) ?? h.playable[0];
    if (!card) return false;
    const mine = g.seats.find((s) => s.id === g.you)!;
    const fromFaceUp = !g.hand.includes(card);
    const refill = fromFaceUp ? g.hand.slice(0, Math.min(3 - (mine.faceUp.length - 1), g.hand.length)) : undefined;
    send(conn, { type: 'play', cards: [card], refill });
    return true;
  }
  if (g.turn !== g.you) return false;
  if (h.playable.length > 0) send(conn, { type: 'play', cards: [h.playable[0]] });
  else if (h.canPickUp) send(conn, { type: 'pickup' });
  else if (h.canFlip) send(conn, { type: 'flip', index: 0 });
  else return false;
  return true;
}

/** Let bots play until nobody can act. */
function playWhilePossible(conns: FakeConn[]): void {
  for (let i = 0; i < 5000; i++) if (!conns.some(botAct)) return;
}

const status = (c: FakeConn) => c.last('room')?.room.status ?? c.last('joined')?.room.status;

describe('connecting and rooms', () => {
  it('says hello with the protocol version', () => {
    expect(connect().messages[0]).toEqual({ type: 'hello', protocol: 1 });
  });

  it('creates a room with a 4-letter code, a token, and the creator as host', () => {
    const c = connect();
    send(c, { type: 'createRoom', nickname: 'Kev', public: false });
    const joined = c.last('joined')!;
    expect(joined.room.code).toMatch(/^[A-Z]{4}$/);
    expect(joined.token.length).toBeGreaterThan(20);
    expect(joined.room.host).toBe(joined.you);
    expect(joined.room.settings).toEqual({ turnSeconds: 60, rules: { timeoutPenalty: 'autoPlay' } });
  });

  it('lets others join by code (any case) and tells everyone', () => {
    const { conns, code } = room(1);
    const sam = connect();
    send(sam, { type: 'joinRoom', code: code.toLowerCase(), nickname: 'Sam' });
    expect(sam.last('joined')!.room.players.map((p) => p.nickname)).toEqual(['P0', 'Sam']);
    expect(conns[0]!.last('room')!.room.players).toHaveLength(2);
  });

  it('refuses unknown codes, taken nicknames, full rooms and joining twice', () => {
    const { conns, code } = room(4);
    const extra = connect();
    send(extra, { type: 'joinRoom', code: 'ZZZZ', nickname: 'X' });
    expect(extra.last('error')!.code).toBe('roomNotFound');
    send(extra, { type: 'joinRoom', code, nickname: 'X' });
    expect(extra.last('error')!.code).toBe('roomFull');
    send(conns[1]!, { type: 'createRoom', nickname: 'Y', public: true });
    expect(conns[1]!.last('error')!.code).toBe('alreadyInRoom');

    const two = room(1);
    const dup = connect();
    send(dup, { type: 'joinRoom', code: two.code, nickname: 'p0' });
    expect(dup.last('error')!.code).toBe('nicknameTaken');
  });

  it('lists public rooms that are waiting for players', () => {
    const open = connect();
    send(open, { type: 'createRoom', nickname: 'Jo', public: true });
    room(2); // private
    const looker = connect();
    send(looker, { type: 'listRooms' });
    expect(looker.last('rooms')!.rooms).toEqual([{ code: open.last('joined')!.room.code, hostNickname: 'Jo', playerCount: 1 }]);
  });

  it('refuses room and game messages before joining', () => {
    const c = connect();
    send(c, { type: 'pickup', id: 'r1' });
    expect(c.last('error')).toMatchObject({ code: 'notInRoom', replyTo: 'r1' });
  });

  it('reports bad messages', () => {
    const c = connect();
    mgr.handle(c, 'not json');
    expect(c.last('error')!.code).toBe('badMessage');
  });
});

describe('settings and starting', () => {
  it('only lets the host change settings and start', () => {
    const { conns } = room(2);
    send(conns[1]!, { type: 'updateSettings', settings: { turnSeconds: 30 } });
    expect(conns[1]!.last('error')!.code).toBe('notHost');
    send(conns[1]!, { type: 'startGame' });
    expect(conns[1]!.last('error')!.code).toBe('notHost');
    send(conns[0]!, { type: 'updateSettings', settings: { rules: { timeoutPenalty: 'strikes' } } });
    expect(conns[1]!.last('room')!.room.settings).toEqual({ turnSeconds: 60, rules: { timeoutPenalty: 'strikes' } });
  });

  it('needs at least 2 players', () => {
    const { conns } = room(1);
    send(conns[0]!, { type: 'startGame' });
    expect(conns[0]!.last('error')!.code).toBe('notEnoughPlayers');
  });

  it("deals, sends each player their own view, and uses the room's rules", () => {
    const { conns } = room(3, { rules: { timeoutPenalty: 'strikes' } });
    send(conns[0]!, { type: 'startGame' });
    const views = conns.map((c) => c.last('state')!.game);
    expect(views.map((v) => v.phase)).toEqual(['quickdraw', 'quickdraw', 'quickdraw']);
    expect(views.every((v) => v.hand.length === 3)).toBe(true);
    expect(new Set(views.map((v) => v.hand.join()))).toHaveProperty('size', 3);
    expect(views[0]!.rules.timeoutPenalty).toBe('strikes');
    expect(status(conns[1]!)).toBe('playing');
  });

  it('keeps the room closed to new players during a game', () => {
    const { conns, code } = room(2);
    send(conns[0]!, { type: 'startGame' });
    const late = connect();
    send(late, { type: 'joinRoom', code, nickname: 'Late' });
    expect(late.last('error')!.code).toBe('gameInProgress');
  });
});

describe('playing through the server', () => {
  it('lets 4 hint-reading bots finish a game, then rematch', () => {
    const { conns, code } = room(4);
    send(conns[0]!, { type: 'startGame' });
    playWhilePossible(conns);
    const final = conns[2]!.last('state')!;
    expect(final.game.phase).toBe('finished');
    expect(final.game.finishOrder).toHaveLength(4);
    expect(final.events.at(-1)!.type).toBe('gameOver');
    expect(status(conns[0]!)).toBe('finished');

    const newcomer = connect();
    send(newcomer, { type: 'joinRoom', code, nickname: 'New' });
    expect(newcomer.last('error')!.code).toBe('roomFull');

    send(conns[0]!, { type: 'startGame' });
    expect(conns[3]!.last('state')!.game.phase).toBe('quickdraw');
  });

  it('refuses illegal moves with the reason, echoing the request id', () => {
    const { conns } = room(2);
    send(conns[0]!, { type: 'startGame' });
    send(conns[0]!, { type: 'pickup', id: 'abc' });
    expect(conns[0]!.last('error')).toMatchObject({ code: 'illegalMove', replyTo: 'abc', message: expect.stringMatching(/Waiting/) });
  });

  it('plays the quickdraw automatically if nobody plays in time', () => {
    const { conns } = room(2);
    send(conns[0]!, { type: 'startGame' });
    expect(conns[0]!.last('state')!.turnMsLeft).toBe(60_000);
    vi.advanceTimersByTime(60_000);
    const s = conns[0]!.last('state')!;
    expect(s.game.phase).toBe('playing');
    expect(s.events[0]!.type).toBe('played');
  });
});

describe('timeouts and away', () => {
  it('finishes a game nobody plays: timeouts first, then away players are played at once', () => {
    const { conns, ids } = room(2);
    send(conns[0]!, { type: 'startGame' });
    for (let i = 0; i < 20_000 && status(conns[0]!) !== 'finished'; i++) vi.advanceTimersByTime(1000);
    expect(status(conns[0]!)).toBe('finished');
    const events = conns[0]!.all('state').flatMap((s) => s.events);
    expect(events.filter((e) => e.type === 'timedOut').length).toBe(6); // 3 each, then away
    expect(events.some((e) => e.type === 'autoPlayed')).toBe(true);
    const awayAtSomePoint = conns[0]!.all('room').some((r) => r.room.players.every((p) => p.away));
    expect(awayAtSomePoint).toBe(true);
    expect(ids).toHaveLength(2);
  });

  it('clears away as soon as the player makes a move', () => {
    const { conns, ids } = room(2);
    send(conns[0]!, { type: 'startGame' });
    const p0Away = () => conns[1]!.last('room')?.room.players[0]!.away;
    for (let i = 0; i < 2000 && !p0Away(); i++) vi.advanceTimersByTime(1000);
    expect(p0Away()).toBe(true);
    for (let i = 0; i < 2000 && conns[0]!.last('state')!.game.turn !== ids[0]; i++) vi.advanceTimersByTime(200);
    expect(botAct(conns[0]!)).toBe(true);
    expect(p0Away()).toBe(false);
  });
});

describe('disconnecting and resuming', () => {
  function startedPastQuickdraw() {
    const r = room(2);
    send(r.conns[0]!, { type: 'startGame' });
    const qd = r.conns.find((c) => c.last('state')!.game.hints.playable.length > 0)!;
    botAct(qd);
    return r;
  }

  it('shows the player as disconnected and plays their turn after the grace period, without a strike', () => {
    const { conns, ids } = startedPastQuickdraw();
    const turn = conns[0]!.last('state')!.game.turn!;
    const idx = ids.indexOf(turn);
    const other = conns[1 - idx]!;
    mgr.disconnect(conns[idx]!);
    expect(other.last('room')!.room.players[idx]!.connected).toBe(false);

    const before = other.all('state').length;
    vi.advanceTimersByTime(59_000);
    expect(other.all('state').length).toBe(before);
    vi.advanceTimersByTime(1_000);
    const s = other.last('state')!;
    expect(s.events[0]).toEqual({ type: 'autoPlayed', player: turn });
    expect(s.game.seats[idx]!.strikes).toBe(0);
  });

  it('resumes with the token: seat, room and a fresh state come back', () => {
    const { conns, ids } = startedPastQuickdraw();
    const token = conns[1]!.last('joined')!.token;
    mgr.disconnect(conns[1]!);
    const again = connect();
    send(again, { type: 'resume', token });
    expect(again.last('joined')!.you).toBe(ids[1]);
    expect(again.last('state')!.game.you).toBe(ids[1]);
    expect(again.last('state')!.events).toEqual([]);
    expect(conns[0]!.last('room')!.room.players[1]!.connected).toBe(true);
  });

  it('refuses an unknown token', () => {
    const c = connect();
    send(c, { type: 'resume', token: 'nope' });
    expect(c.last('error')!.code).toBe('badToken');
  });

  it('closes a room once nobody has been connected for a while', () => {
    const { conns, code } = room(2);
    conns.forEach((c) => mgr.disconnect(c));
    vi.advanceTimersByTime(10 * 60_000);
    const c = connect();
    send(c, { type: 'joinRoom', code, nickname: 'X' });
    expect(c.last('error')!.code).toBe('roomNotFound');
  });

  it('keeps the room if someone comes back in time', () => {
    const { conns, code } = room(2);
    const token = conns[0]!.last('joined')!.token;
    conns.forEach((c) => mgr.disconnect(c));
    vi.advanceTimersByTime(9 * 60_000);
    send(connect(), { type: 'resume', token });
    vi.advanceTimersByTime(5 * 60_000);
    const c = connect();
    send(c, { type: 'joinRoom', code, nickname: 'X' });
    expect(c.last('joined')).toBeDefined();
  });
});

describe('leaving', () => {
  it('in the lobby: removes the player, passes on host, and ends the token', () => {
    const { conns, ids } = room(3);
    const token = conns[0]!.last('joined')!.token;
    send(conns[0]!, { type: 'leave' });
    expect(conns[0]!.last('left')).toBeDefined();
    const info = conns[1]!.last('room')!.room;
    expect(info.players.map((p) => p.id)).toEqual([ids[1], ids[2]]);
    expect(info.host).toBe(ids[1]);
    const c = connect();
    send(c, { type: 'resume', token });
    expect(c.last('error')!.code).toBe('badToken');
  });

  it('mid-game: the seat stays and is auto-played to the end', () => {
    const { conns } = room(2);
    send(conns[0]!, { type: 'startGame' });
    send(conns[0]!, { type: 'leave' });
    expect(conns[1]!.last('room')!.room.players[0]!.left).toBe(true);
    for (let i = 0; i < 5000 && status(conns[1]!) !== 'finished'; i++) {
      if (!botAct(conns[1]!)) vi.advanceTimersByTime(1000);
    }
    expect(status(conns[1]!)).toBe('finished');
  });

  it('closes the room when the last player leaves', () => {
    const { conns, code } = room(2);
    conns.forEach((c) => send(c, { type: 'leave' }));
    const c = connect();
    send(c, { type: 'joinRoom', code, nickname: 'X' });
    expect(c.last('error')!.code).toBe('roomNotFound');
  });
});
