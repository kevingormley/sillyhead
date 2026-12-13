// What one player is allowed to see of a game.
//
// The server holds the full GameState, including every hidden card. Before
// anything goes over the network it passes through viewFor, which keeps only
// what this player could see at a real table: their own hand, everyone's
// face-up cards, the pile, and counts for everything else.

import { cardId, rankLabel } from '../engine/cards.ts';
import { canPlayRank, playSource } from '../engine/engine.ts';
import type { GameRules } from '../engine/rules.ts';
import type { GameState, Phase } from '../engine/types.ts';

export interface SeatView {
  id: string;
  handCount: number;
  faceUp: string[];
  faceDownCount: number;
  strikes: number;
  /** Still allowed to swap hand and face-up cards. */
  canSwap: boolean;
  /** Has no cards left. */
  out: boolean;
}

export interface PlayerView {
  /** Your player id. */
  you: string;
  phase: Phase;
  rules: GameRules;
  /** The rank that wins the quickdraw, e.g. "3". */
  startRank: string;
  /** Player id whose turn it is; null during the quickdraw and after the game. */
  turn: string | null;
  /** The current player must play 7 or lower (or a 2 or 10). */
  sevenActive: boolean;
  /** Bottom to top. */
  pile: string[];
  deckCount: number;
  burnedCount: number;
  /** Your hand. */
  hand: string[];
  /** Everyone, you included, in seat order (play passes down this list). */
  seats: SeatView[];
  /** Player ids in the order they went out; the last is the sillyhead. */
  finishOrder: string[];
  /** What you can do right now. Clients may rely on these instead of knowing the rules. */
  hints: {
    canSwap: boolean;
    /** Card ids (hand or face-up) you could play now. In the quickdraw: your start-rank cards. */
    playable: string[];
    canPickUp: boolean;
    canFlip: boolean;
  };
}

export function viewFor(state: GameState, playerId: string): PlayerView {
  const me = state.players.find((p) => p.id === playerId);
  if (!me) throw new Error(`Unknown player "${playerId}"`);
  // Out means no cards left. Not "in finishOrder": the sillyhead is added
  // there last but still holds their cards.
  const out = (p: typeof me) => p.hand.length + p.faceUp.length + p.faceDown.length === 0;
  const canSwap = (p: typeof me) => state.phase !== 'finished' && !p.hasHadFirstTurn && !out(p);

  let playable: string[] = [];
  let canPickUp = false;
  let canFlip = false;
  if (state.phase === 'quickdraw') {
    playable = [...me.hand, ...me.faceUp].filter((c) => c.rank === state.startRank).map(cardId);
  } else if (state.phase === 'playing' && state.players[state.turn!]?.id === playerId) {
    const source = playSource(me);
    if (source === 'faceDown') canFlip = true;
    else if (source) {
      playable = me[source].filter((c) => canPlayRank(state, c.rank)).map(cardId);
      canPickUp = playable.length === 0;
    }
  }

  return {
    you: playerId,
    phase: state.phase,
    rules: state.rules,
    startRank: rankLabel(state.startRank),
    turn: state.turn === null ? null : state.players[state.turn]!.id,
    sevenActive: state.sevenActive,
    pile: state.pile.map(cardId),
    deckCount: state.deck.length,
    burnedCount: state.burned.length,
    hand: me.hand.map(cardId),
    seats: state.players.map((p) => ({
      id: p.id,
      handCount: p.hand.length,
      faceUp: p.faceUp.map(cardId),
      faceDownCount: p.faceDown.length,
      strikes: p.strikes,
      canSwap: canSwap(p),
      out: out(p),
    })),
    finishOrder: [...state.finishOrder],
    hints: { canSwap: canSwap(me), playable, canPickUp, canFlip },
  };
}
