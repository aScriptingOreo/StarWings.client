<script>
  import Tag from './Tag.svelte';

  /**
   * A panel lying over the map: no slab, the picture behind it only dimmed and blurred. Its title line folds it and
   * says by itself what matters (`name`), so a folded one still tells where you are or how many are online.
   */
  let { tag, color = 'var(--orange)', name = '', title = null, open = true, onfold, children } = $props();
</script>

<section class="pane" class:open style:--accent={color}>
  <button class="head" aria-expanded={open} title={title ?? (open ? 'Fold' : 'Unfold')} onclick={onfold}>
    <Tag text={tag} {color} />
    <b>{name}</b>
    <svg class:open viewBox="-6 -7 12 14" aria-hidden="true"><polyline points="-3,-6 3,0 -3,6" /></svg>
  </button>
  {#if open}<div class="body">{@render children()}</div>{/if}
</section>

<style>
  .pane {
    --grey: #a2a2a2; /* the usual one drowns on a bright planet */
    flex: none;
    display: flex;
    flex-direction: column;
    max-width: 250px;
    min-height: 0;
    font-size: 14px;
    background: rgba(255, 153, 0, 0.05);
    backdrop-filter: blur(10px) brightness(0.3);
    pointer-events: auto;
  }
  .open.pane {
    flex: 0 1 auto;
    width: 250px;
  }
  .head,
  .head:is(:hover, :active):not(:disabled) {
    flex: none;
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 26px;
    padding: 3px 8px;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: left;
  }
  .head:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .open .head {
    border-bottom: 1px solid color-mix(in srgb, var(--accent) 55%, transparent);
  }
  b {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 16px;
    line-height: 1.1;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .open b {
    white-space: normal;
  }
  svg {
    flex: none;
    width: 10px;
    height: 12px;
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
  }
  svg.open {
    rotate: 90deg;
  }
  .body {
    min-height: 0;
    padding: 5px 8px 7px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  @media (pointer: coarse) {
    .head {
      min-height: 34px;
    }
  }
</style>
