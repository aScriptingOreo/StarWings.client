<script>
  import Status from '../hud/Status.svelte';
  import Tag from '../hud/Tag.svelte';
  import Feed from '../hud/Feed.svelte';
  import Chat from '../hud/Chat.svelte';
  import { app, nameOf, setSettings, remembered, remember } from '../lib/store.svelte.js';
  import { commsSource, hostiles as killers } from '../lib/hud.js';

  /**
   * Intel lives in its own column so new events don't shove the wings around: on the right, or
   * under the wings (`settings.intelBottom`, App.svelte stacks the page), feed and chat side by side.
   */
  let view = $derived(app.view);
  let open = $derived(view.settings.intelOpen);
  let bottom = $derived(view.settings.intelBottom);
  let feed = $derived(view.wing?.feed ?? []);
  let entries = $derived(
    feed.slice(-15).reverse().map((entry) => ({ name: nameOf(view.wing, entry.memberId), event: entry.event })),
  );
  let hostiles = $derived(killers(feed));

  let width = $state(remembered('intelWidth', 320));
  $effect(() => remember('intelWidth', width));
  let height = $state(remembered('intelHeight', 220));
  $effect(() => remember('intelHeight', height));
  // The grip sits on the edge facing the page: dragging it toward the page grows the drawer.
  function resize(event) {
    const start = bottom ? event.clientY : event.clientX;
    const from = bottom ? height : width;
    const move = (moved) => {
      const grown = from + start - (bottom ? moved.clientY : moved.clientX);
      if (bottom) height = Math.min(600, Math.max(140, grown));
      else width = Math.min(640, Math.max(220, grown));
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  }
</script>

{#if open}
  <aside class="open" class:bottom style:width={bottom ? null : `${width}px`} style:height={bottom ? `${height}px` : null}>
    <div class="grip" onpointerdown={resize} role="separator" aria-orientation={bottom ? 'horizontal' : 'vertical'}></div>
    <div class="panel">
      <div class="title">
        <Tag text="INTEL" color="var(--red)" size={13} />
        <span class="line"></span>
        <button class="chevron" title="Hide intel" onclick={() => setSettings({ intelOpen: false })}>
          <svg viewBox="-6 -7 12 14" class:down={bottom}><polyline points="-3,-6 3,0 -3,6" /></svg>
        </button>
      </div>
      <div class="body">
      <div class="scroll">
        {#if entries.length}
          <Feed {entries} times bare />
          {#if hostiles.length}
            <div class="hostiles">
              <span class="label">HOSTILES</span>
              {#each hostiles as { who, count } (who)}
                <Tag text="{who.toUpperCase()}{count > 1 ? ` ×${count}` : ''}" color="var(--red)" />
              {/each}
            </div>
          {/if}
        {:else}
          <Status label="EVENTS" value="NONE YET" color="var(--grey)" />
        {/if}
      </div>
      <div class="chat"><Chat wing={commsSource(view)} input max={50} /></div>
      </div>
    </div>
  </aside>
{:else}
  <button class="rail" class:bottom title="Show intel" onclick={() => setSettings({ intelOpen: true })}>
    <svg viewBox="-6 -7 12 14" class:up={bottom}><polyline points="3,-6 -3,0 3,6" /></svg>
    <span class:vertical={!bottom} class="name">INTEL</span>
    {#if feed.length}<span class="count">{feed.length}</span>{/if}
  </button>
{/if}

<style>
  aside {
    position: relative;
    flex: none;
    display: flex;
    min-height: 0;
    padding-left: 4px;
  }
  .grip {
    position: absolute;
    left: -2px;
    top: 0;
    bottom: 0;
    width: 6px;
    cursor: ew-resize;
  }
  aside.bottom {
    padding: 4px 0 0;
  }
  .bottom .grip {
    left: 0;
    right: 0;
    top: -2px;
    bottom: auto;
    width: auto;
    height: 6px;
    cursor: ns-resize;
  }
  .panel {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--line);
    border-left: 3px solid var(--red);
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
    background: rgba(255, 48, 48, 0.4);
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  /* Docked under the wings: feed left, chat right. */
  .bottom .body {
    flex-direction: row;
    gap: 10px;
  }
  .bottom .chat {
    flex: 0 1 45%;
    max-height: none;
    margin-top: 0;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .chat {
    margin-top: 6px;
    max-height: 45%;
    overflow-y: auto;
  }
  .chat :global(.chat) {
    max-width: none;
  }
  .hostiles {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
    margin-top: 4px;
  }
  svg {
    width: 12px;
    height: 14px;
    fill: none;
    stroke: var(--orange);
    stroke-width: 1.5;
  }
  .chevron,
  .chevron:active {
    padding: 2px 5px;
    border: none;
    background: transparent;
  }
  .chevron:hover {
    background: rgba(255, 153, 0, 0.25);
  }
  .rail,
  .rail:active {
    flex: none;
    width: 28px;
    margin-left: 4px;
    padding: 10px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    background: var(--background);
    border: none;
    border-left: 3px solid var(--red);
  }
  .rail.bottom,
  .rail.bottom:active {
    width: auto;
    height: 26px;
    margin: 4px 0 0;
    padding: 0 10px;
    flex-direction: row;
  }
  svg.down {
    rotate: 90deg;
  }
  svg.up {
    rotate: 90deg;
  }
  .rail:hover {
    background: var(--panel);
  }
  .name {
    color: var(--red);
    font-size: 13px;
    letter-spacing: 2px;
  }
  .vertical {
    writing-mode: vertical-rl;
  }
  .count {
    color: var(--white);
    font-size: 12px;
  }
</style>
