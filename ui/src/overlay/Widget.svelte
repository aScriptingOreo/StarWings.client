<script>
  import Tag from '../hud/Tag.svelte';
  import { app, setSettings } from '../lib/store.svelte.js';
  import { WIDGET_SCALE, updatesOnly } from './widgets.js';
  import { clock } from '../lib/clock.svelte.js';
  import { bend } from './visor.js';
  import { shown } from '../lib/move.js';

  /**
   * One overlay widget, placed by its saved layout. `x`/`y` run 0–1 and also pick the anchor:
   * 0 sits flush left/top, 1 flush right/bottom, so a widget that grows never leaves the screen.
   * In layout mode it can be dragged, toggled and resized. `flow` (Wayland companion) stacks it.
   * "Only on update" (widgets.js): in passive mode it wipes out `hold` ms after `update(view)` last
   * changed, and back in when it changes.
   * `down`: a list. Its top edge stays put and it grows downward, wherever it stands (y is the top edge's, not a share
   * of the room left); only at the bottom of the screen it has to give way.
   */
  let { id, label, layout, mode, flow = false, update = null, busy = null, hold = 0, down = false, children } = $props();

  let box = $state();
  let dragged = $state(null);
  let x = $derived(dragged?.x ?? layout.x);
  let y = $derived(dragged?.y ?? layout.y);
  let editing = $derived(mode === 'layout' && !flow);
  let onUpdate = $derived(Boolean(update) && updatesOnly(layout, id));
  let stamp = $derived(update ? update(app.view) : null);
  let until = $state(0);
  $effect(() => {
    stamp; // every change (and the first view) shows it for `hold`
    until = Date.now() + hold;
  });
  let dormant = $derived(onUpdate && !flow && mode === 'passive' && clock.now >= until && !busy?.(app.view, clock.now));
  // Bent onto the visor cylinder (visor.js).
  let w = $state(0);
  let h = $state(0);
  let curve = $derived(flow ? 0 : (app.view.settings.visorCurve ?? 0));
  // Bending resamples what is drawn, which smears small text: drawn twice as large and shrunk by the bend, it stays crisp.
  // `will-change` (below) keeps Chromium from drawing it at the final size after all.
  let sharp = $derived(curve ? 2 : 1);
  let screen = $state({ W: innerWidth, H: innerHeight });
  let top = $derived(Math.max(0, Math.min(y * screen.H, screen.H - h))); // of a `down` widget
  let matrix = $derived(bend({ ...screen, w, h, ax: x, ay: down ? top / Math.max(1, screen.H - h) : y, curve }));

  function save(patch) {
    const widgets = app.view.settings.overlayWidgets;
    setSettings({ overlayWidgets: { ...widgets, [id]: { ...widgets[id], ...patch } } });
  }

  function drag(event) {
    if (!editing || event.button !== 0) return;
    const start = { px: event.clientX, py: event.clientY, x, y };
    const { width, height } = box.getBoundingClientRect();
    const roomX = Math.max(1, innerWidth - width);
    const roomY = down ? innerHeight : Math.max(1, innerHeight - height);
    const lowest = down ? Math.max(0, 1 - height / innerHeight) : 1;
    const clamp = (value, most = 1) => Math.min(most, Math.max(0, value));
    const move = (moved) =>
      (dragged = { x: clamp(start.x + (moved.clientX - start.px) / roomX), y: clamp(start.y + (moved.clientY - start.py) / roomY, lowest) });
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      if (dragged) save(dragged);
      dragged = null;
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
  }

  const resize = (step) =>
    save({ scale: Math.round(Math.min(WIDGET_SCALE[1], Math.max(WIDGET_SCALE[0], layout.scale + step)) * 10) / 10 });
</script>

<div
  class="widget"
  class:flow
  class:editing
  class:off={!layout.on}
  class:dormant
  class:right={x >= 0.5}
  style:width={curve ? `${w}px` : null}
  style:height={curve ? `${h}px` : null}
  bind:this={box}
  style:left={flow ? null : `${x * 100}%`}
  style:top={flow ? null : down ? `${top}px` : `${y * 100}%`}
  style:transform={flow ? null : `translate(${-x * 100}%, ${down ? 0 : -y * 100}%)`}
>
  {#if editing}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="handle" class:below={y < 0.06} onpointerdown={drag}>
      <Tag text={label} color={layout.on ? 'var(--amber)' : 'var(--grey)'} size={12} />
      <span class="grip"></span>
      <button onpointerdown={(event) => event.stopPropagation()} onclick={() => resize(-0.1)} title="Smaller">−</button>
      <span class="scale">{Math.round(layout.scale * 100)}%</span>
      <button onpointerdown={(event) => event.stopPropagation()} onclick={() => resize(0.1)} title="Larger">+</button>
      {#if update}
        <button onpointerdown={(event) => event.stopPropagation()} onclick={() => save({ onUpdate: !onUpdate })}
          title={onUpdate ? 'Shows only after something changes; click for always on' : 'Always on; click to show only after something changes'}>
          {onUpdate ? 'ON UPDATE' : 'ALWAYS'}
        </button>
      {/if}
      <button onpointerdown={(event) => event.stopPropagation()} onclick={() => save({ on: !layout.on })}>
        {layout.on ? 'HIDE' : 'SHOW'}
      </button>
    </div>
  {/if}
  <div
    class="pane"
    class:sharp={curve}
    bind:contentRect={null, (rect) => rect && ((w = rect.width / sharp), (h = rect.height / sharp))}
    style:transform={curve ? `${matrix ?? ''} scale(${1 / sharp})` : null}
  >
    <div style:zoom={layout.scale * sharp} in:shown|global={{ key: id }}>{@render children()}</div>
  </div>
</div>

<svelte:window onresize={() => (screen = { W: innerWidth, H: innerHeight })} />

<style>
  .widget {
    position: absolute;
    min-width: 120px;
    /* Wide margins: the pane can bend past the box. */
    clip-path: inset(-200px);
    transition: clip-path 350ms cubic-bezier(0.65, 0, 0.35, 1);
  }
  /* "Only on update", nothing new: wiped away to its side of the screen, back in on the next change. */
  .widget.dormant {
    clip-path: inset(-200px calc(100% + 200px) -200px -200px);
  }
  .widget.dormant.right {
    clip-path: inset(-200px -200px -200px calc(100% + 200px));
  }
  .widget.flow {
    position: static;
    margin-bottom: 6px;
  }
  .editing {
    outline: 1px dashed var(--amber);
    outline-offset: 2px;
    background: rgba(255, 153, 0, 0.05);
  }
  .pane {
    transform-origin: 0 0;
    backface-visibility: hidden;
  }
  /* Out of the flow, or its double size would size the widget. */
  .sharp {
    position: absolute;
    left: 0;
    top: 0;
    width: max-content;
    min-width: 240px;
    will-change: transform;
  }
  .off {
    opacity: 0.4;
  }
  /* Floats outside the box, so entering layout mode doesn't shift the widget. */
  .handle {
    position: absolute;
    bottom: calc(100% + 4px);
    left: 0;
    min-width: 100%;
    white-space: nowrap;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: move;
    background: rgba(0, 0, 0, 0.8);
    padding: 2px 4px;
  }
  .handle.below {
    bottom: auto;
    top: calc(100% + 4px);
  }
  .grip {
    flex: 1;
    min-width: 20px;
    height: 6px;
    background: repeating-linear-gradient(90deg, rgba(255, 196, 0, 0.5) 0 2px, transparent 2px 5px);
  }
  .handle button {
    padding: 0 7px;
    font-size: 12px;
  }
  .scale {
    color: var(--white);
    font-size: 12px;
    min-width: 32px;
    text-align: center;
  }
</style>
