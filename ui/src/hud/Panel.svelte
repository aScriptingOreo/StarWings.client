<script>
  /** Square panel with the 3 px colored accent bar on the left. */
  let { accent, background = 'var(--panel)', slim = false, children } = $props();
</script>

<div class="panel" class:slim style:--accent={accent} style:background>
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
  .slim {
    width: max-content;
    padding: 0 5px 0 2px;
    margin-bottom: 2px;
  }
</style>
