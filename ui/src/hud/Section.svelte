<script>
  import Panel from './Panel.svelte';
  import Tag from './Tag.svelte';

  /** Titled panel for the main window; `actions` sits at the right end of the title line. */
  let { title, accent = 'var(--orange)', actions, children } = $props();
</script>

<div class="section">
  <Panel {accent}>
    <div class="title" style:--accent={accent}>
      <Tag text={title} color={accent} size={13} />
      <span class="line"></span>
      {#if actions}{@render actions()}{/if}
    </div>
    {@render children()}
  </Panel>
</div>

<style>
  .section {
    margin-bottom: 3px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 5px;
  }
  .line {
    flex: 1;
    height: 1px;
    background: color-mix(in srgb, var(--accent) 40%, transparent);
  }
</style>
