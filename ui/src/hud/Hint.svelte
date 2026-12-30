<script>
  /** What needs explaining, out of the way: an "i" that says it on hover, focus or click. In the top layer, so no pane cuts it off. */
  let { text } = $props();
  const id = $props.id();
  let tip;
  function show({ currentTarget }) {
    if (tip.matches(':popover-open')) return;
    tip.showPopover();
    const { left, top, bottom } = currentTarget.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(left, innerWidth - tip.offsetWidth - 8))}px`;
    tip.style.top = `${bottom + 6 + tip.offsetHeight > innerHeight ? top - 6 - tip.offsetHeight : bottom + 6}px`;
  }
  const hide = () => tip.matches(':popover-open') && tip.hidePopover();
</script>

<button type="button" class="hint" aria-label="What is this?" aria-describedby={id} onpointerenter={show} onpointerleave={hide} onfocus={show} onblur={hide} onclick={show}>
  <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 3v2M7 6v5" /></svg>
</button>
<div bind:this={tip} {id} class="tip" role="tooltip" popover="manual">{text}</div>

<style>
  /* A slanted tab, like the title tags it stands beside. */
  .hint,
  .hint:hover:not(:disabled),
  .hint:active:not(:disabled) {
    flex: none;
    position: relative;
    isolation: isolate;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 17px;
    padding: 0;
    border: none;
    background: transparent;
    cursor: help;
    vertical-align: middle;
  }
  .hint::before {
    content: '';
    position: absolute;
    inset: 0 2px;
    z-index: -1;
    border: 1px solid rgba(255, 153, 0, 0.45);
    background: rgba(255, 153, 0, 0.14);
    transform: skewX(-23.6deg);
  }
  svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: var(--orange);
    stroke-width: 2;
  }
  .hint:hover::before,
  .hint:focus-visible::before {
    background: var(--orange);
  }
  .hint:hover svg,
  .hint:focus-visible svg {
    stroke: #000;
  }
  /* In a switch's plate (app.css): its right end, across from the breaker. */
  :global(label:has(> input[type='checkbox'])) > .hint.hint {
    align-self: stretch;
    width: 28px;
    height: auto;
  }
  :global(label:has(> input[type='checkbox'])) > .hint::before {
    inset: 1px 1px 1px 0;
    border-width: 0 0 0 1px;
    border-color: var(--edge);
  }
  .tip {
    position: fixed;
    inset: auto;
    margin: 0;
    max-width: min(340px, calc(100vw - 16px));
    padding: 6px 10px;
    font-size: 13px;
    text-transform: none;
    white-space: pre-line;
    color: var(--white);
    background: #000;
    border: 1px solid var(--orange);
    border-left-width: 3px;
    pointer-events: none;
  }
</style>
