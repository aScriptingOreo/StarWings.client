<script>
  import Notice from '../hud/Notice.svelte';
  import Panel from '../hud/Panel.svelte';
  import Tag from '../hud/Tag.svelte';
  import { even, split } from '../lib/gilly.js';
  import { gilly } from '../lib/gilly.svelte.js';

  /** What the run made and who gets what (OPS > GILLY HELPER), until NEW RUN. */
  let { background, mode } = $props();
  const money = (sum) => sum.toLocaleString('en-US');
  let run = $derived(gilly.run);
  let sums = $derived(run && split(run));
</script>

{#if run}
  <div class="gilly">
    <Panel accent="var(--green)" {background}>
      <div class="row"><Tag text="GILLY HELPER" color="var(--green)" size={13} /><b class="total">{money(sums.total)}</b></div>
      {#each sums.shares as [id, sum] (id)}
        <div class="row"><span class="name">{run.crew[id].name}</span><span class:paid={Number(run.crew[id].paid) > 0 && run.crew[id].paid >= sum && id !== run.pilot}>{money(sum)}</span></div>
      {/each}
      <div class="row dim"><span>{sums.done} DONE{even(run) ? '' : ' · BY PARTS'}</span>{#if sums.open}<span class="warn">{sums.open} WITHOUT AN AMOUNT</span>{/if}</div>
    </Panel>
  </div>
{:else if mode === 'layout'}
  <Notice text="YOUR GILLY RUN'S SPLIT SHOWS HERE" color="var(--grey)" {background} />
{/if}

<style>
  .gilly {
    width: max-content;
    min-width: 220px;
    max-width: 320px;
  }
  .row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 14px;
    color: var(--white);
    font-size: 15px;
    font-variant-numeric: tabular-nums;
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .total {
    font-size: 20px;
  }
  .total,
  .paid {
    color: var(--green);
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
  .warn {
    color: var(--amber);
  }
</style>
