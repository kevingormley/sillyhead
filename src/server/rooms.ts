// Rooms, players, tokens and turn timers.
//
// RoomManager knows nothing about sockets. It receives raw text from a
// Connection and answers by calling connection.send(message). main.ts plugs
// real WebSockets in; the tests plug in fake connections and a fake clock.
//
// Node runs one piece of JavaScript at a time, so each message is handled
// completely before the next one starts. "First to reach the server" in the
// quickdraw falls out of that for free.

import { randomBytes, randomInt } from 'node:crypto';
import { applyMove, autoQuickdrawMove, createGame } from '../engine/engine.ts';
import type { GameEvent, GameState, Move } from '../engine/types.ts';
import {
  DEFAULT_SETTINGS,
  PROTOCOL_VERSION,
  ROOM_CODE_LETTERS,
  parseClientMessage,
  type ClientMessage,
  type ErrorCode,
  type PublicRoomSummary,
  type RoomInfo,
  type RoomSettings,
  type ServerMessage,
} from '../protocol/messages.ts';
import { viewFor } from '../protocol/view.ts';
import type { ServerConfig } from './config.ts';
import { FailureCounter } from './limits.ts';

export interface Connection {
  send(message: ServerMessage): void;
  /** The client's address, for limiting wrong-code guesses. */
  ip?: string;
}

/** Failed joins are counted over this window. */
const FAILED_JOIN_WINDOW_MS = 10 * 60_000;

const MAX_PLAYERS = 4;
const AWAY_AFTER_STRIKES = 3;
/** A player who reconnects on their turn gets at least this long to move. */
const RESUME_MIN_MS = 10_000;

interface Member {
  id: string;
  nickname: string;
  token: string;
  conn: Connection | null;
  disconnectedAt: number | null;
  away: boolean;
  left: boolean;
}

interface Room {
  code: string;
  public: boolean;
  hostId: string;
  status: RoomInfo['status'];
  settings: RoomSettings;
  /** In seat order. */
  members: Member[];
  game: GameState | null;
  /** When the current player's turn timer runs out (or the quickdraw is auto-played). */
  turnDeadline: number | null;
  /** The pending server action, and when it fires. */
  timer: ReturnType<typeof setTimeout> | null;
  fireAt: number | null;
  /** Closes the room when nobody has been connected for a while. */
  closeTimer: ReturnType<typeof setTimeout> | null;
}

interface Seat {
  room: Room;
  member: Member;
}

/** A refused request. handle() turns it into an error message. */
class Refusal extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

function refuse(code: ErrorCode, message: string): never {
  throw new Refusal(code, message);
}

/** Random numbers from the operating system's secure generator, for shuffling. */
function secureRng(): number {
  return randomInt(2 ** 32) / 2 ** 32;
}

export class RoomManager {
  private readonly config: ServerConfig;
  private readonly rng: () => number;
  private readonly rooms = new Map<string, Room>();
  private readonly byToken = new Map<string, Seat>();
  private readonly byConn = new Map<Connection, Seat>();
  /** Wrong room codes and tokens per address: room codes are short enough to guess. */
  private readonly failedJoins: FailureCounter;

  constructor(config: ServerConfig, rng: () => number = secureRng, now: () => number = Date.now) {
    this.config = config;
    this.rng = rng;
    this.failedJoins = new FailureCounter(config.maxFailedJoins, FAILED_JOIN_WINDOW_MS, now);
  }

  // -------------------------------------------------------------------------
  // Connection lifecycle

  connect(conn: Connection): void {
    conn.send({ type: 'hello', protocol: PROTOCOL_VERSION });
  }

  handle(conn: Connection, raw: string): void {
    const parsed = parseClientMessage(raw);
    if (!parsed.ok) return this.sendError(conn, 'badMessage', parsed.error, parsed.id);
    try {
      this.dispatch(conn, parsed.message);
    } catch (e) {
      if (e instanceof Refusal) this.sendError(conn, e.code, e.message, parsed.message.id);
      else throw e;
    }
  }

  disconnect(conn: Connection): void {
    const seat = this.byConn.get(conn);
    this.byConn.delete(conn);
    if (!seat || seat.member.conn !== conn) return;
    const { room, member } = seat;
    member.conn = null;
    member.disconnectedAt = Date.now();
    if (!room.members.some((m) => m.conn)) {
      room.closeTimer = setTimeout(() => this.closeRoom(room), this.config.emptyRoomMinutes * 60_000);
    }
    this.broadcastRoom(room);
    this.schedule(room);
  }

  /** Stop every timer (for shutting down and for tests). */
  shutdown(): void {
    for (const room of [...this.rooms.values()]) this.closeRoom(room);
  }

  // -------------------------------------------------------------------------
  // Messages

  private dispatch(conn: Connection, msg: ClientMessage): void {
    switch (msg.type) {
      case 'createRoom': {
        this.requireNoRoom(conn);
        if (this.rooms.size >= this.config.maxRooms) {
          refuse('rateLimited', 'This server has too many rooms open. Try again later.');
        }
        const room: Room = {
          code: this.newRoomCode(),
          public: msg.public,
          hostId: '',
          status: 'lobby',
          settings: mergeSettings(DEFAULT_SETTINGS, msg.settings),
          members: [],
          game: null,
          turnDeadline: null,
          timer: null,
          fireAt: null,
          closeTimer: null,
        };
        const member = this.addMember(room, conn, msg.nickname);
        room.hostId = member.id;
        this.rooms.set(room.code, room);
        this.sendJoined(room, member);
        return;
      }

      case 'joinRoom': {
        this.requireNoRoom(conn);
        this.checkGuesses(conn);
        const room = this.rooms.get(msg.code) ?? this.failJoin(conn, 'roomNotFound', `No room with the code ${msg.code}`);
        if (room.status === 'playing') refuse('gameInProgress', 'That game has started. You can join when it ends.');
        const seated = room.members.filter((m) => !m.left);
        if (seated.length >= MAX_PLAYERS) refuse('roomFull', 'That room is full');
        if (seated.some((m) => m.nickname.toLowerCase() === msg.nickname.toLowerCase())) {
          refuse('nicknameTaken', `Someone in that room is already called ${msg.nickname}`);
        }
        const member = this.addMember(room, conn, msg.nickname);
        this.sendJoined(room, member);
        this.broadcastRoom(room, member);
        return;
      }

      case 'resume': {
        this.checkGuesses(conn);
        const seat = this.byToken.get(msg.token) ?? this.failJoin(conn, 'badToken', 'That session has ended. Join the room again.');
        const current = this.byConn.get(conn);
        if (current && current !== seat) refuse('alreadyInRoom', 'This connection is already in a room');
        const { room, member } = seat;
        if (member.conn && member.conn !== conn) this.byConn.delete(member.conn); // an older tab or device
        member.conn = conn;
        member.disconnectedAt = null;
        this.byConn.set(conn, seat);
        if (room.closeTimer) clearTimeout(room.closeTimer);
        room.closeTimer = null;
        // Don't time someone out the moment they come back on their own turn.
        const game = room.game;
        if (game?.phase === 'playing' && game.players[game.turn!]?.id === member.id && room.turnDeadline !== null) {
          room.turnDeadline = Math.max(room.turnDeadline, Date.now() + Math.min(RESUME_MIN_MS, room.settings.turnSeconds * 1000));
        }
        this.schedule(room);
        this.sendJoined(room, member);
        this.broadcastRoom(room, member);
        return;
      }

      case 'listRooms': {
        const rooms: PublicRoomSummary[] = [...this.rooms.values()]
          .filter((r) => r.public && r.status === 'lobby' && r.members.length < MAX_PLAYERS)
          .map((r) => ({
            code: r.code,
            hostNickname: r.members.find((m) => m.id === r.hostId)?.nickname ?? '',
            playerCount: r.members.length,
          }));
        conn.send({ type: 'rooms', rooms });
        return;
      }

      case 'updateSettings': {
        const { room } = this.requireHost(conn);
        if (room.status === 'playing') refuse('gameInProgress', "Settings can't change during a game");
        room.settings = mergeSettings(room.settings, msg.settings);
        this.broadcastRoom(room);
        return;
      }

      case 'startGame': {
        const { room } = this.requireHost(conn);
        if (room.status === 'playing') refuse('gameInProgress', 'A game is already being played');
        const seated = room.members.filter((m) => !m.left);
        if (seated.length < 2) refuse('notEnoughPlayers', 'You need at least 2 players to start');
        room.members = seated;
        for (const m of seated) m.away = false;
        room.game = createGame(seated.map((m) => m.id), this.rng, room.settings.rules);
        room.status = 'playing';
        room.turnDeadline = Date.now() + room.settings.turnSeconds * 1000;
        this.schedule(room);
        this.broadcastRoom(room);
        this.broadcastState(room, []);
        return;
      }

      case 'leave': {
        const { room, member } = this.requireRoom(conn);
        this.byConn.delete(conn);
        this.byToken.delete(member.token);
        member.conn = null;
        if (room.status === 'playing') member.left = true;
        else room.members = room.members.filter((m) => m !== member);
        conn.send({ type: 'left' });
        const seated = room.members.filter((m) => !m.left);
        if (seated.length === 0) return this.closeRoom(room);
        if (room.hostId === member.id) room.hostId = seated[0]!.id;
        this.broadcastRoom(room);
        this.schedule(room);
        return;
      }

      case 'swap':
      case 'play':
      case 'flip':
      case 'pickup': {
        const { room, member } = this.requireRoom(conn);
        if (room.status !== 'playing' || !room.game) refuse('illegalMove', 'No game is being played');
        const result = applyMove(room.game, toMove(msg, member.id));
        if (!result.ok) refuse('illegalMove', result.error);
        room.game = result.state;
        const wasAway = member.away;
        member.away = false;
        this.afterMove(room, result.events, msg.type !== 'swap', wasAway);
        return;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Turns and timers

  /**
   * Work out what the server should do next in this room, and when:
   * - quickdraw: play the start rank for someone when the deadline passes;
   * - an away or departed player's turn: play it after a short pause;
   * - a disconnected player's turn: play it once the grace period is over;
   * - anyone else: a timeout when their turn timer runs out.
   * Called after anything that could change the answer.
   */
  private schedule(room: Room): void {
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    room.fireAt = null;
    const game = room.game;
    if (room.status !== 'playing' || !game || room.turnDeadline === null) return;

    if (game.phase === 'quickdraw') {
      return this.setTimer(room, room.turnDeadline, () => autoQuickdrawMove(room.game!));
    }
    const player = game.players[game.turn!]!.id;
    const member = room.members.find((m) => m.id === player)!;
    const now = Date.now();
    if (member.left || member.away) {
      this.setTimer(room, now + this.config.autoPlayDelayMs, () => ({ type: 'autoPlay', player }));
    } else if (!member.conn) {
      const graceOver = member.disconnectedAt! + this.config.disconnectGraceSeconds * 1000;
      this.setTimer(room, Math.max(now + this.config.autoPlayDelayMs, graceOver), () => ({ type: 'autoPlay', player }));
    } else {
      this.setTimer(room, room.turnDeadline, () => ({ type: 'timeout', player }));
    }
  }

  private setTimer(room: Room, at: number, makeMove: () => Move): void {
    room.fireAt = at;
    room.timer = setTimeout(() => {
      room.timer = null;
      try {
        this.serverMove(room, makeMove());
      } catch (e) {
        console.error(`Room ${room.code}: server move failed`, e);
      }
    }, Math.max(0, at - Date.now()));
  }

  private serverMove(room: Room, move: Move): void {
    const result = applyMove(room.game!, move);
    if (!result.ok) throw new Error(`The engine refused a server move: ${result.error}`);
    room.game = result.state;
    let roomChanged = false;
    if (move.type === 'timeout') {
      const member = room.members.find((m) => m.id === move.player)!;
      const strikes = result.state.players.find((p) => p.id === move.player)!.strikes;
      if (strikes >= AWAY_AFTER_STRIKES && !member.away) {
        member.away = true;
        roomChanged = true;
      }
    }
    this.afterMove(room, result.events, true, roomChanged);
  }

  /** After any accepted move: restart the turn timer if needed, then tell everyone. */
  private afterMove(room: Room, events: GameEvent[], restartTimer: boolean, roomChanged: boolean): void {
    const game = room.game!;
    if (game.phase === 'finished') {
      room.status = 'finished';
      room.turnDeadline = null;
      roomChanged = true;
    } else if (restartTimer) {
      room.turnDeadline = Date.now() + room.settings.turnSeconds * 1000;
    }
    this.schedule(room);
    if (roomChanged) this.broadcastRoom(room);
    this.broadcastState(room, events);
  }

  // -------------------------------------------------------------------------
  // Sending

  private broadcastState(room: Room, events: GameEvent[]): void {
    const game = room.game;
    if (!game) return;
    for (const m of room.members) {
      if (m.conn && game.players.some((p) => p.id === m.id)) m.conn.send(this.stateMessage(room, m, events));
    }
  }

  private stateMessage(room: Room, member: Member, events: GameEvent[]): ServerMessage {
    const turnMsLeft = room.fireAt === null ? null : Math.max(0, room.fireAt - Date.now());
    return { type: 'state', game: viewFor(room.game!, member.id), events, turnMsLeft };
  }

  private broadcastRoom(room: Room, except?: Member): void {
    const info = roomInfo(room);
    for (const m of room.members) {
      if (m.conn && m !== except) m.conn.send({ type: 'room', room: info });
    }
  }

  private sendJoined(room: Room, member: Member): void {
    member.conn!.send({ type: 'joined', token: member.token, you: member.id, room: roomInfo(room) });
    if (room.game?.players.some((p) => p.id === member.id)) member.conn!.send(this.stateMessage(room, member, []));
  }

  private sendError(conn: Connection, code: ErrorCode, message: string, replyTo?: string): void {
    conn.send(replyTo === undefined ? { type: 'error', code, message } : { type: 'error', code, message, replyTo });
  }

  // -------------------------------------------------------------------------
  // Bookkeeping

  private addMember(room: Room, conn: Connection, nickname: string): Member {
    let id: string;
    do id = randomBytes(3).toString('hex');
    while (room.members.some((m) => m.id === id));
    const member: Member = {
      id,
      nickname,
      token: randomBytes(18).toString('base64url'),
      conn,
      disconnectedAt: null,
      away: false,
      left: false,
    };
    room.members.push(member);
    const seat = { room, member };
    this.byToken.set(member.token, seat);
    this.byConn.set(conn, seat);
    return member;
  }

  private closeRoom(room: Room): void {
    if (room.timer) clearTimeout(room.timer);
    if (room.closeTimer) clearTimeout(room.closeTimer);
    for (const m of room.members) {
      this.byToken.delete(m.token);
      if (m.conn) this.byConn.delete(m.conn);
    }
    this.rooms.delete(room.code);
  }

  private checkGuesses(conn: Connection): void {
    if (this.failedJoins.blocked(conn.ip ?? '')) {
      refuse('rateLimited', 'Too many wrong room codes. Wait a few minutes and try again.');
    }
  }

  private failJoin(conn: Connection, code: ErrorCode, message: string): never {
    this.failedJoins.record(conn.ip ?? '');
    refuse(code, message);
  }

  private newRoomCode(): string {
    let code: string;
    do code = Array.from({ length: 4 }, () => ROOM_CODE_LETTERS[randomInt(ROOM_CODE_LETTERS.length)]).join('');
    while (this.rooms.has(code));
    return code;
  }

  private requireRoom(conn: Connection): Seat {
    return this.byConn.get(conn) ?? refuse('notInRoom', 'Join a room first');
  }

  private requireNoRoom(conn: Connection): void {
    if (this.byConn.has(conn)) refuse('alreadyInRoom', "You're already in a room");
  }

  private requireHost(conn: Connection): Seat {
    const seat = this.requireRoom(conn);
    if (seat.room.hostId !== seat.member.id) refuse('notHost', 'Only the host can do that');
    return seat;
  }
}

function roomInfo(room: Room): RoomInfo {
  return {
    code: room.code,
    public: room.public,
    host: room.hostId,
    status: room.status,
    settings: room.settings,
    players: room.members.map((m) => ({
      id: m.id,
      nickname: m.nickname,
      connected: m.conn !== null,
      away: m.away,
      left: m.left,
    })),
  };
}

function mergeSettings(base: RoomSettings, patch?: { turnSeconds?: number; rules?: Partial<RoomSettings['rules']> }): RoomSettings {
  return {
    turnSeconds: patch?.turnSeconds ?? base.turnSeconds,
    rules: { ...base.rules, ...patch?.rules },
  };
}

/** A player's message as an engine move, with the player filled in by the server. */
function toMove(msg: Extract<ClientMessage, { type: 'swap' | 'play' | 'flip' | 'pickup' }>, player: string): Move {
  switch (msg.type) {
    case 'swap':
      return { type: 'swap', player, handCard: msg.handCard, faceUpCard: msg.faceUpCard };
    case 'play':
      return msg.refill ? { type: 'play', player, cards: msg.cards, refill: msg.refill } : { type: 'play', player, cards: msg.cards };
    case 'flip':
      return { type: 'flip', player, index: msg.index };
    case 'pickup':
      return { type: 'pickup', player };
  }
}
