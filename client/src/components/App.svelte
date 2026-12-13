<!-- Chooses the screen from the app state, plus the banners shown on every screen. -->
<script lang="ts">
  import { app } from '../app.svelte.ts';
  import Home from './Home.svelte';
  import Lobby from './Lobby.svelte';
  import Table from './Table.svelte';

  // Show "Your turn" in the browser tab, for anyone playing on a laptop
  // with the game in a background tab.
  $effect(() => {
    document.title = app.game && app.game.turn === app.you && app.room?.status === 'playing' ? '● Your turn · Sillyhead' : 'Sillyhead';
  });
</script>

{#if app.status === 'incompatible'}
  <p class="banner">This server runs a different version of the game. Reload the page to update.</p>
{:else if app.status === 'connecting' && (app.room || app.resuming)}
  <p class="banner">Reconnecting…</p>
{/if}

{#if app.room && app.game && (app.room.status === 'playing' || (app.room.status === 'finished' && !app.showLobby))}
  <Table />
{:else if app.room}
  <Lobby />
{:else if app.resuming}
  <p class="center muted">Rejoining your game…</p>
{:else}
  <Home />
{/if}

{#if app.notice}
  <div class="notice" role="status">{app.notice}</div>
{/if}

<style>
  .banner {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    margin: 0;
    padding: calc(env(safe-area-inset-top) + 0.4em) 1em 0.4em;
    background: #b5651d;
    text-align: center;
    font-size: 0.9em;
    z-index: 10;
  }
  .center {
    text-align: center;
    padding-top: 40dvh;
  }
  .notice {
    position: fixed;
    left: 50%;
    bottom: calc(env(safe-area-inset-bottom) + 6.5rem);
    transform: translateX(-50%);
    max-width: 90vw;
    background: #000c;
    padding: 0.6em 1em;
    border-radius: 10px;
    z-index: 10;
    text-align: center;
  }
</style>
