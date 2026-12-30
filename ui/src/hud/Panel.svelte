<script>
  /** Square panel with the 3 px colored accent bar on the left, or with `flip` on the right. */
  let { accent, background = 'var(--panel)', slim = false, flip = false, children } = $props();
</script>

<div class="panel" class:slim class:flip style:--accent={accent} style:background>
  {@render children()}
</div>

<style>
  .panel {
    border: 1px solid var(--line);
    border-inline-start: 3px solid var(--accent);
    padding: 5px 8px 5px 8px;
    margin-bottom: 3px;
    min-width: 0;
  }
  .slim {
    width: max-content;
    padding-block: 0;
    padding-inline: 2px 5px;
    margin-bottom: 2px;
  }
  .flip {
    border-left: 1px solid var(--line);
    border-right: 3px solid var(--accent);
  }
  .slim.flip {
    padding: 0 2px 0 5px;
  }
</style>
