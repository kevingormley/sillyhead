// The shape of a game. A GameState is plain data: no classes, no methods.
// That makes it easy to copy, compare, save, send over the network and build
// by hand in tests.

import type { Card, Rank } from './cards.ts';
import type { GameRules } from './rules.ts';

export interface PlayerState {
  id: string;
  hand: Card[];
  faceUp: Card[];
  faceDown: Card[];
  /** Once true, the player can no longer swap hand and face-up cards. */
  hasHadFirstTurn: boolean;
  /** Turn timeouts in a row: reset when the player plays, flips or picks up themselves. */
  strikes: number;
}

/**
 * quickdraw: cards are dealt, players can swap, and the first to play the
 *            start rank takes the first turn.
 * playing:   normal turns.
 * finished:  one player is left holding cards.
 */
export type Phase = 'quickdraw' | 'playing' | 'finished';

export interface GameState {
  /** The settings this game was created with. */
  rules: GameRules;
  phase: Phase;
  /** In seat order. Play passes from index i to i + 1 (clockwise). */
  players: PlayerState[];
  /** Draw pile. The top card is the last element. */
  deck: Card[];
  /** Discard pile being played on. The top card is the last element. */
  pile: Card[];
  /** Cards removed from the game by burns. */
  burned: Card[];
  /** Seat index of the player whose turn it is; null during the quickdraw. */
  turn: number | null;
  /** True when the last play was a 7, so the current player must play 7 or lower. */
  sevenActive: boolean;
  /** The rank that wins the quickdraw (3, unless nobody holds one). */
  startRank: Rank;
  /** Player ids in the order they went out. The last one is the sillyhead. */
  finishOrder: string[];
}

/**
 * Everything that can happen in a game. Cards are named by id ("QS", "10H").
 * Face-down cards are hidden, so a flip names a position.
 *
 * Players send swap, play, flip and pickup. Only the server sends timeout
 * (the turn timer ran out) and autoPlay (playing for a disconnected player,
 * with no strike).
 */
export type Move =
  | { type: 'swap'; player: string; handCard: string; faceUpCard: string }
  | { type: 'play'; player: string; cards: string[]; refill?: string[] }
  | { type: 'flip'; player: string; index: number }
  | { type: 'pickup'; player: string }
  | { type: 'timeout'; player: string }
  | { type: 'autoPlay'; player: string };

/**
 * What a move did, in order, for animations and the game log. Events only
 * name cards that every player can now see, so they can go to everyone.
 */
export type GameEvent =
  /** handCard is now face up; faceUpCard went into the hand. */
  | { type: 'swapped'; player: string; handCard: string; faceUpCard: string }
  | { type: 'played'; player: string; cards: string[]; from: 'hand' | 'faceUp' | 'faceDown' | 'handAndFaceUp' }
  /** Quickdraw: hand cards moved up to refill face-up slots. */
  | { type: 'refilled'; player: string; cards: string[] }
  | { type: 'burned'; player: string; reason: 'ten' | 'fourOfAKind' }
  /** A face-down card that couldn't be played. It goes into the hand with the pile. */
  | { type: 'flipFailed'; player: string; card: string }
  | { type: 'pickedUp'; player: string; count: number }
  /** Cards drawn from the deck (hidden, so only the count). */
  | { type: 'drew'; player: string; count: number }
  /** A pickup was due but the pile was empty. */
  | { type: 'skipped'; player: string }
  | { type: 'timedOut'; player: string; strikes: number }
  | { type: 'autoPlayed'; player: string }
  /** place starts at 1. */
  | { type: 'wentOut'; player: string; place: number }
  | { type: 'gameOver'; finishOrder: string[] };

/** applyMove never throws for a bad move; it says why the move was refused. */
export type MoveResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: string };
