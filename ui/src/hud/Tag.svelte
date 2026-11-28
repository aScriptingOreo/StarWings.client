<script>
  /** Parallelogram label in the NERV heading style. */
  let { text, color, size = 11 } = $props();
</script>

<span class="tag" style:--c={color} style:font-size="{size}px">{text}</span>

<style>
  .tag {
    display: inline-block;
    flex: none;
    background: var(--c);
    color: #000;
    line-height: 1.2;
    padding: 0 calc(0.45em + 4px);
    clip-path: polygon(0.45em 0, 100% 0, calc(100% - 0.45em) 100%, 0 100%);
    white-space: nowrap;
  }
</style>
