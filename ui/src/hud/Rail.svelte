<script>
  /**
   * A pane folded away (VEHICLES' slides, the intel drawer): a rail with its title and, on it, how much
   * is inside. `back`: it opens toward the left. `flat`: it lies along the bottom. `open`: it stays beside its open pane.
   */
  let { title, color = 'var(--orange)', count = null, back = false, flat = false, open = false, onclick } = $props();
  const uid = $props.id();
</script>

<button class="rail" class:flat style:--accent={color} title="{open ? 'Fold' : 'Show'} {title.toLowerCase()}" aria-expanded={open} {onclick}>
  <svg class="arrow" viewBox="-6 -7 12 14" aria-hidden="true" style:rotate={flat ? '-90deg' : back !== open ? '180deg' : null}><polyline points="-3,-6 3,0 -3,6" /></svg>
  <span class="name">{title}</span>
  {#if count != null}<span class="count">{count}</span>{/if}
  <svg class="hatch" aria-hidden="true">
    <defs><pattern id={uid} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="9" fill="currentColor" /></pattern></defs>
    <rect width="100%" height="100%" fill="url(#{uid})" />
  </svg>
</button>

<style>
  .rail,
  .rail:active:not(:disabled),
  .rail:hover:not(:disabled) {
    flex: none;
    width: 32px;
    margin-left: 4px;
    padding: 8px 0 5px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-left: 3px solid var(--accent);
  }
  .rail.flat:not(:disabled) {
    flex-direction: row;
    width: auto;
    height: 28px;
    margin: 4px 0 0;
    padding: 0 5px 0 10px;
  }
  @media (pointer: coarse) {
    .rail.flat:not(:disabled) {
      height: 44px;
    }
  }
  .rail:hover:not(:disabled) {
    border-color: var(--accent);
  }
  .arrow {
    flex: none;
    width: 12px;
    height: 14px;
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
  }
  /* The slanted title tag, standing up. */
  .name {
    writing-mode: vertical-rl;
    padding: 12px 2px;
    background: var(--accent);
    color: #000;
    font-size: 13px;
    line-height: 16px;
    letter-spacing: 2px;
    clip-path: polygon(0 0, 100% 7px, 100% 100%, 0 calc(100% - 7px));
  }
  .flat .name {
    writing-mode: horizontal-tb;
    padding: 0 12px;
    clip-path: polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%);
  }
  .count {
    color: var(--white);
    font-size: 14px;
    line-height: 1;
  }
  .hatch {
    flex: 1;
    width: 20px;
    min-height: 0;
    color: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .flat .hatch {
    width: auto;
    height: 16px;
  }
  .rail:hover .hatch {
    color: color-mix(in srgb, var(--accent) 45%, transparent);
  }
</style>
