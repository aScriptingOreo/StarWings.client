<script>
  import { pingColor } from '../lib/hud.js';

  /** Shard ping under a pilot's health: the round trip to the cloud region their shard runs in. */
  let { ms } = $props();
</script>

<span
  class="ping"
  style:color={pingColor(ms)}
  title="Shard ping: round trip to the shard's cloud region, measured by StarWing every 30 s"
>{ms}<small>MS</small></span>

<style>
  .ping {
    font-size: 11px;
    line-height: 1.1;
    white-space: nowrap;
  }
  small {
    font-size: 9px;
    margin-left: 1px;
    color: var(--orange);
  }
</style>
