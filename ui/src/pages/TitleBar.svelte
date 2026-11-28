<script>
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import Tag from '../hud/Tag.svelte';
  import { call, inTauri } from '../lib/store.svelte.js';

  /** The header is the title bar: drag the line to move, double-click it to maximize. */
  let { title, linked = null, tabs = [], tab = $bindable() } = $props();

  let maximized = $state(false);
  const win = inTauri ? getCurrentWindow() : null;
  if (win) {
    const sync = async () => (maximized = await win.isMaximized());
    sync();
    win.onResized(sync);
  }
</script>

<header>
  <Tag text="STARWING" color="var(--orange)" size={15} />
  {#if title}<span class="title">{title.toUpperCase()}</span>{/if}
  {#if tabs.length}
    <!-- Slanted edges interlock, so neighbours share a diagonal 2 px apart. -->
    <div class="tabs">
      {#each tabs as [id, label]}
        <button class="tab" class:selected={tab === id} onclick={() => (tab = id)}>{label}</button>
      {/each}
    </div>
  {/if}
  <div class="drag" data-tauri-drag-region>
    <span class="line" data-tauri-drag-region></span>
    {#if linked != null}
      <span class="linked" style:color={linked > 0 ? 'var(--green)' : 'var(--grey)'} data-tauri-drag-region>
        {linked} LINKED
      </span>
    {/if}
  </div>
  <div class="buttons">
    <button title="Minimize" onclick={() => win?.minimize()}>
      <svg viewBox="-6 -6 12 12"><line x1="-5" y1="4" x2="5" y2="4" /></svg>
    </button>
    <button title={maximized ? 'Restore' : 'Maximize'} onclick={() => win?.toggleMaximize()}>
      <svg viewBox="-6 -6 12 12">
        {#if maximized}
          <rect x="-2" y="-6" width="8" height="8" /><rect x="-5" y="-3" width="8" height="8" class="front" />
        {:else}
          <rect x="-5" y="-5" width="10" height="10" />
        {/if}
      </svg>
    </button>
    <button class="close" title="Close" onclick={() => call('close_window')}>
      <svg viewBox="-6 -6 12 12"><line x1="-5" y1="-5" x2="5" y2="5" /><line x1="-5" y1="5" x2="5" y2="-5" /></svg>
    </button>
  </div>
</header>

<style>
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 4px 4px 10px;
  }
  .title {
    font-size: 15px;
    color: var(--orange);
    white-space: nowrap;
  }
  .tabs {
    display: flex;
    margin-left: 2px;
  }
  .tab + .tab {
    margin-left: -6px;
  }
  .tab {
    font-size: 15px;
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
  .drag {
    flex: 1;
    align-self: stretch;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 20px;
  }
  .line {
    flex: 1;
    height: 1px;
    background: rgba(255, 153, 0, 0.5);
  }
  .linked {
    font-size: 12px;
    white-space: nowrap;
  }
  .buttons {
    display: flex;
  }
  .buttons button {
    width: 34px;
    height: 24px;
    padding: 0;
    border: none;
    background: transparent;
    display: grid;
    place-items: center;
  }
  .buttons button:hover {
    background: rgba(255, 153, 0, 0.25);
  }
  .buttons .close:hover {
    background: var(--red);
  }
  svg {
    width: 12px;
    height: 12px;
    stroke: var(--orange);
    stroke-width: 1.4;
    fill: none;
    overflow: visible;
  }
  .close:hover svg {
    stroke: var(--white);
  }
  .front {
    fill: var(--background);
  }
  button:hover .front {
    fill: #2a1a00;
  }
</style>
