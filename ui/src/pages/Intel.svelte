<script>
  import Status from '../hud/Status.svelte';
  import Tag from '../hud/Tag.svelte';
  import Feed from '../hud/Feed.svelte';
  import Chat from '../hud/Chat.svelte';
  import { app, nameOf, setSettings, recall, keep } from '../lib/store.svelte.js';
  import { commsSource, hostiles as killers } from '../lib/hud.js';

  /** Intel lives in its own right column so new events don't shove the wings around. */
  let view = $derived(app.view);
  let open = $derived(view.settings.intelOpen);
  let feed = $derived(view.wing?.feed ?? []);
  let entries = $derived(
    feed.slice(-15).reverse().map((entry) => ({ name: nameOf(view.wing, entry.memberId), event: entry.event })),
  );
  let hostiles = $derived(killers(feed));

  let width = $state(recall('intelWidth', 320));
  $effect(() => keep('intelWidth', width));
  function resize(event) {
    const start = event.clientX;
    const from = width;
    const move = (moved) => (width = Math.min(640, Math.max(220, from + start - moved.clientX)));
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  }
</script>

{#if open}
  <aside class="open" style:width="{width}px">
    <div class="grip" onpointerdown={resize} role="separator" aria-orientation="vertical"></div>
    <div class="panel">
      <div class="title">
        <Tag text="INTEL" color="var(--red)" size={13} />
        <span class="line"></span>
        <button class="chevron" title="Hide intel" onclick={() => setSettings({ intelOpen: false })}>
          <svg viewBox="-6 -7 12 14"><polyline points="-3,-6 3,0 -3,6" /></svg>
        </button>
      </div>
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
  </aside>
{:else}
  <button class="rail" title="Show intel" onclick={() => setSettings({ intelOpen: true })}>
    <svg viewBox="-6 -7 12 14"><polyline points="3,-6 -3,0 3,6" /></svg>
    <span class="vertical">INTEL</span>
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
  .rail:hover {
    background: var(--panel);
  }
  .vertical {
    writing-mode: vertical-rl;
    color: var(--red);
    font-size: 13px;
    letter-spacing: 2px;
  }
  .count {
    color: var(--white);
    font-size: 12px;
  }
</style>
