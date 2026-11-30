<script>
  // The "matching" plate between Enter and the results (lib/reveal.svelte.js): the status plate
  // look (app.css `.plate`), wiping in with its stripes drifting, in the space the results take.
  import { dress } from '../lib/fx.js';
  let { text = 'MATCHING', small = '照合中', color = 'var(--amber)', height = 110 } = $props();
</script>

<div class="scan" style:height="{height}px">
  <div class="plate searching" style:--c={color} use:dress={[text, small]}></div>
</div>

<style>
  .scan {
    position: relative;
    margin: 8px 8px 0;
  }
</style>
