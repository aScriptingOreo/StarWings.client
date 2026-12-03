<script>
  import Tag from './Tag.svelte';

  /**
   * One slide of a row of slides (DATABASE > VEHICLES): open, a panel with its title line; shut, a
   * thin rail with the title written down it, like ORG VIEW's intel drawer. `count` rides on the rail.
   */
  let { title, color = 'var(--orange)', open = true, ontoggle, count = null, grow = 1, actions, children } = $props();
</script>

{#if open}
  <section class="slide" style:--accent={color} style:flex-grow={grow}>
    <div class="title">
      <Tag text={title} {color} size={13} />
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
{:else}
  <button class="rail" style:--accent={color} title="Show {title.toLowerCase()}" onclick={ontoggle}>
    <svg viewBox="-6 -7 12 14"><polyline points="-3,-6 3,0 -3,6" /></svg>
    <span class="name">{title}</span>
    {#if count != null}<span class="count">{count}</span>{/if}
  </button>
{/if}

<style>
  .slide {
    flex: 1 1 0;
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
  .rail,
  .rail:active {
    flex: none;
    width: 28px;
    padding: 10px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    background: var(--background);
    border: none;
    border-left: 3px solid var(--accent);
  }
  .rail:hover {
    background: var(--panel);
  }
  .name {
    writing-mode: vertical-rl;
    color: var(--accent);
    font-size: 13px;
    letter-spacing: 2px;
  }
  .count {
    color: var(--white);
    font-size: 12px;
  }
</style>
