<script>
  import Tag from '../hud/Tag.svelte';
  import { app, setSettings } from '../lib/store.svelte.js';
  import { WIDGET_SCALE } from './widgets.js';
  import { strips } from './visor.js';
  import { shown } from '../lib/move.js';

  /**
   * One overlay widget, placed by its saved layout. `x`/`y` run 0–1 and also pick the anchor:
   * 0 sits flush left/top, 1 flush right/bottom, so a widget that grows never leaves the screen.
   * In layout mode it can be dragged, toggled and resized. `flow` (Wayland companion) stacks it.
   */
  let { id, label, layout, mode, flow = false, children } = $props();

  let box = $state();
  let dragged = $state(null);
  let x = $derived(dragged?.x ?? layout.x);
  let y = $derived(dragged?.y ?? layout.y);
  let editing = $derived(mode === 'layout' && !flow);
  // Bent onto the visor cylinder (visor.js). Each strip is its own copy of the content; modes that
  // take input keep one copy, since inputs and their drafts can't be split across copies.
  let w = $state(0);
  let h = $state(0);
  let screen = $state({ W: innerWidth, H: innerHeight });
  let parts = $derived(
    strips({
      ...screen,
      w,
      h,
      ax: x,
      ay: y,
      curve: flow ? 0 : (app.view.settings.visorCurve ?? 0),
      single: mode === 'interactive' || mode === 'chat',
    }),
  );

  function save(patch) {
    const widgets = app.view.settings.overlayWidgets;
    setSettings({ overlayWidgets: { ...widgets, [id]: { ...widgets[id], ...patch } } });
  }

  function drag(event) {
    if (!editing || event.button !== 0) return;
    const start = { px: event.clientX, py: event.clientY, x, y };
    const { width, height } = box.getBoundingClientRect();
    const roomX = Math.max(1, innerWidth - width);
    const roomY = Math.max(1, innerHeight - height);
    const clamp = (value) => Math.min(1, Math.max(0, value));
    const move = (moved) =>
      (dragged = { x: clamp(start.x + (moved.clientX - start.px) / roomX), y: clamp(start.y + (moved.clientY - start.py) / roomY) });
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
  bind:this={box}
  style:left={flow ? null : `${x * 100}%`}
  style:top={flow ? null : `${y * 100}%`}
  style:transform={flow ? null : `translate(${-x * 100}%, ${-y * 100}%)`}
>
  {#if editing}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="handle" class:below={y < 0.06} onpointerdown={drag}>
      <Tag text={label} color={layout.on ? 'var(--amber)' : 'var(--grey)'} size={12} />
      <span class="grip"></span>
      <button onpointerdown={(event) => event.stopPropagation()} onclick={() => resize(-0.1)} title="Smaller">−</button>
      <span class="scale">{Math.round(layout.scale * 100)}%</span>
      <button onpointerdown={(event) => event.stopPropagation()} onclick={() => resize(0.1)} title="Larger">+</button>
      <button onpointerdown={(event) => event.stopPropagation()} onclick={() => save({ on: !layout.on })}>
        {layout.on ? 'HIDE' : 'SHOW'}
      </button>
    </div>
  {/if}
  <!-- The first strip stays in the flow and sizes the widget; the others lie over it. -->
  {#each parts as part, i (i)}
    <div
      class="strip"
      class:copy={i > 0}
      inert={i > 0}
      aria-hidden={i > 0}
      bind:clientWidth={null, (value) => i === 0 && (w = value)}
      bind:clientHeight={null, (value) => i === 0 && (h = value)}
      style:width={i > 0 ? `${w}px` : null}
      style:transform={part.matrix}
      style:clip-path={parts.length > 1 ? `inset(-4px ${Math.max(0, w - part.x1 - 0.5)}px -4px ${Math.max(0, part.x0 - 0.5)}px)` : null}
    >
      <!-- Keyed by widget: every visor strip copy wipes in at the same moment. -->
      <div style:zoom={layout.scale} in:shown|global={{ key: id }}>{@render children()}</div>
    </div>
  {/each}
</div>

<svelte:window onresize={() => (screen = { W: innerWidth, H: innerHeight })} />

<style>
  .widget {
    position: absolute;
    min-width: 120px;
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
  .strip {
    transform-origin: 0 0;
    backface-visibility: hidden;
  }
  .copy {
    position: absolute;
    left: 0;
    top: 0;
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
