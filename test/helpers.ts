// Test helpers: build game states by hand from short card strings.

import { expect } from 'vitest';
import { cardId, parseCard, type Card, type Rank } from '../src/engine/cards.ts';
import { DEFAULT_RULES, type GameRules } from '../src/engine/rules.ts';
import type { GameState, MoveResult, Phase } from '../src/engine/types.ts';

/** cards('3H QS 10D') -> three Card objects. */
export function cards(text = ''): Card[] {
  return text.split(/\s+/).filter(Boolean).map(parseCard);
}

/** The ids of a list of cards, as one string, for easy comparison. */
export function ids(list: Card[]): string {
  return list.map(cardId).join(' ');
}

interface PlayerSpec {
  hand?: string;
  faceUp?: string;
  faceDown?: string;
  hasHadFirstTurn?: boolean;
  strikes?: number;
}

interface GameSpec {
  players: PlayerSpec[];
  pile?: string;
  deck?: string;
  turn?: number | null;
  phase?: Phase;
  sevenActive?: boolean;
  startRank?: Rank;
  finishOrder?: string[];
  rules?: Partial<GameRules>;
}

/**
 * Build a state directly. Players are named p1, p2, ...
 * Defaults: phase 'playing', p1's turn, empty pile and deck.
 * The deck string is written top first: deck: '4C 9H' means 4C is drawn next.
 */
export function game(spec: GameSpec): GameState {
  const phase = spec.phase ?? 'playing';
  return {
    rules: { ...DEFAULT_RULES, ...spec.rules },
    phase,
    players: spec.players.map((p, i) => ({
      id: `p${i + 1}`,
      hand: cards(p.hand),
      faceUp: cards(p.faceUp),
      faceDown: cards(p.faceDown),
      hasHadFirstTurn: p.hasHadFirstTurn ?? phase !== 'quickdraw',
      strikes: p.strikes ?? 0,
    })),
    deck: cards(spec.deck).reverse(),
    pile: cards(spec.pile),
    burned: [],
    turn: spec.turn !== undefined ? spec.turn : phase === 'quickdraw' ? null : 0,
    sevenActive: spec.sevenActive ?? false,
    startRank: spec.startRank ?? 3,
    finishOrder: spec.finishOrder ?? [],
  };
}

/** Assert a move was accepted and return the new state. */
export function ok(result: MoveResult): GameState {
  if (!result.ok) throw new Error(`Expected the move to be accepted, got: ${result.error}`);
  return result.state;
}

/** Assert a move was refused, optionally with a matching message. */
export function refused(result: MoveResult, message?: RegExp): void {
  expect(result.ok).toBe(false);
  if (!result.ok && message) expect(result.error).toMatch(message);
}
