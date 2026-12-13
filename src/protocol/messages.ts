// The wire protocol: every message between client and server.
//
// Messages are JSON objects with a "type" field, sent over a WebSocket.
// docs/PROTOCOL.md describes them for people writing their own clients;
// this file is the definition the server actually enforces.
//
// Client messages come from the network, so they are untrusted: they are
// defined as Zod schemas, which check them at runtime and also give us their
// TypeScript types. Server messages are produced by our own code, so plain
// types are enough.

import { z } from 'zod';
import { DEFAULT_RULES, type GameRules } from '../engine/rules.ts';
import type { GameEvent } from '../engine/types.ts';
import type { PlayerView } from './view.ts';

/** Bumped when a change would break existing clients. */
export const PROTOCOL_VERSION = 1;

/** Larger messages are refused before parsing. */
export const MAX_MESSAGE_BYTES = 4096;

// ---------------------------------------------------------------------------
// Building blocks

const CardId = z.string().regex(/^(10|[2-9JQKA])[CDHS]$/, 'Not a card id');

const Nickname = z
  .string()
  .trim()
  .min(1, 'Choose a nickname')
  .max(20, 'Nicknames are at most 20 characters');

/** Room codes: 4 letters, without the easily confused I, L and O. */
export const ROOM_CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const RoomCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${ROOM_CODE_LETTERS}]{4}$`), 'Room codes are 4 letters');

export const RulesSchema = z.object({
  timeoutPenalty: z.enum(['autoPlay', 'strikes']),
}) satisfies z.ZodType<GameRules>;

export const SettingsSchema = z.object({
  /** Seconds per turn. */
  turnSeconds: z.number().int().min(10).max(300),
  rules: RulesSchema,
});
export type RoomSettings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: RoomSettings = { turnSeconds: 60, rules: DEFAULT_RULES };

/** Settings sent by a client may leave anything out; the rest keeps its value. */
const SettingsPatch = z.object({
  turnSeconds: SettingsSchema.shape.turnSeconds.optional(),
  rules: RulesSchema.partial().optional(),
});

/** Optional request id. The server copies it into any error caused by the message. */
const RequestId = z.string().max(64).optional();

const msg = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.object({ type: z.literal(type), id: RequestId, ...shape });

// ---------------------------------------------------------------------------
// Client -> server

export const ClientMessageSchema = z.discriminatedUnion('type', [
  // Rooms
  msg('createRoom', { nickname: Nickname, public: z.boolean(), settings: SettingsPatch.optional() }),
  msg('joinRoom', { code: RoomCode, nickname: Nickname }),
  msg('resume', { token: z.string().min(1).max(128) }),
  msg('listRooms', {}),
  msg('updateSettings', { settings: SettingsPatch }),
  msg('startGame', {}),
  msg('leave', {}),
  // Game moves. The server knows who sent them, so they don't name a player.
  msg('swap', { handCard: CardId, faceUpCard: CardId }),
  msg('play', { cards: z.array(CardId).min(1).max(4), refill: z.array(CardId).max(3).optional() }),
  msg('flip', { index: z.number().int().min(0).max(2) }),
  msg('pickup', {}),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/** The move types a player may send. timeout and autoPlay are server-only. */
export const PLAYER_MOVES = ['swap', 'play', 'flip', 'pickup'] as const;

export type ParseResult = { ok: true; message: ClientMessage } | { ok: false; error: string; id?: string };

/** Turn raw text from a socket into a checked message, or say what's wrong. */
export function parseClientMessage(raw: string): ParseResult {
  if (Buffer.byteLength(raw, 'utf8') > MAX_MESSAGE_BYTES) return { ok: false, error: 'Message too large' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Not valid JSON' };
  }
  const result = ClientMessageSchema.safeParse(data);
  if (result.success) return { ok: true, message: result.data };
  const id = typeof (data as { id?: unknown })?.id === 'string' ? (data as { id: string }).id : undefined;
  const issue = result.error.issues[0];
  const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
  return { ok: false, error: `${where}${issue?.message ?? 'Invalid message'}`, id };
}

// ---------------------------------------------------------------------------
// Server -> client

export interface RoomPlayer {
  id: string;
  nickname: string;
  /** False while their connection is down. */
  connected: boolean;
  /** True after 3 timeouts in a row: their turns are auto-played at once until they act. */
  away: boolean;
  /** Left during a game: their seat is auto-played until the game ends. */
  left: boolean;
}

export interface RoomInfo {
  code: string;
  public: boolean;
  /** Player id of the host, who changes settings and starts games. */
  host: string;
  status: 'lobby' | 'playing' | 'finished';
  settings: RoomSettings;
  /** In seat order. */
  players: RoomPlayer[];
}

export interface PublicRoomSummary {
  code: string;
  hostNickname: string;
  playerCount: number;
}

export type ErrorCode =
  | 'badMessage' // didn't parse or failed validation
  | 'notInRoom' // a room or game message before joining one
  | 'alreadyInRoom' // createRoom or joinRoom while in a room
  | 'roomNotFound'
  | 'roomFull'
  | 'gameInProgress' // joining after the game started
  | 'nicknameTaken'
  | 'badToken' // resume with an unknown or expired token
  | 'notHost'
  | 'notEnoughPlayers'
  | 'illegalMove' // the rules engine refused the move; message says why
  | 'rateLimited'; // too many requests, rooms or connections; try again later

export type ServerMessage =
  /** Sent once when the connection opens. */
  | { type: 'hello'; protocol: number }
  /** Reply to createRoom, joinRoom or resume. Keep the token to resume later. */
  | { type: 'joined'; token: string; you: string; room: RoomInfo }
  /** The room changed: someone joined, left, disconnected, or settings changed. */
  | { type: 'room'; room: RoomInfo }
  /**
   * The game changed. game is this player's view; events say what just
   * happened (empty for a fresh snapshot, e.g. after resume). turnMsLeft is
   * relative, so clients don't depend on their clock matching the server's.
   */
  | { type: 'state'; game: PlayerView; events: GameEvent[]; turnMsLeft: number | null }
  /** Reply to listRooms: public rooms still waiting for players. */
  | { type: 'rooms'; rooms: PublicRoomSummary[] }
  /** Reply to leave. */
  | { type: 'left' }
  | { type: 'error'; code: ErrorCode; message: string; replyTo?: string };
