<script>
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { call, inTauri } from '../lib/store.svelte.js';

  /** Minimize, maximize and close, for windows that draw their own frame. */
  let maximized = $state(false);
  const win = inTauri ? getCurrentWindow() : null;
  if (win) {
    const sync = async () => (maximized = await win.isMaximized());
    sync();
    win.onResized(sync);
  }
</script>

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

<style>
  .buttons {
    display: flex;
    flex: none;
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
  .buttons svg {
    width: 12px;
    height: 12px;
    stroke: var(--orange);
    stroke-width: 1.4;
    fill: none;
    overflow: visible;
  }
  .buttons .close:hover svg {
    stroke: var(--white);
  }
  .front {
    fill: var(--background);
  }
  button:hover .front {
    fill: #2a1a00;
  }
</style>
