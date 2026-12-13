// Tap-to-select, then press a button. These pure functions decide which
// cards can be tapped, what a tap does, and which buttons are live. They lean
// on the server's hints, so the client never has to know the rules: the
// hints say which cards are playable and whether swapping is allowed.

import { rankOf } from './cards.ts';
import type { ClientMessage, PlayerView } from './protocol.ts';

export type Place = 'hand' | 'faceUp';

export function mySeat(view: PlayerView) {
  return view.seats.find((s) => s.id === view.you);
}

export function placeOf(view: PlayerView, card: string): Place | null {
  if (view.hand.includes(card)) return 'hand';
  if (mySeat(view)?.faceUp.includes(card)) return 'faceUp';
  return null;
}

/** Can this card be tapped at all right now? */
export function isTappable(view: PlayerView, card: string): boolean {
  return view.hints.playable.includes(card) || (view.hints.canSwap && placeOf(view, card) !== null);
}

/**
 * What tapping a card does to the selection.
 *
 * - Tapping a selected card deselects it.
 * - While you can swap, any of your hand or face-up cards can be picked, so
 *   you can choose one of each and press Swap.
 * - Otherwise only playable cards can be picked, and picking a different
 *   rank starts a new selection instead of mixing ranks.
 */
export function toggle(view: PlayerView, selected: readonly string[], card: string): string[] {
  if (selected.includes(card)) return selected.filter((c) => c !== card);
  if (!isTappable(view, card)) return [...selected];
  if (view.hints.canSwap) return [...selected, card];
  const sameRank = selected.filter((c) => rankOf(c) === rankOf(card));
  return [...sameRank, card];
}

/** Drop cards you no longer hold, or can no longer use, after a new snapshot. */
export function prune(view: PlayerView, selected: readonly string[]): string[] {
  return selected.filter((c) => isTappable(view, c));
}

export function canPlay(view: PlayerView, selected: readonly string[]): boolean {
  if (selected.length === 0) return false;
  const rank = rankOf(selected[0]!);
  return selected.every((c) => view.hints.playable.includes(c) && rankOf(c) === rank);
}

export function canSwap(view: PlayerView, selected: readonly string[]): boolean {
  if (!view.hints.canSwap || selected.length !== 2) return false;
  const places = selected.map((c) => placeOf(view, c));
  return places.includes('hand') && places.includes('faceUp');
}

/**
 * In the quickdraw, start-rank cards can come from face-up as well as hand.
 * The face-up gaps must then be refilled from the hand, as many as the hand
 * still holds after the play. Returns how many refill cards to choose.
 */
export function refillCount(view: PlayerView, selected: readonly string[]): number {
  if (view.phase !== 'quickdraw') return 0;
  const fromFaceUp = selected.filter((c) => placeOf(view, c) === 'faceUp').length;
  const handLeft = view.hand.filter((c) => !selected.includes(c)).length;
  return Math.min(fromFaceUp, handLeft);
}

/** Hand cards that can be chosen to refill the face-up row. */
export function refillChoices(view: PlayerView, playing: readonly string[]): string[] {
  return view.hand.filter((c) => !playing.includes(c));
}

export function playMessage(cards: readonly string[], refill: readonly string[] = []): ClientMessage {
  return refill.length > 0 ? { type: 'play', cards: [...cards], refill: [...refill] } : { type: 'play', cards: [...cards] };
}

export function swapMessage(view: PlayerView, selected: readonly string[]): ClientMessage | null {
  if (!canSwap(view, selected)) return null;
  const handCard = selected.find((c) => placeOf(view, c) === 'hand')!;
  const faceUpCard = selected.find((c) => placeOf(view, c) === 'faceUp')!;
  return { type: 'swap', handCard, faceUpCard };
}
