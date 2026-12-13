// Per-game rule settings.
//
// Every house rule that could reasonably differ between groups goes here,
// with its default. The engine reads these from state.rules and never
// hard-codes a choice, so a room-settings screen only has to fill in this
// object when a room is created.
//
// Candidates for later: when swapping ends (each player's first turn, the
// second player's move, or as soon as the quickdraw is won).

export interface GameRules {
  /**
   * What happens when a player's turn timer runs out. Either way it counts
   * as a strike, and strikes reset when the player takes a turn themselves.
   *
   * autoPlay: the server plays for them, as for a disconnected player: their
   *           lowest legal card, or a pickup if nothing is legal. A timeout
   *           can never be used as a tactic.
   * strikes:  strike 1 draws one card from the deck, strike 2 or more picks up
   *           the pile. A player who couldn't play at all picks up the pile on
   *           any strike, so waiting out the clock never beats a pickup.
   */
  timeoutPenalty: 'autoPlay' | 'strikes';
}

export const DEFAULT_RULES: GameRules = {
  timeoutPenalty: 'autoPlay',
};
