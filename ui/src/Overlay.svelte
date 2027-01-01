<script>
  import Tag from './hud/Tag.svelte';
  import Widget from './overlay/Widget.svelte';
  import { WIDGETS } from './overlay/widgets.js';
  import { app, call, setSettings } from './lib/store.svelte.js';
  import { hotkeyText } from './lib/radio.js';
  import { show } from './lib/move.js';
  import { pitch } from './lib/grid.js';
  import { layoutsOf, setKey } from './lib/layouts.js';
  import Sure from './hud/Sure.svelte';
  import { dialogs } from './lib/dialogs.svelte.js';
  import Menu from './hud/Menu.svelte';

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
  let screen = $state({ W: innerWidth, H: innerHeight });
  let layouts = $derived(layoutsOf(view));
  let key = $derived(setKey(view));
  let own = $derived(settings?.overlaySets?.[key]);
  /** Gives the ship you're in, or being on foot, a layout of its own (a copy of the usual one), or takes it away. */
  function keepOwn(on) {
    const { [key]: _, ...others } = settings.overlaySets ?? {};
    setSettings({ overlaySets: on ? { ...others, [key]: { ...settings.overlayWidgets } } : others });
  }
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
    // Esc hands the game back from any mode, chat included; an open menu goes first, by itself.
    if (event.key === 'Escape' && !dialogs.menu && mode !== 'passive' && !flow) setMode('passive');
  }
</script>

<!-- Capture: runs before the focused button or input sees the key. -->
<svelte:window onkeydowncapture={keydown} onresize={() => (screen = { W: innerWidth, H: innerHeight })} />

<!-- Nothing without a signed-in pilot (closed beta). -->
{#if view?.session}
  <div class="stage" class:flow class:active class:layout={mode === 'layout' && !flow}
    style:--across="{pitch(screen.W)}px" style:--down="{pitch(screen.H)}px">
    {#if active}
      <div class="bar">
        <Tag text={mode === 'layout' ? 'LAYOUT' : 'INTERACTIVE'} color="var(--amber)" size={14} />
        <span class="hint">
          {mode === 'layout' ? 'DRAG WIDGETS TO PLACE THEM · SHIFT IGNORES THE GRID · RIGHT-CLICK FOR MORE' : hotkeyText(settings.hotkeys.interact) || 'HOTKEY'} · ESC TO RETURN TO THE GAME
        </span>
        <button onclick={() => setMode(mode === 'layout' ? 'interactive' : 'layout')}>
          {mode === 'layout' ? 'DONE EDITING' : 'EDIT LAYOUT'}
        </button>
        {#if mode === 'layout' && key}
          {#if own}
            <Tag text="{key.toUpperCase()} LAYOUT" color="var(--cyan)" size={14} />
            <Sure onsure={() => keepOwn(false)}>REMOVE IT</Sure>
          {:else}
            <button onclick={() => keepOwn(true)}>OWN LAYOUT FOR {key.toUpperCase()}</button>
          {/if}
        {/if}
        <button onclick={() => setMode('passive')}>CLOSE</button>
      </div>
    {/if}
    {#if active && dialogs.menu}
      <div class="menus"><Menu {...dialogs.menu} width={screen.W} height={screen.H} onclose={() => (dialogs.menu = null)} /></div>
    {/if}
    {#each WIDGETS as { id, label, component: Component, update, busy, hold, down, options, mirror, size } (id)}
      {@const layout = layouts[id]}
      <!-- Chat mode opens the chat box even when the widget is hidden. -->
      {#if layout && (layout.on || (mode === 'layout' && !flow) || (mode === 'chat' && id === 'chat'))}
        <Widget {id} {label} {layout} {mode} {flow} {update} {busy} {hold} {down} {options} {mirror} {size}>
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
  /* The screen's two middle lines, brighter, over the grid. */
  .stage.layout {
    background:
      linear-gradient(rgba(255, 153, 0, 0.7), rgba(255, 153, 0, 0.7)) calc(50% + 0.5px) 0 / 1px 100% no-repeat,
      linear-gradient(rgba(255, 153, 0, 0.7), rgba(255, 153, 0, 0.7)) 0 calc(50% + 0.5px) / 100% 1px no-repeat,
      linear-gradient(rgba(255, 153, 0, 0.1) 1px, transparent 1px) 0 0 / var(--across) var(--down),
      linear-gradient(90deg, rgba(255, 153, 0, 0.1) 1px, transparent 1px) 0 0 / var(--across) var(--down),
      rgba(0, 0, 0, 0.35);
  }
  .menus {
    position: absolute;
    z-index: 11;
    top: 0;
    left: 0;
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
