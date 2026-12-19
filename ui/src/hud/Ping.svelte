<script>
  import { pingColor } from '../lib/hud.js';

  /** Ping under a pilot's health: their round trip to the game server. */
  let { ms } = $props();
</script>

<span
  class="ping"
  style:color={pingColor(ms)}
  title="Ping to the game server"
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
