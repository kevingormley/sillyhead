<!-- Pick a nickname, then create a room or join one. -->
<script lang="ts">
  import { app } from '../app.svelte.ts';

  let code = $state(app.linkCode ?? '');
  let joining = $state(app.linkCode !== null);
</script>

<main>
  <header>
    <h1>Sillyhead</h1>
    <p class="muted">Don't be the last one holding cards.</p>
  </header>

  <label>
    <span>Your nickname</span>
    <input bind:value={app.nickname} maxlength="20" autocomplete="nickname" placeholder="e.g. Kev" />
  </label>

  {#if app.linkCode}
    <button class="btn primary big" disabled={app.busy} onclick={() => app.joinRoom(app.linkCode!)}>
      Join room {app.linkCode}
    </button>
  {/if}

  <section>
    <button class="btn" class:primary={!app.linkCode} disabled={app.busy} onclick={() => app.createRoom(false)}>
      New private room
    </button>
    <button class="btn" disabled={app.busy} onclick={() => app.createRoom(true)}>New public room</button>
  </section>

  {#if joining}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        app.joinRoom(code);
      }}
    >
      <input
        bind:value={code}
        maxlength="4"
        placeholder="CODE"
        autocapitalize="characters"
        autocomplete="off"
        spellcheck="false"
        aria-label="Room code"
        class="code"
      />
      <button class="btn" disabled={app.busy}>Join</button>
    </form>
  {:else}
    <button class="btn" onclick={() => (joining = true)}>Join with a code</button>
  {/if}

  <section class="public">
    <div class="row">
      <h2>Public rooms</h2>
      <button class="btn small" onclick={() => app.listRooms()}>Refresh</button>
    </div>
    {#if app.publicRooms.length === 0}
      <p class="muted">None open right now.</p>
    {:else}
      <ul>
        {#each app.publicRooms as room (room.code)}
          <li>
            <span>{room.hostNickname}'s room · {room.playerCount}/4</span>
            <button class="btn small" disabled={app.busy} onclick={() => app.joinRoom(room.code)}>Join</button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 2rem 1.25rem;
  }
  header {
    text-align: center;
    margin-bottom: 1rem;
  }
  h1 {
    font-size: 2.6rem;
    letter-spacing: 0.02em;
  }
  h2 {
    font-size: 1.05rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  section {
    display: flex;
    gap: 0.6rem;
  }
  section > .btn {
    flex: 1;
  }
  .big {
    font-size: 1.15em;
  }
  form {
    display: flex;
    gap: 0.6rem;
  }
  .code {
    flex: 1;
    text-transform: uppercase;
    letter-spacing: 0.3em;
    text-align: center;
    min-width: 0;
  }
  .public {
    flex-direction: column;
    margin-top: 1rem;
  }
  .row,
  li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  li {
    background: var(--panel);
    padding: 0.5rem 0.5rem 0.5rem 0.9rem;
    border-radius: 10px;
  }
  .small {
    padding: 0.4em 0.8em;
    font-size: 0.9em;
  }
</style>
