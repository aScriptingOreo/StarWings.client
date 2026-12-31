<script>
  /** Slanted tab strip (title bar, TOOLS): `tabs` is `[id, label]` pairs, `tab` the selected id, `onmenu(event, id, label)` a right-click. */
  let { tabs, tab = $bindable(), size = 15, onselect, onmenu } = $props();
</script>

<!-- Slanted edges interlock, so neighbours share a diagonal 2 px apart. -->
<div class="tabs" style:font-size="{size}px">
  {#each tabs as [id, label] (id)}
    <button class="tab" class:selected={tab === id} title={onmenu && !['radio', 'settings'].includes(id) ? 'Right-click: in a window of its own' : null} oncontextmenu={(event) => onmenu?.(event, id, label)} onclick={() => (onselect ? onselect(id) : (tab = id))}>{label}</button>
  {/each}
</div>

<style>
  .tabs {
    display: flex;
    margin-left: 2px;
  }
  @media (max-width: 1180px) {
    .tabs {
      flex-wrap: wrap;
      row-gap: 2px;
    }
  }
  .tab + .tab {
    margin-left: -6px;
  }
  .tab {
    font-size: inherit;
    padding: 1px 18px;
    background: transparent;
    border: none;
    color: var(--amber);
    position: relative;
    isolation: isolate;
  }
  .tab::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    background: var(--orange);
    clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%);
  }
  .tab::after {
    content: '';
    position: absolute;
    inset: 1px 1.4px;
    z-index: -1;
    background: var(--background);
    clip-path: polygon(7.4px 0, 100% 0, calc(100% - 7.4px) 100%, 0 100%);
  }
  .tab:hover::after {
    background: #402600;
  }
  .tab.selected {
    color: #000;
  }
  .tab.selected::after {
    background: var(--orange);
  }
  .tab:hover,
  .tab:active {
    background: transparent;
  }
</style>
