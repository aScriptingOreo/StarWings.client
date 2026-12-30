<script>
  import Tag from './hud/Tag.svelte';
  import Widget from './overlay/Widget.svelte';
  import { WIDGETS } from './overlay/widgets.js';
  import { app, call } from './lib/store.svelte.js';
  import { show } from './lib/move.js';

  /**
   * The overlay covers a whole monitor. Passive: click-through, widgets only. Interactive (the
   * hotkey): it takes the mouse and keyboard. Layout: widgets drag, hide and resize.
   * The Wayland companion window stacks the widgets instead and is always usable.
   */
  // The HUD prints in (lib/move.js `show`) when the first view arrives.
  let live = $state(false);
  $effect(() => {
    if (app.view && !live) {
      show();
      live = true;
    }
  });
  let view = $derived(live ? app.view : null);
  let settings = $derived(view?.settings);
  let mode = $derived(view?.overlayMode ?? 'passive');
  let flow = $derived(Boolean(view?.wayland));
  // Interactive and layout take the mouse; chat mode only the keyboard, for the chat box.
  let active = $derived((mode === 'interactive' || mode === 'layout') && !flow);
  let background = $derived(`rgba(6, 6, 6, ${1 - (settings?.hudBackgroundTransparency ?? 0)})`);
  const setMode = (next) => call('set_overlay_mode', { mode: next });

  // A hotkey hands this window focus while its keys are still down (Ctrl+Shift+Enter for chat):
  // a button that kept focus from last time must not catch them and click itself.
  $effect(() => {
    if (mode !== 'passive' && document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
  });

  function keydown(event) {
    // Auto-repeat of the hotkey's Enter would press whatever has focus.
    if (event.repeat && event.key === 'Enter') {
      event.preventDefault();
      return;
    }
    // Esc hands the game back from any mode, chat included.
    if (event.key === 'Escape' && mode !== 'passive' && !flow) setMode('passive');
  }
</script>

<!-- Capture: runs before the focused button or input sees the key. -->
<svelte:window onkeydowncapture={keydown} />

<!-- Nothing without a signed-in pilot (closed beta). -->
{#if view?.session}
  <div class="stage" class:flow class:active class:layout={mode === 'layout' && !flow}>
    {#if active}
      <div class="bar">
        <Tag text={mode === 'layout' ? '配置 LAYOUT' : '操作 INTERACTIVE'} color="var(--amber)" size={14} />
        <span class="hint">
          {mode === 'layout' ? 'DRAG WIDGETS BY THEIR HEADER' : (settings.hotkeys.interact || 'HOTKEY').toUpperCase()} · ESC TO RETURN TO THE GAME
        </span>
        <button onclick={() => setMode(mode === 'layout' ? 'interactive' : 'layout')}>
          {mode === 'layout' ? 'Done editing' : 'Edit layout'}
        </button>
        <button onclick={() => setMode('passive')}>Close</button>
      </div>
    {/if}
    {#each WIDGETS as { id, label, component: Component, update, busy, hold, down } (id)}
      {@const layout = settings.overlayWidgets?.[id]}
      <!-- Chat mode opens the chat box even when the widget is hidden. -->
      {#if layout && (layout.on || (mode === 'layout' && !flow) || (mode === 'chat' && id === 'chat'))}
        <Widget {id} {label} {layout} {mode} {flow} {update} {busy} {hold} {down}>
          <Component {background} {mode} {layout} />
        </Widget>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .stage {
    position: relative;
    width: 100vw;
    height: 100vh;
    overflow: hidden;
  }
  .stage.flow {
    overflow-y: auto;
    padding: 4px;
  }
  /* Taking input: dim the game a touch so it's obvious the clicks land here. */
  .stage.active {
    background: rgba(0, 0, 0, 0.25);
  }
  .stage.layout {
    background:
      linear-gradient(rgba(255, 153, 0, 0.06) 1px, transparent 1px) 0 0 / 48px 48px,
      linear-gradient(90deg, rgba(255, 153, 0, 0.06) 1px, transparent 1px) 0 0 / 48px 48px,
      rgba(0, 0, 0, 0.35);
  }
  /* Bottom centre: the chrono's default spot is top centre. */
  .bar {
    position: absolute;
    bottom: 12px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 8px;
    background: rgba(0, 0, 0, 0.85);
    border: 1px solid var(--line);
    border-left: 3px solid var(--amber);
    white-space: nowrap;
  }
  .hint {
    color: var(--grey);
    font-size: 12px;
    letter-spacing: 0.06em;
  }
</style>
