<script>
  import { clock } from '../lib/clock.svelte.js';
  import { onServer } from '../lib/hud.js';

  /** Time on their current server, under the ping. */
  let { since } = $props();
  let time = $derived(onServer(since, clock.now));
</script>

{#if time}<span title="On this server since {new Date(since).toLocaleString()}">{time}</span>{/if}

<style>
  span {
    font-size: 11px;
    line-height: 1.1;
    white-space: nowrap;
    color: var(--white);
  }
</style>
