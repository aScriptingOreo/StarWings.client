<script>
  import Hint from './Hint.svelte';
  import Rail from './Rail.svelte';
  import Tag from './Tag.svelte';

  /**
   * One slide of a row of slides (DATABASE > VEHICLES): open, a panel with its title line; shut, a
   * rail with its title (hud/Rail.svelte). `count` rides on the rail. `grow`: its share of the width;
   * `width` tells how much that came to, for the dividers between slides.
   */
  let { title, color = 'var(--orange)', open = true, ontoggle, count = null, grow = 1, width = $bindable(0), hint, actions, children } = $props();
</script>

{#if open}
  <!-- The outer box has no padding, so widths follow the shares exactly. -->
  <div class="share" style:flex-grow={grow} bind:clientWidth={width}>
  <section class="slide" style:--accent={color}>
    <div class="title">
      <Tag text={title} {color} size={13} />
      {#if hint}<Hint text={hint} />{/if}
      <span class="line"></span>
      {#if actions}{@render actions()}{/if}
      {#if ontoggle}
        <button class="chevron" title="Fold {title.toLowerCase()}" onclick={ontoggle}>
          <svg viewBox="-6 -7 12 14"><polyline points="3,-6 -3,0 3,6" /></svg>
        </button>
      {/if}
    </div>
    <div class="body">{@render children()}</div>
  </section>
  </div>
{:else}
  <Rail {title} {color} {count} onclick={ontoggle} />
{/if}

<style>
  .share {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
  }
  .slide {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--line);
    border-left: 3px solid var(--accent);
    padding: 5px 8px;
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
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  svg {
    width: 12px;
    height: 14px;
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
  }
  .chevron,
  .chevron:active {
    padding: 2px 5px;
    border: none;
    background: transparent;
  }
  .chevron:hover {
    background: color-mix(in srgb, var(--accent) 25%, transparent);
  }
</style>
