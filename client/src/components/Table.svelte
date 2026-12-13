<!--
  The game table, laid out for a phone held upright: opponents along the top,
  the deck and pile in the middle, your table cards and hand at the bottom,
  and the buttons under your thumb.
-->
<script lang="ts">
  import { app } from '../app.svelte.ts';
  import { rankOf, sortCards } from '../cards.ts';
  import {
    canPlay,
    canSwap,
    mySeat,
    playMessage,
    prune,
    refillChoices,
    refillCount,
    swapMessage,
    toggle,
  } from '../selection.ts';
  import Card from './Card.svelte';
  import Results from './Results.svelte';
  import Seat from './Seat.svelte';

  const game = $derived(app.game!);
  const me = $derived(mySeat(game));

  /** Everyone else, starting with the player after you, so play goes left to right. */
  const opponents = $derived.by(() => {
    const i = game.seats.findIndex((s) => s.id === game.you);
    return [...game.seats.slice(i + 1), ...game.seats.slice(0, i)];
  });

  // What you've tapped. Pruned against each new snapshot, so cards you've
  // played or can no longer use drop out by themselves.
  let picked = $state<string[]>([]);
  const selected = $derived(prune(game, picked));

  // Quickdraw refill: after pressing Play with face-up 3s, choose which hand
  // cards go up to fill the gaps.
  let refilling = $state<string[] | null>(null);
  let refill = $state<string[]>([]);
  const refillNeeded = $derived(refilling ? refillCount(game, refilling) : 0);

  // A ticking clock for the countdowns.
  let now = $state(performance.now());
  $effect(() => {
    const timer = setInterval(() => (now = performance.now()), 250);
    return () => clearInterval(timer);
  });
  const secondsLeft = $derived(app.deadline === null ? null : Math.max(0, Math.ceil((app.deadline - now) / 1000)));

  const hand = $derived(sortCards(game.hand));
  const slots = $derived(Math.max(me?.faceUp.length ?? 0, me?.faceDownCount ?? 0));
  const myTurn = $derived(game.turn === game.you);
  const pileTop = $derived(game.pile.slice(-3));
  const lastLog = $derived(app.log.at(-1) ?? '');
  let showLog = $state(false);

  // Leaving takes two taps: the corner button asks, the action bar confirms.
  let confirmingLeave = $state(false);
  $effect(() => {
    if (game.phase === 'finished') confirmingLeave = false;
  });


  function tap(card: string) {
    if (refilling) {
      if (refill.includes(card)) refill = refill.filter((c) => c !== card);
      else if (refill.length < refillNeeded && refillChoices(game, refilling).includes(card)) refill = [...refill, card];
      return;
    }
    picked = toggle(game, selected, card);
  }

  function play() {
    if (!canPlay(game, selected)) return;
    if (refillCount(game, selected) > 0) {
      refilling = selected;
      refill = [];
      return;
    }
    if (app.send(playMessage(selected))) picked = [];
  }

  function confirmRefill() {
    if (!refilling || refill.length !== refillNeeded) return;
    if (app.send(playMessage(refilling, refill))) picked = [];
    refilling = null;
    refill = [];
  }

  function swap() {
    const message = swapMessage(game, selected);
    if (message && app.send(message)) picked = [];
  }

  function flip(index: number) {
    app.send({ type: 'flip', index });
  }

  // Cancel a half-done refill if the quickdraw ends without us.
  $effect(() => {
    if (game.phase !== 'quickdraw') refilling = null;
  });

  const status = $derived.by(() => {
    if (game.phase === 'quickdraw') return `Quickdraw! First to play a ${game.startRank} goes first`;
    if (game.phase === 'finished') return 'Game over';
    if (me?.out) return "You're out. Watch the rest play";
    if (myTurn) return game.sevenActive ? 'Your turn: 7 or lower' : 'Your turn';
    const who = app.nameOf(game.turn ?? '');
    return game.sevenActive ? `${who}'s turn: 7 or lower` : `${who}'s turn`;
  });

  const help = $derived.by(() => {
    if (refilling) return `Pick ${refillNeeded} hand card${refillNeeded > 1 ? 's' : ''} to put face up`;
    if (game.hints.canFlip) return 'Tap a face-down card to flip it';
    if (game.hints.canPickUp) return "Nothing you can play. Pick up the pile";
    if (game.phase === 'quickdraw' && game.hints.playable.length) return `Tap your ${game.startRank}s and press Play`;
    if (game.hints.canSwap) return 'Tap a hand card and a face-up card to swap them';
    if (myTurn && game.hints.playable.length) return 'Tap cards of one rank, then Play';
    return '';
  });
</script>

<div class="table" class:my-turn={myTurn}>
  <section class="opponents">
    {#each opponents as seat (seat.id)}
      <Seat {seat} {secondsLeft} />
    {/each}
  </section>

  <section class="middle">
    {#if game.phase !== 'finished'}
      <button class="quit" onclick={() => (confirmingLeave = true)} disabled={confirmingLeave}>Leave</button>
    {/if}
    <p class="status">
      {status}
      {#if (myTurn || game.phase === 'quickdraw') && secondsLeft !== null}<span class="timer">{secondsLeft}s</span>{/if}
    </p>

    <div class="piles">
      <div class="stack">
        {#if game.deckCount > 0}<Card label="deck" />{:else}<div class="empty">Deck empty</div>{/if}
        <span class="muted">{game.deckCount} left</span>
      </div>
      <div class="stack pile" aria-label="Pile, top card last">
        <div class="fan">
          {#each pileTop as card, i (card)}
            <div class="fanned" style:--i={i - pileTop.length + 1}><Card {card} /></div>
          {:else}
            <div class="empty">Pile empty</div>
          {/each}
        </div>
        <span class="muted">{game.pile.length} in pile{game.burnedCount ? ` · ${game.burnedCount} burned` : ''}</span>
      </div>
    </div>

    <button class="log" onclick={() => (showLog = !showLog)} aria-expanded={showLog}>
      {#if showLog}
        {#each app.log.slice(-12) as line, i (i)}<span>{line}</span>{/each}
      {:else}
        <span>{lastLog || ' '}</span>
      {/if}
    </button>
  </section>

  <section class="mine">
    {#if me && !me.out}
      <div class="my-table">
        {#each { length: slots }, i (i)}
          {@const up = me.faceUp[i]}
          <div class="slot">
            {#if i < me.faceDownCount}
              <Card
                live={game.hints.canFlip}
                label="face-down card {i + 1}"
                onclick={game.hints.canFlip ? () => flip(i) : undefined}
              />
            {/if}
            {#if up}
              <div class="up">
                <Card
                  card={up}
                  live={!refilling && game.hints.playable.includes(up)}
                  selected={selected.includes(up) || refilling?.includes(up)}
                  onclick={() => tap(up)}
                />
              </div>
            {/if}
          </div>
        {/each}
      </div>

      <div class="hand" style:--n={Math.max(hand.length, 2)}>
        {#each hand as card (card)}
          {@const choosing = refilling !== null}
          <Card
            {card}
            live={choosing ? refillChoices(game, refilling ?? []).includes(card) : game.hints.playable.includes(card)}
            selected={choosing ? refill.includes(card) || (refilling?.includes(card) ?? false) : selected.includes(card)}
            onclick={() => tap(card)}
          />
        {:else}
          <p class="muted">{me.faceUp.length ? 'Hand empty: play your face-up cards' : 'Hand empty'}</p>
        {/each}
      </div>
    {/if}

    <p class="help">
      {confirmingLeave ? 'Leave for good? The server plays your cards until the game ends.' : help}
    </p>

    <div class="actions">
      {#if confirmingLeave}
        <button class="btn" onclick={() => (confirmingLeave = false)}>Stay</button>
        <button class="btn danger" onclick={() => app.leave()}>Leave game</button>
      {:else if refilling}
        <button class="btn" onclick={() => (refilling = null)}>Cancel</button>
        <button class="btn primary" disabled={refill.length !== refillNeeded} onclick={confirmRefill}>
          Play {refilling.length} &amp; refill
        </button>
      {:else}
        {#if game.hints.canSwap}
          <button class="btn" disabled={!canSwap(game, selected)} onclick={swap}>Swap</button>
        {/if}
        {#if game.hints.canPickUp}
          <button class="btn primary" onclick={() => app.send({ type: 'pickup' })}>Pick up pile</button>
        {:else if game.hints.playable.length > 0}
          <button class="btn primary" disabled={!canPlay(game, selected)} onclick={play}>
            {canPlay(game, selected)
              ? `Play ${selected.length > 1 ? selected.length + ' × ' : ''}${rankOf(selected[0]!)}`
              : 'Play'}
          </button>
        {/if}
      {/if}
    </div>
  </section>

  {#if game.phase === 'finished'}
    <Results />
  {/if}
</div>

<style>
  .table {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    padding: 0.5rem 0.5rem calc(0.5rem + env(safe-area-inset-bottom));
    gap: 0.5rem;
  }
  .opponents {
    display: flex;
    gap: 0.4rem;
  }
  .middle {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.7rem;
  }
  .quit {
    position: absolute;
    top: 0;
    right: 0;
    background: none;
    border: 1px solid #fff4;
    border-radius: 8px;
    padding: 0.3em 0.7em;
    color: var(--muted);
    font: inherit;
    font-size: 0.8em;
    cursor: pointer;
  }
  .quit:disabled {
    opacity: 0.4;
  }
  .status {
    margin: 0;
    font-weight: 700;
    font-size: 1.1rem;
    text-align: center;
  }
  .my-turn .status {
    color: var(--accent);
  }
  .timer {
    margin-left: 0.4rem;
    font-variant-numeric: tabular-nums;
    color: var(--accent);
  }
  .piles {
    display: flex;
    gap: 2.2rem;
    align-items: flex-end;
  }
  .stack {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.8em;
  }
  .fan {
    position: relative;
    width: calc(var(--card-w) * 1.6);
    height: calc(var(--card-w) * 1.4);
    display: flex;
    justify-content: center;
  }
  .fanned {
    position: absolute;
    left: calc(var(--card-w) * 0.3);
    transform: translateX(calc(var(--i) * var(--card-w) * 0.3)) rotate(calc(var(--i) * -4deg));
  }
  .empty {
    width: var(--card-w);
    aspect-ratio: 5 / 7;
    border: 2px dashed #fff4;
    border-radius: 8px;
    display: grid;
    place-items: center;
    text-align: center;
    font-size: 0.7em;
    color: var(--muted);
  }
  .log {
    background: none;
    border: 0;
    padding: 0.2rem 0.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15rem;
    font-size: 0.85em;
    color: var(--muted);
    min-height: 1.6em;
    cursor: pointer;
  }
  .mine {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
  }
  .my-table {
    display: flex;
    gap: 0.5rem;
    min-height: calc(var(--card-w) * 1.4 + 10px);
  }
  .slot {
    position: relative;
    width: var(--card-w);
  }
  .up {
    position: absolute;
    top: 10px;
    left: 0;
  }
  .hand {
    display: flex;
    max-width: 100%;
    overflow-x: auto;
    padding: calc(var(--card-w) * 0.3) 0.5rem 0.25rem;
    min-height: calc(var(--card-w) * 1.7);
    scrollbar-width: none;
  }
  /* Squeeze the cards together so the whole hand fits the screen width,
     but never so tight that the rank in the corner is hidden: past that,
     the hand scrolls sideways. */
  .hand > :global(.card + .card) {
    margin-left: max(
      calc(var(--card-w) * -0.7),
      min(calc(var(--card-w) * 0.08), calc((min(100vw, 520px) - 2rem - var(--card-w)) / (var(--n) - 1) - var(--card-w)))
    );
  }
  .hand p {
    margin: auto;
  }
  .help {
    margin: 0;
    min-height: 1.3em;
    font-size: 0.85em;
    color: var(--muted);
    text-align: center;
  }
  .actions {
    display: flex;
    gap: 0.6rem;
    width: 100%;
    min-height: 3rem;
  }
  .actions .btn {
    flex: 1;
    font-size: 1.05rem;
  }
</style>
