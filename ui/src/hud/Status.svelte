<script>
  import { typed } from '../lib/move.js';
  /** Status lamp: a dot plus a short uppercase state. */
  let { label, value, color = 'var(--white)', children } = $props();
</script>

<div class="status" data-typed in:typed|global out:typed|global>
  <span class="dot" style:background={color}></span>
  <span class="label">{label}</span>
  <span class="value" style:color>{value}</span>
  {#if children}{@render children()}{/if}
</div>

<style>
  .status {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 22px;
    min-width: 0;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
  .value {
    font-size: 15px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
