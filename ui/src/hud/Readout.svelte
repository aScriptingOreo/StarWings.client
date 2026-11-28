<script>
  /** Label and value sharing a baseline; `caution` turns the value red. */
  let { label, value, caution = false, color } = $props();
</script>

<span class="readout">
  <span class="label">{label}</span>
  <span class="value" style:color={color ?? (caution ? 'var(--red)' : 'var(--white)')}>{value}</span>
</span>

<style>
  .readout {
    display: inline-flex;
    align-items: baseline;
    gap: 3px;
    white-space: nowrap;
  }
  .label {
    font-size: 11px;
  }
  .value {
    font-size: 14px;
  }
</style>
