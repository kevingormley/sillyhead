<!-- Waiting for players: the room code to share, who's here, and settings. -->
<script lang="ts">
  import { app } from '../app.svelte.ts';
  import PlayerList from './PlayerList.svelte';

  const room = $derived(app.room!);
  const host = $derived(app.isHost());
  const link = $derived(`${location.origin}/room/${room.code}`);
  const TURN_CHOICES = [15, 30, 45, 60, 90, 120, 180];

  async function share() {
    const data = { title: 'Sillyhead', text: `Join my Sillyhead room: ${room.code}`, url: link };
    try {
      if (navigator.share) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(link);
        app.say('Link copied');
      }
    } catch {
      // The person closed the share sheet; nothing to do.
    }
  }
</script>

<main>
  <section class="code">
    <p class="muted">{room.public ? 'Public room' : 'Private room'} code</p>
    <p class="letters">{room.code}</p>
    <button class="btn" onclick={share}>Share invite link</button>
  </section>

  <section>
    <h2>Players <span class="muted">({room.players.length}/4)</span></h2>
    <PlayerList />
  </section>

  <section class="settings">
    <h2>Settings</h2>
    <label>
      <span>Time per turn</span>
      {#if host}
        <select
          value={room.settings.turnSeconds}
          onchange={(e) => app.updateSettings({ turnSeconds: Number(e.currentTarget.value) })}
        >
          {#each TURN_CHOICES.includes(room.settings.turnSeconds) ? TURN_CHOICES : [...TURN_CHOICES, room.settings.turnSeconds].sort((a, b) => a - b) as s (s)}
            <option value={s}>{s} seconds</option>
          {/each}
        </select>
      {:else}
        <span>{room.settings.turnSeconds} seconds</span>
      {/if}
    </label>
    <label>
      <span>When time runs out</span>
      {#if host}
        <select
          value={room.settings.rules.timeoutPenalty}
          onchange={(e) =>
            app.updateSettings({
              rules: { ...room.settings.rules, timeoutPenalty: e.currentTarget.value as 'autoPlay' | 'strikes' },
            })}
        >
          <option value="autoPlay">Play the lowest card for them</option>
          <option value="strikes">Strikes: draw a card, then pick up</option>
        </select>
      {:else}
        <span>{room.settings.rules.timeoutPenalty === 'autoPlay' ? 'Lowest card is played' : 'Strikes'}</span>
      {/if}
    </label>
  </section>

  <footer>
    {#if host}
      <button class="btn primary" disabled={room.players.length < 2} onclick={() => app.startGame()}>
        {room.status === 'finished' ? 'Deal again' : 'Start game'}
      </button>
      {#if room.players.length < 2}<p class="muted">Waiting for at least one more player.</p>{/if}
    {:else}
      <p class="muted">Waiting for {app.nameOf(room.host)} to start.</p>
    {/if}
    {#if room.status === 'finished' && app.game}
      <button class="btn" onclick={() => (app.showLobby = false)}>Back to results</button>
    {/if}
    <button class="btn" onclick={() => app.leave()}>Leave room</button>
  </footer>
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding: 1.5rem 1.25rem;
  }
  .code {
    text-align: center;
  }
  .code p {
    margin: 0;
  }
  .letters {
    font-size: 3.2rem;
    font-weight: 800;
    letter-spacing: 0.25em;
    margin: 0.2rem 0 0.8rem !important;
    padding-left: 0.25em;
  }
  h2 {
    font-size: 1.05rem;
    margin-bottom: 0.6rem;
  }
  .settings label {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    margin-bottom: 0.6rem;
  }
  select {
    max-width: 60%;
  }
  footer {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    text-align: center;
  }
  footer p {
    margin: 0;
  }
</style>
