<script>
  /** Square panel with the 3 px colored accent bar on the left. */
  let { accent, background = 'var(--panel)', children } = $props();
</script>

<div class="panel" style:--accent={accent} style:background>
  {@render children()}
</div>

<style>
  .panel {
    border: 1px solid var(--line);
    border-left: 3px solid var(--accent);
    padding: 5px 8px 5px 8px;
    margin-bottom: 3px;
    min-width: 0;
  }
</style>
