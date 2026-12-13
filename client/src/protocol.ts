// The message types, imported straight from the server's definitions so the
// client and server can't drift apart: if the protocol changes, the type
// checker points at every client line that needs updating. These are
// type-only imports, so no server code ends up in the browser bundle.

export type {
  ClientMessage,
  ServerMessage,
  RoomInfo,
  RoomPlayer,
  RoomSettings,
  PublicRoomSummary,
  ErrorCode,
} from '../../src/protocol/messages.ts';
export type { PlayerView, SeatView } from '../../src/protocol/view.ts';
export type { GameEvent } from '../../src/engine/types.ts';

/** The protocol version this client speaks. */
export const PROTOCOL = 1;
