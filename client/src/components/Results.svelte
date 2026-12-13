<!-- End of game: the finishing order, and a rematch for the host. -->
<script lang="ts">
  import { app } from '../app.svelte.ts';

  const order = $derived(app.game!.finishOrder);
  const loser = $derived(order.at(-1));
</script>

<div class="backdrop">
  <div class="panel" role="dialog" aria-labelledby="results-title">
    <h2 id="results-title">
      {loser === app.you ? "You're the sillyhead!" : `${app.nameOf(loser ?? '')} is the sillyhead!`}
    </h2>
    <ol>
      {#each order as id, i (id)}
        <li class:loser={id === loser}>
          <span class="place">{i === order.length - 1 ? '💩' : i + 1}</span>
          {app.nameOf(id)}
        </li>
      {/each}
    </ol>
    {#if app.isHost()}
      <button class="btn primary" disabled={(app.room?.players.length ?? 0) < 2} onclick={() => app.startGame()}>
        Deal again
      </button>
    {:else}
      <p class="muted">Waiting for {app.nameOf(app.room?.host ?? '')} to deal again.</p>
    {/if}
    <button class="btn" onclick={() => (app.showLobby = true)}>Room & settings</button>
    <button class="btn" onclick={() => app.leave()}>Leave room</button>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: #0008;
    display: grid;
    place-items: center;
    padding: 1rem;
    z-index: 5;
  }
  .panel {
    background: var(--felt);
    border-radius: 16px;
    padding: 1.5rem;
    width: min(100%, 360px);
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    box-shadow: 0 10px 30px #0008;
  }
  h2 {
    text-align: center;
    margin-bottom: 0.3rem;
  }
  ol {
    list-style: none;
    margin: 0 0 0.5rem;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  li {
    display: flex;
    gap: 0.8rem;
    align-items: center;
    background: var(--panel);
    padding: 0.5rem 0.8rem;
    border-radius: 10px;
  }
  .place {
    width: 1.5em;
    text-align: center;
    font-weight: 800;
  }
  .loser {
    outline: 2px solid var(--danger);
  }
  p {
    margin: 0;
    text-align: center;
  }
</style>
