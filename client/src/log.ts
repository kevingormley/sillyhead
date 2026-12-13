// Turns the server's events into short lines for the game log.

import { shortName } from './cards.ts';
import type { GameEvent } from './protocol.ts';

/** Looks up a player's display name ("You" for yourself). */
export type NameOf = (id: string) => string;

const cards = (list: readonly string[]) => list.map(shortName).join(' ');

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return n + suffix;
}

/** One line per event, or null for events not worth a line (drawing cards). */
export function describe(event: GameEvent, name: NameOf): string | null {
  switch (event.type) {
    case 'swapped':
      return `${name(event.player)} put ${shortName(event.handCard)} face up, took ${shortName(event.faceUpCard)}`;
    case 'played':
      return event.from === 'faceDown'
        ? `${name(event.player)} flipped ${cards(event.cards)}`
        : `${name(event.player)} played ${cards(event.cards)}`;
    case 'refilled':
      return `${name(event.player)} put ${cards(event.cards)} face up`;
    case 'burned':
      return event.reason === 'ten' ? 'Burned by a 10!' : 'Four of a kind burns the pile!';
    case 'flipFailed':
      return `${name(event.player)} flipped ${shortName(event.card)}, which doesn't go`;
    case 'pickedUp':
      return `${name(event.player)} picked up ${event.count} ${event.count === 1 ? 'card' : 'cards'}`;
    case 'drew':
      return null;
    case 'skipped':
      return `${name(event.player)} had no pile to pick up`;
    case 'timedOut':
      return `${name(event.player)} ran out of time (strike ${event.strikes})`;
    case 'autoPlayed':
      return `Playing for ${name(event.player)}`;
    case 'wentOut':
      return `${name(event.player)} ${name(event.player) === 'You' ? 'are' : 'is'} out, ${ordinal(event.place)}`;
    case 'gameOver': {
      const loser = event.finishOrder.at(-1);
      return loser ? `Game over. ${name(loser)} ${name(loser) === 'You' ? 'are' : 'is'} the sillyhead!` : 'Game over';
    }
  }
}
