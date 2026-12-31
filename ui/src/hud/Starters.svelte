<script>
  import { show, typed } from '../lib/move.js';
  import { recents } from '../lib/recent.js';

  /**
   * What an empty page shows instead of nothing: what it is for, things to press that show it, and what you
   * looked at last. `examples` and the remembered ones (`id`, lib/recent.js) are `{ label, ... }`, given back to `onpick`.
   */
  let { id, text, examples = [], onpick } = $props();
  let last = $derived(recents(id));
  show();
</script>

<div class="starters">
  <p data-typed in:typed|global>{text}</p>
  {#each [['TRY', examples], ['LAST TIME', last]] as [title, list] (title)}
    {#if list.length}
      <div class="wrap"><span class="label">{title}</span>{#each list as one (one.label)}<button onclick={() => onpick(one)}>{one.label}</button>{/each}</div>
    {/if}
  {/each}
</div>

<style>
  .starters {
    display: grid;
    gap: 10px;
    max-width: 760px;
    margin: 18px 12px;
  }
  p {
    margin: 0;
    font-size: 17px;
    line-height: 1.35;
  }
  .label {
    width: 70px;
  }
</style>
