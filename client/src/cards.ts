// Card ids are strings like "10H" or "QS": rank, then suit.

export type Suit = 'C' | 'D' | 'H' | 'S';

const SUIT_SYMBOL: Record<Suit, string> = { C: '♣', D: '♦', H: '♥', S: '♠' };
const SUIT_NAME: Record<Suit, string> = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades' };

/**
 * Display order for a hand: ordinary cards low to high, then the specials
 * (2 and 10) at the end, since they're the ones you save.
 */
const SORT_ORDER = ['3', '4', '5', '6', '7', '8', '9', 'J', 'Q', 'K', 'A', '2', '10'];

export function rankOf(card: string): string {
  return card.slice(0, -1);
}

export function suitOf(card: string): Suit {
  return card.slice(-1) as Suit;
}

export function suitSymbol(card: string): string {
  return SUIT_SYMBOL[suitOf(card)];
}

export function isRed(card: string): boolean {
  const suit = suitOf(card);
  return suit === 'H' || suit === 'D';
}

/** "10♥": short form for logs and buttons. */
export function shortName(card: string): string {
  return rankOf(card) + suitSymbol(card);
}

const RANK_NAME: Record<string, string> = { J: 'jack', Q: 'queen', K: 'king', A: 'ace' };

/** "10 of hearts": for screen readers. */
export function longName(card: string): string {
  const rank = rankOf(card);
  return `${RANK_NAME[rank] ?? rank} of ${SUIT_NAME[suitOf(card)]}`;
}

export function sortCards(cards: readonly string[]): string[] {
  return [...cards].sort(
    (a, b) => SORT_ORDER.indexOf(rankOf(a)) - SORT_ORDER.indexOf(rankOf(b)) || suitOf(a).localeCompare(suitOf(b)),
  );
}
