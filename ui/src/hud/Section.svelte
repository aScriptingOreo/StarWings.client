<script>
  import Hint from './Hint.svelte';
  import Panel from './Panel.svelte';
  import Tag from './Tag.svelte';
  import { typed, unfold } from '../lib/move.js';

  /**
   * Titled panel for the main window; `actions` sits at the right end of the title line.
   * Pass `ontoggle` to get a collapse chevron next to the title; `open` says whether the body shows,
   * and `stats` rides on the title line (visible either way). `hint`: explanations, behind an "i" (hud/Hint.svelte).
   */
  let { title, accent = 'var(--orange)', open = true, ontoggle, hint, stats, actions, children } = $props();
</script>

<div class="section">
  <Panel {accent}>
    <div class="title" class:closed={!open} style:--accent={accent} data-typed in:typed|global>
      <Tag text={title} color={accent} size={13} />
      {#if hint}<Hint text={hint} />{/if}
      {#if ontoggle}
        <button class="chevron" class:open title={open ? 'Collapse' : 'Expand'} onclick={ontoggle}>
          <svg viewBox="-6 -7 12 14"><polyline points="-3,-6 3,0 -3,6" /></svg>
        </button>
      {/if}
      <span class="line"></span>
      {#if stats}<span class="stats">{@render stats()}</span><span class="line short"></span>{/if}
      {#if actions}{@render actions()}{/if}
    </div>
    <!-- The body travels open when its page comes on screen or it unfolds, and shut when it folds
      (out is local, so a page going away never waits for it). -->
    {#if open}<div in:unfold|global out:unfold>{@render children()}</div>{/if}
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
  .title.closed {
    margin-bottom: 0;
  }
  .line {
    flex: 1;
    height: 1px;
    background: color-mix(in srgb, var(--accent) 40%, transparent);
  }
  .line.short {
    flex: 0 0 12px;
  }
  .stats {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    white-space: nowrap;
  }
  .chevron,
  .chevron:active {
    padding: 2px 5px;
    margin-left: -4px;
    border: none;
    background: transparent;
  }
  .chevron:hover {
    background: color-mix(in srgb, var(--accent) 25%, transparent);
  }
  svg {
    display: block;
    width: 12px;
    height: 14px;
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    transition: transform 0.12s;
  }
  .open svg {
    transform: rotate(90deg);
  }
</style>
