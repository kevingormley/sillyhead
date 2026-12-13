<!-- An opponent at the top of the table: name, badges, table cards and hand size. -->
<script lang="ts">
  import { app } from '../app.svelte.ts';
  import type { SeatView } from '../protocol.ts';
  import Card from './Card.svelte';

  let { seat, secondsLeft }: { seat: SeatView; secondsLeft: number | null } = $props();

  const player = $derived(app.room?.players.find((p) => p.id === seat.id));
  const game = $derived(app.game!);
  const isTurn = $derived(game.turn === seat.id);
  const place = $derived(game.finishOrder.indexOf(seat.id) + 1);
  const slots = $derived(Math.max(seat.faceUp.length, seat.faceDownCount));
</script>

<div class="seat" class:turn={isTurn} class:out={seat.out}>
  <div class="name">
    <span>{player?.nickname ?? '?'}</span>
    {#if isTurn && secondsLeft !== null}<span class="timer">{secondsLeft}s</span>{/if}
  </div>
  <div class="tags">
    {#if player?.left}<span>left</span>
    {:else if player && !player.connected}<span>offline</span>
    {:else if player?.away}<span>away</span>{/if}
    {#if seat.strikes > 0}<span>{seat.strikes} strike{seat.strikes > 1 ? 's' : ''}</span>{/if}
    {#if game.phase !== 'finished' && seat.canSwap}<span>swapping</span>{/if}
  </div>
  {#if seat.out}
    <p class="placed">Out · {place}{['th', 'st', 'nd', 'rd'][place] ?? 'th'}</p>
  {:else}
    <div class="table">
      {#each { length: slots }, i (i)}
        <div class="slot">
          {#if i < seat.faceDownCount}<Card size="small" />{/if}
          {#if seat.faceUp[i]}<div class="up"><Card card={seat.faceUp[i]} size="small" /></div>{/if}
        </div>
      {/each}
    </div>
    <p class="hand">{seat.handCount} in hand</p>
  {/if}
</div>

<style>
  .seat {
    flex: 1;
    min-width: 0;
    background: var(--panel);
    border-radius: 12px;
    padding: 0.45rem 0.4rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    border: 2px solid transparent;
  }
  .turn {
    border-color: var(--accent);
  }
  .out {
    opacity: 0.7;
  }
  .name {
    display: flex;
    gap: 0.4rem;
    font-weight: 700;
    max-width: 100%;
  }
  .name span:first-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .timer {
    color: var(--accent);
    font-variant-numeric: tabular-nums;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.25rem;
    min-height: 1.1em;
    font-size: 0.72em;
  }
  .tags span {
    background: #fff2;
    border-radius: 5px;
    padding: 0 0.35em;
  }
  .table {
    display: flex;
    gap: 3px;
    min-height: calc(var(--card-w-small) * 1.4 + 6px);
  }
  .slot {
    position: relative;
    width: var(--card-w-small);
  }
  .up {
    position: absolute;
    top: 6px;
    left: 0;
  }
  p {
    margin: 0;
    font-size: 0.8em;
  }
  .placed {
    padding: 1rem 0;
  }
</style>
