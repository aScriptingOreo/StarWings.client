<script>
  import { untrack } from 'svelte';
  import Grip from './Grip.svelte';
  import { remembered, remember } from '../lib/store.svelte.js';

  /**
   * Two panes with a divider to drag between them. One has a size of its own (`first`, or `second` with
   * `end`), remembered under `id`; the other gets the rest. `min` and `rest`: the least each keeps.
   * `flat`: one above the other. Under `stack` px wide they go one above the other, without a divider.
   */
  let { id, start, min = 160, rest = 240, stack = min + rest, end = false, flat = false, first, second } = $props();

  const key = `split:${untrack(() => id)}`;
  let size = $state(remembered(key, untrack(() => start)));
  $effect(() => remember(key, size));
  let width = $state(0);
  let height = $state(0);
  let room = $derived(flat ? height : width);
  let stacked = $derived(!flat && width > 0 && width < stack);
  // What is saved may not fit a smaller window: it is cut down only on screen.
  const fit = (px) => Math.max(min, Math.min(px, (room || Infinity) - rest - 14));
  let sized = $derived(stacked ? null : `0 0 ${fit(size)}px`);
</script>

<div class="split" class:flat class:stacked bind:clientWidth={width} bind:clientHeight={height}>
  <div class="pane" style:flex={end ? null : sized}>{@render first()}</div>
  {#if !stacked}
    <Grip {flat} back={end} size={() => fit(size)} onsize={(px) => (size = Math.round(fit(px)))} onreset={() => (size = start)} />
  {/if}
  <div class="pane" style:flex={end ? sized : null}>{@render second()}</div>
</div>

<style>
  .split {
    display: flex;
    min-width: 0;
  }
  .flat,
  .stacked {
    flex-direction: column;
  }
  .flat {
    height: 100%;
    min-height: 0;
  }
  .stacked {
    gap: 6px;
  }
  .pane {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
  }
  .stacked .pane {
    flex: none;
  }
  .flat .pane {
    overflow-y: auto;
  }
</style>
