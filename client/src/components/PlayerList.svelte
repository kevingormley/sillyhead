<!-- The room's players in seat order, with host and connection badges. -->
<script lang="ts">
  import { app } from '../app.svelte.ts';
</script>

<ul>
  {#each app.room!.players as p (p.id)}
    <li class:gone={!p.connected || p.left}>
      <span class="dot" class:on={p.connected && !p.left} aria-hidden="true"></span>
      <span class="name">{p.nickname}{p.id === app.you ? ' (you)' : ''}</span>
      {#if p.id === app.room!.host}<span class="tag">host</span>{/if}
      {#if p.left}<span class="tag">left</span>
      {:else if !p.connected}<span class="tag">offline</span>
      {:else if p.away}<span class="tag">away</span>{/if}
    </li>
  {/each}
</ul>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    background: var(--panel);
    padding: 0.6rem 0.9rem;
    border-radius: 10px;
  }
  .gone .name {
    opacity: 0.6;
  }
  .name {
    flex: 1;
  }
  .dot {
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 50%;
    background: #888;
  }
  .dot.on {
    background: var(--live);
  }
  .tag {
    font-size: 0.8em;
    padding: 0.1em 0.5em;
    border-radius: 6px;
    background: #fff2;
  }
</style>
