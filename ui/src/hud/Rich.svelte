<script>
  // Game text with its markup coloured (lib/markup.js): `<Rich text={mission.title} />`.
  import { parts } from '../lib/markup.js';
  let { text, upper = false } = $props();
  let pieces = $derived(parts(text));
  const shown = (piece) => (upper ? piece.text.toUpperCase() : piece.text);
</script>

{#each pieces as piece}{#if piece.em == null}{shown(piece)}{:else}<span class="em{piece.em}">{shown(piece)}</span>{/if}{/each}

<style>
  .em0 {
    color: var(--white);
  }
  .em1 {
    color: var(--green);
  }
  .em2 {
    color: var(--amber);
  }
  .em3 {
    color: var(--red);
  }
  .em4 {
    color: var(--cyan);
  }
</style>
