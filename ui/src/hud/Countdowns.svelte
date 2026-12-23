<script>
  import { clock } from '../lib/clock.svelte.js';
  import { remaining } from '../lib/timers.js';
  import { timers } from '../lib/timers.svelte.js';

  /** Your running and finished countdowns; `buttons` adds DISMISS. */
  let { buttons = false } = $props();
</script>

{#each timers.list as { id, name, ends } (id)}
  <div class="row" class:done={ends <= clock.now}>
    <span class="name">{name}</span>
    <span class="left">{remaining(ends, clock.now)}</span>
    {#if buttons}<button onclick={() => timers.drop(id)}>{ends <= clock.now ? 'DISMISS' : 'STOP'}</button>{/if}
  </div>
{/each}

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 2px 0;
    font-size: 15px;
  }
  .name {
    flex: 1;
    color: var(--white);
  }
  .left {
    color: var(--amber);
    font-variant-numeric: tabular-nums;
  }
  .done .left {
    color: var(--green);
  }
</style>
