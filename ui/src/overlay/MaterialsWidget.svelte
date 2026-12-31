<script>
  import Panel from '../hud/Panel.svelte';
  import Tag from '../hud/Tag.svelte';
  import Notice from '../hud/Notice.svelte';
  import { amount } from '../lib/crafting.js';
  import { queue } from '../lib/queue.svelte.js';

  /** The crafting shopping list (DATABASE > CRAFTING); ticks work while the overlay takes the mouse. */
  let { background, mode } = $props();
  let needs = $derived(queue.needs);
</script>

{#if needs.length}
  <div class="materials">
    <Panel accent="var(--amber)" {background}>
      <Tag text="MATERIALS" color="var(--amber)" size={13} />
      {#each needs as need (need.key)}
        <button class="row" class:got={need.got} disabled={mode !== 'interactive'} onclick={() => queue.tick(need.key)}>
          <span class="box">{need.got ? '■' : '□'}</span>
          <span class="name">{need.text.name}</span>
          <span class="much">{amount(need)}</span>
          <span class="dim">{need.quality ? `Q${need.quality}+` : ''}</span>
        </button>
      {/each}
    </Panel>
  </div>
{:else if mode === 'layout'}
  <Notice text="YOUR CRAFTING SHOPPING LIST SHOWS HERE" color="var(--grey)" {background} />
{/if}

<style>
  .materials {
    width: max-content;
    min-width: 220px;
  }
  .row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    width: 100%;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    font-size: 15px;
    text-align: inherit;
    opacity: 1;
  }
  .box {
    color: var(--amber);
  }
  .name {
    flex: 1;
  }
  .much {
    color: var(--amber);
  }
  .dim,
  .got,
  .got span {
    color: var(--grey);
  }
</style>
