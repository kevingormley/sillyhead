// Cards, decks and shuffling. Everything here is plain data plus pure functions.

export type Suit = 'C' | 'D' | 'H' | 'S';

/** 2 to 10 are face value; J=11, Q=12, K=13, A=14 (ace is high). */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  rank: Rank;
  suit: Suit;
}

export const SUITS: readonly Suit[] = ['C', 'D', 'H', 'S'];
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

const FACE_NAMES: Partial<Record<Rank, string>> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const FACE_RANKS: Record<string, Rank> = { J: 11, Q: 12, K: 13, A: 14 };

/** A rank as text: "2" to "10", "J", "Q", "K", "A". */
export function rankLabel(rank: Rank): string {
  return FACE_NAMES[rank] ?? String(rank);
}

/** A card's short id, e.g. "10H", "QS", "AD". Moves refer to cards by id. */
export function cardId(card: Card): string {
  return rankLabel(card.rank) + card.suit;
}

/** The reverse of cardId: "QS" -> { rank: 12, suit: 'S' }. */
export function parseCard(id: string): Card {
  const suit = id.slice(-1);
  const rankText = id.slice(0, -1);
  const rank = FACE_RANKS[rankText] ?? Number(rankText);
  if (!SUITS.includes(suit as Suit) || !RANKS.includes(rank as Rank)) {
    throw new Error(`Not a card: "${id}"`);
  }
  return { rank: rank as Rank, suit: suit as Suit };
}

/** A fresh, ordered 52-card deck. */
export function newDeck(): Card[] {
  return SUITS.flatMap((suit) => RANKS.map((rank) => ({ rank, suit })));
}

/**
 * Fisher-Yates shuffle. Returns a new array and leaves the input alone.
 * The random source is passed in, so tests can use a seeded one and get the
 * same "random" deal every time.
 */
export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** A small seeded random number generator (mulberry32). Same seed, same sequence. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
