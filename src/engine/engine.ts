// The rules engine: (state, move) -> new state.
//
// applyMove is pure from the outside: it never changes the state it is given
// and has no side effects (no clock, no network, no randomness). Inside, it
// makes a private deep copy and edits that, which keeps the rule code short.
// Randomness only enters through createGame's rng argument.

import { cardId, newDeck, shuffle, type Card, type Rank } from './cards.ts';
import { DEFAULT_RULES, type GameRules } from './rules.ts';
import type { GameEvent, GameState, Move, MoveResult, PlayerState } from './types.ts';

const HAND_SIZE = 3;

/** Quickdraw order: 3 first, up to ace, then 2 as a last resort. */
const START_ORDER: readonly Rank[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 2];

/** Thrown inside the engine for a refused move; applyMove turns it into { ok: false }. */
class RuleError extends Error {}

function refuse(message: string): never {
  throw new RuleError(message);
}

// ---------------------------------------------------------------------------
// Setting up

/** Deal a new game. Rules not given take their defaults. */
export function createGame(playerIds: string[], rng: () => number, rules: Partial<GameRules> = {}): GameState {
  if (playerIds.length < 2 || playerIds.length > 4) throw new Error('A game needs 2 to 4 players');
  if (new Set(playerIds).size !== playerIds.length) throw new Error('Player names must be unique');

  const deck = shuffle(newDeck(), rng);
  const take = (n: number) => deck.splice(deck.length - n, n);
  const players: PlayerState[] = playerIds.map((id) => ({
    id,
    faceDown: take(HAND_SIZE),
    faceUp: take(HAND_SIZE),
    hand: take(HAND_SIZE),
    hasHadFirstTurn: false,
    strikes: 0,
  }));

  return {
    rules: { ...DEFAULT_RULES, ...rules },
    phase: 'quickdraw',
    players,
    deck,
    pile: [],
    burned: [],
    turn: null,
    sevenActive: false,
    startRank: computeStartRank(players),
    finishOrder: [],
  };
}

/**
 * The lowest rank anyone can see in their own hand or face-up cards.
 * Swaps only move cards between those two places, so this can't change
 * during the quickdraw.
 */
export function computeStartRank(players: readonly PlayerState[]): Rank {
  const held = new Set(players.flatMap((p) => [...p.hand, ...p.faceUp]).map((c) => c.rank));
  return START_ORDER.find((r) => held.has(r)) ?? 3;
}

// ---------------------------------------------------------------------------
// Rules anyone can ask about (the UI and bots will use these)

/** Can a card of this rank go on the pile right now? */
export function canPlayRank(state: GameState, rank: Rank): boolean {
  if (rank === 2 || rank === 10) return true;
  if (state.sevenActive) return rank <= 7;
  const top = state.pile.at(-1);
  return !top || rank >= top.rank;
}

/** Where this player plays from: hand first, then face-up, then face-down. */
export function playSource(player: PlayerState): 'hand' | 'faceUp' | 'faceDown' | null {
  if (player.hand.length > 0) return 'hand';
  if (player.faceUp.length > 0) return 'faceUp';
  if (player.faceDown.length > 0) return 'faceDown';
  return null;
}

/** Does this player have a legal play from the cards they can see? */
export function hasLegalPlay(state: GameState, player: PlayerState): boolean {
  const source = playSource(player);
  if (source === 'hand' || source === 'faceUp') {
    return player[source].some((c) => canPlayRank(state, c.rank));
  }
  return false;
}

/** 2s and 10s are worth saving, so automatic play uses them last. */
function keepValue(rank: Rank): number {
  return rank === 2 || rank === 10 ? 100 + rank : rank;
}

/**
 * The move the server makes for a player who timed out or disconnected:
 * all copies of their lowest legal rank (2s and 10s count as highest),
 * else a pickup. On face-down cards it flips the first one.
 */
export function autoMove(state: GameState, playerId: string): Move {
  const p = state.players.find((q) => q.id === playerId);
  if (!p) throw new Error(`Unknown player "${playerId}"`);
  const source = playSource(p);
  if (source === 'faceDown') return { type: 'flip', player: playerId, index: 0 };
  const legal = source ? p[source].filter((c) => canPlayRank(state, c.rank)) : [];
  if (legal.length === 0) return { type: 'pickup', player: playerId };
  const lowest = legal.reduce((a, b) => (keepValue(b.rank) < keepValue(a.rank) ? b : a));
  const cards = legal.filter((c) => c.rank === lowest.rank).map(cardId);
  return { type: 'play', player: playerId, cards };
}

/**
 * The quickdraw move the server makes if nobody plays in time: the first
 * player in seat order who holds the start rank plays one of those cards,
 * from hand if possible, refilling face-up with their first hand cards.
 */
export function autoQuickdrawMove(state: GameState): Move {
  for (const p of state.players) {
    const fromHand = p.hand.find((c) => c.rank === state.startRank);
    if (fromHand) return { type: 'play', player: p.id, cards: [cardId(fromHand)] };
    const fromFaceUp = p.faceUp.find((c) => c.rank === state.startRank);
    if (fromFaceUp) {
      const needed = Math.min(HAND_SIZE - (p.faceUp.length - 1), p.hand.length);
      const refill = p.hand.slice(0, needed).map(cardId);
      return { type: 'play', player: p.id, cards: [cardId(fromFaceUp)], refill };
    }
  }
  throw new Error('Nobody holds the start rank');
}

// ---------------------------------------------------------------------------
// Applying moves

/** The engine's private working copy: a game state plus the events so far. */
type Draft = GameState & { events: GameEvent[] };

export function applyMove(state: GameState, move: Move): MoveResult {
  if (state.phase === 'finished') return { ok: false, error: 'The game is over' };
  const s: Draft = { ...structuredClone(state), events: [] };
  const seat = s.players.findIndex((p) => p.id === move.player);
  if (seat < 0) return { ok: false, error: `Unknown player "${move.player}"` };

  try {
    if (s.finishOrder.includes(move.player)) refuse("You're already out");
    runMove(s, seat, move);
    const { events, ...next } = s;
    return { ok: true, state: next, events };
  } catch (e) {
    if (e instanceof RuleError) return { ok: false, error: e.message };
    throw e; // a real bug, not a bad move
  }
}

/** Apply a move to the private copy. Throws RuleError if it's refused. */
function runMove(s: Draft, seat: number, move: Move): void {
  switch (move.type) {
    case 'swap':
      swap(s, seat, move.handCard, move.faceUpCard);
      break;
    case 'play':
      if (s.phase === 'quickdraw') playQuickdraw(s, seat, move.cards, move.refill ?? []);
      else playCards(s, seat, move.cards, move.refill);
      break;
    case 'flip':
      flip(s, seat, move.index);
      break;
    case 'pickup':
      pickup(s, seat);
      break;
    case 'timeout':
      timeout(s, seat);
      break;
    case 'autoPlay':
      autoPlay(s, seat);
      break;
  }
}

function swap(s: Draft, seat: number, handId: string, faceUpId: string): void {
  const p = s.players[seat]!;
  if (p.hasHadFirstTurn) refuse('Swapping ends after your first turn');
  const h = p.hand.findIndex((c) => cardId(c) === handId);
  const f = p.faceUp.findIndex((c) => cardId(c) === faceUpId);
  if (h < 0) refuse(`${handId} isn't in your hand`);
  if (f < 0) refuse(`${faceUpId} isn't one of your face-up cards`);
  [p.hand[h], p.faceUp[f]] = [p.faceUp[f]!, p.hand[h]!];
  s.events.push({ type: 'swapped', player: p.id, handCard: handId, faceUpCard: faceUpId });
}

function playQuickdraw(s: Draft, seat: number, ids: string[], refill: string[]): void {
  const p = s.players[seat]!;
  checkIds(ids);
  // The start play may mix hand and face-up cards.
  const inHand = (id: string) => p.hand.some((c) => cardId(c) === id);
  const inFaceUp = (id: string) => p.faceUp.some((c) => cardId(c) === id);
  if (!ids.every((id) => inHand(id) || inFaceUp(id))) refuse("You don't have all of those cards");
  const fromHand = ids.filter(inHand).length;
  const cards = ids.map((id) => take(inHand(id) ? p.hand : p.faceUp, [id])[0]!);
  if (cards.some((c) => c.rank !== s.startRank)) {
    refuse(`The quickdraw is won by playing a ${rankName(s.startRank)}`);
  }

  // Face-up slots must be full again before drawing.
  const needed = Math.min(HAND_SIZE - p.faceUp.length, p.hand.length);
  if (refill.length !== needed) {
    refuse(needed === 0 ? 'No refill is needed' : `Choose ${needed} hand card(s) to refill your face-up cards`);
  }
  if (refill.length > 0) checkIds(refill);
  if (!refill.every((id) => p.hand.some((c) => cardId(c) === id))) refuse('Refill cards must come from your hand');
  p.faceUp.push(...take(p.hand, refill));

  s.phase = 'playing';
  p.strikes = 0;
  const from = fromHand === ids.length ? 'hand' : fromHand === 0 ? 'faceUp' : 'handAndFaceUp';
  s.events.push({ type: 'played', player: p.id, cards: ids, from });
  if (refill.length > 0) s.events.push({ type: 'refilled', player: p.id, cards: refill });
  resolvePlay(s, seat, cards);
}

function playCards(s: Draft, seat: number, ids: string[], refill?: string[]): void {
  requireTurn(s, seat);
  if (refill?.length) refuse('Refills only happen in the quickdraw');
  const p = s.players[seat]!;
  checkIds(ids);
  const source = playSource(p);
  if (source === 'faceDown') refuse('Flip one of your face-down cards');
  if (source === null) refuse('You have no cards to play');
  const from = p[source];
  if (!ids.every((id) => from.some((c) => cardId(c) === id))) {
    refuse(source === 'hand' ? 'Play from your hand first' : "You don't have all of those cards");
  }
  const rank = from.find((c) => cardId(c) === ids[0])!.rank;
  if (!ids.every((id) => from.find((c) => cardId(c) === id)!.rank === rank)) {
    refuse('Cards played together must be the same rank');
  }
  if (!canPlayRank(s, rank)) {
    refuse(s.sevenActive ? 'You must play a 7 or lower' : "That doesn't beat the top card");
  }
  p.strikes = 0;
  s.events.push({ type: 'played', player: p.id, cards: ids, from: source });
  resolvePlay(s, seat, take(from, ids));
}

function flip(s: Draft, seat: number, index: number): void {
  requireTurn(s, seat);
  const p = s.players[seat]!;
  if (playSource(p) !== 'faceDown') refuse('Play your hand and face-up cards first');
  if (!Number.isInteger(index) || index < 0 || index >= p.faceDown.length) refuse('No face-down card there');
  const [card] = p.faceDown.splice(index, 1) as [Card];
  p.strikes = 0;
  if (canPlayRank(s, card.rank)) {
    s.events.push({ type: 'played', player: p.id, cards: [cardId(card)], from: 'faceDown' });
    resolvePlay(s, seat, [card]);
  } else {
    s.events.push({ type: 'flipFailed', player: p.id, card: cardId(card) });
    takePile(s, p);
    p.hand.push(card);
    endTurn(s, seat);
  }
}

function pickup(s: Draft, seat: number): void {
  requireTurn(s, seat);
  const p = s.players[seat]!;
  if (playSource(p) === 'faceDown') refuse('Flip one of your face-down cards');
  if (hasLegalPlay(s, p)) refuse('You can play, so you must play');
  p.strikes = 0;
  takePile(s, p);
  endTurn(s, seat);
}

/** Play for a disconnected player. No strike, and their strike count is kept. */
function autoPlay(s: Draft, seat: number): void {
  requireTurn(s, seat);
  const p = s.players[seat]!;
  const strikes = p.strikes;
  s.events.push({ type: 'autoPlayed', player: p.id });
  runMove(s, seat, autoMove(s, p.id));
  p.strikes = strikes;
}

/** The turn timer ran out: add a strike and apply the room's timeout penalty. */
function timeout(s: Draft, seat: number): void {
  requireTurn(s, seat);
  const p = s.players[seat]!;
  const strikes = p.strikes + 1;
  s.events.push({ type: 'timedOut', player: p.id, strikes });
  if (s.rules.timeoutPenalty === 'autoPlay') {
    runMove(s, seat, autoMove(s, p.id));
  } else {
    strikePenalty(s, seat, strikes);
  }
  p.strikes = strikes;
}

function strikePenalty(s: Draft, seat: number, strikes: number): void {
  const p = s.players[seat]!;
  const couldPlay = playSource(p) === 'faceDown' || hasLegalPlay(s, p);
  if (couldPlay && strikes === 1 && s.deck.length > 0) {
    p.hand.push(s.deck.pop()!);
    s.events.push({ type: 'drew', player: p.id, count: 1 });
  } else {
    takePile(s, p); // an empty pile means the turn is just skipped
  }
  endTurn(s, seat);
}

// ---------------------------------------------------------------------------
// Shared steps

/** Put cards on the pile, apply burns and 7s, draw up, then decide who's next. */
function resolvePlay(s: Draft, seat: number, cards: Card[]): void {
  const p = s.players[seat]!;
  const rank = cards[0]!.rank;
  s.pile.push(...cards);

  const burn = rank === 10 || topFourMatch(s.pile);
  if (burn) {
    s.burned.push(...s.pile);
    s.pile = [];
    s.events.push({ type: 'burned', player: p.id, reason: rank === 10 ? 'ten' : 'fourOfAKind' });
  }
  s.sevenActive = !burn && rank === 7;
  p.hasHadFirstTurn = true;

  let drawn = 0;
  for (; p.hand.length < HAND_SIZE && s.deck.length > 0; drawn++) p.hand.push(s.deck.pop()!);
  if (drawn > 0) s.events.push({ type: 'drew', player: p.id, count: drawn });

  const wentOut = checkOut(s, seat);
  if (s.phase === 'finished') return;
  if (burn && !wentOut) s.turn = seat; // burner goes again
  else s.turn = nextSeat(s, seat);
}

/** A turn ending without a play: no burn, and any 7 restriction is over. */
function endTurn(s: Draft, seat: number): void {
  s.players[seat]!.hasHadFirstTurn = true;
  s.sevenActive = false;
  s.turn = nextSeat(s, seat);
}

function topFourMatch(pile: Card[]): boolean {
  if (pile.length < 4) return false;
  const top = pile.slice(-4);
  return top.every((c) => c.rank === top[0]!.rank);
}

function takePile(s: Draft, p: PlayerState): void {
  s.events.push(s.pile.length > 0 ? { type: 'pickedUp', player: p.id, count: s.pile.length } : { type: 'skipped', player: p.id });
  p.hand.push(...s.pile);
  s.pile = [];
}

/** If this player has no cards left they're out. Ends the game when one player remains. */
function checkOut(s: Draft, seat: number): boolean {
  const p = s.players[seat]!;
  if (p.hand.length + p.faceUp.length + p.faceDown.length > 0) return false;
  s.finishOrder.push(p.id);
  s.events.push({ type: 'wentOut', player: p.id, place: s.finishOrder.length });
  const left = s.players.filter((q) => !s.finishOrder.includes(q.id));
  if (left.length === 1) {
    s.finishOrder.push(left[0]!.id);
    s.phase = 'finished';
    s.turn = null;
    s.events.push({ type: 'gameOver', finishOrder: [...s.finishOrder] });
  }
  return true;
}

/** The next seat clockwise that is still in the game. */
function nextSeat(s: Draft, from: number): number {
  const n = s.players.length;
  for (let step = 1; step <= n; step++) {
    const i = (from + step) % n;
    if (!s.finishOrder.includes(s.players[i]!.id)) return i;
  }
  return from;
}

function requireTurn(s: Draft, seat: number): void {
  if (s.phase === 'quickdraw') refuse(`Waiting for someone to play a ${rankName(s.startRank)}`);
  if (s.turn !== seat) refuse("It isn't your turn");
}

function checkIds(ids: string[]): void {
  if (ids.length === 0) refuse('Choose at least one card');
  if (new Set(ids).size !== ids.length) refuse('The same card is listed twice');
}

/** Remove the named cards from a list and return them, in the order named. */
function take(from: Card[], ids: string[]): Card[] {
  return ids.map((id) => from.splice(from.findIndex((c) => cardId(c) === id), 1)[0]!);
}

function rankName(rank: Rank): string {
  return ({ 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' } as Partial<Record<Rank, string>>)[rank] ?? String(rank);
}
