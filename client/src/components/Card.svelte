<!--
  One playing card. With no `card` it shows the back (face-down cards and
  other players' hands). Becomes a button when it has an onclick.
-->
<script lang="ts">
  import { isRed, longName, rankOf, suitSymbol } from '../cards.ts';

  interface Props {
    card?: string;
    selected?: boolean;
    /** Highlight as something you can tap now. */
    live?: boolean;
    size?: 'small' | 'normal';
    label?: string;
    onclick?: () => void;
  }
  let { card, selected = false, live = false, size = 'normal', label, onclick }: Props = $props();
</script>

{#snippet face()}
  {#if card}
    <span class="corner">{rankOf(card)}<br />{suitSymbol(card)}</span>
    <span class="pip">{suitSymbol(card)}</span>
  {/if}
{/snippet}

{#if onclick}
  <button
    type="button"
    class="card {size}"
    class:back={!card}
    class:red={card && isRed(card)}
    class:selected
    class:live
    aria-pressed={selected}
    aria-label={label ?? (card ? longName(card) : 'face-down card')}
    {onclick}>{@render face()}</button
  >
{:else}
  <div
    class="card {size}"
    class:back={!card}
    class:red={card && isRed(card)}
    role="img"
    aria-label={label ?? (card ? longName(card) : 'face-down card')}
  >
    {@render face()}
  </div>
{/if}

<style>
  .card {
    --w: var(--card-w);
    position: relative;
    flex: none;
    width: var(--w);
    aspect-ratio: 5 / 7;
    border-radius: calc(var(--w) * 0.1);
    background: #fdfdf8;
    color: #1b1b1b;
    border: 1px solid #0003;
    box-shadow: 0 1px 2px #0005;
    padding: 0;
    font: inherit;
    font-weight: 700;
    transition: transform 0.12s ease, box-shadow 0.12s ease;
    -webkit-tap-highlight-color: transparent;
  }
  .small {
    --w: var(--card-w-small);
  }
  .red {
    color: #c62828;
  }
  .back {
    background: repeating-linear-gradient(45deg, #8e2430 0 5px, #a8323f 5px 10px);
    border: calc(var(--w) * 0.06) solid #fdfdf8;
  }
  .corner {
    position: absolute;
    top: 4%;
    left: 8%;
    font-size: calc(var(--w) * 0.26);
    line-height: 1;
    text-align: center;
  }
  .pip {
    position: absolute;
    right: 8%;
    bottom: 4%;
    font-size: calc(var(--w) * 0.45);
    line-height: 1;
  }
  button.card {
    cursor: pointer;
  }
  .live {
    box-shadow: 0 0 0 2px var(--live), 0 1px 2px #0005;
  }
  .selected {
    transform: translateY(-18%);
    box-shadow: 0 0 0 3px var(--accent), 0 4px 8px #0006;
  }
</style>
