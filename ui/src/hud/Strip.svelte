<script>
  import Segments from './Segments.svelte';
  import { level, fixed, GREY } from '../lib/hud.js';

  /** Unlabelled bar sized to sit under a badge, with the value beneath it. */
  let { value, width = 38 } = $props();
</script>

<div class="strip" style:width="{width}px">
  <Segments {value} {width} height={7} />
  <span style:color={value == null ? GREY : level(value)}>{fixed(value)}</span>
</div>

<style>
  .strip {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-top: 1px;
  }
  span {
    font-size: 11px;
    line-height: 1.1;
  }
</style>
