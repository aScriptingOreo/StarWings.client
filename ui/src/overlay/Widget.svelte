<script>
  import Tag from '../hud/Tag.svelte';
  import { app, setSettings } from '../lib/store.svelte.js';
  import { WIDGET_SCALE, updatesOnly } from './widgets.js';
  import { clock } from '../lib/clock.svelte.js';
  import { bend } from './visor.js';
  import { shown } from '../lib/move.js';
  import { snap } from '../lib/grid.js';
  import { rightClick } from '../lib/dialogs.svelte.js';

  /**
   * One overlay widget, placed by its saved layout. `x`/`y` run 0–1 and also pick the anchor:
   * 0 sits flush left/top, 1 flush right/bottom, so a widget that grows never leaves the screen.
   * In layout mode it can be dragged by any part of it (along the grid, lib/grid.js; freely with Shift held) and resized; the
   * rest is in its menu (the dots, or a right-click). `flow` (Wayland companion) stacks it.
   * "Only on update" (widgets.js): in passive mode it wipes out `hold` ms after `update(view)` last
   * changed, and back in when it changes.
   * Right of the middle its content is mirrored (`mirrored`, below), so everything stands against that side of the screen;
   * `mirror: false` for a widget that sees to it itself.
   * `down`: a list. Its top edge stays put and it grows downward, wherever it stands (y is the top edge's, not a share
   * of the room left); only at the bottom of the screen it has to give way.
   * `size`: it fills a box of its own size, stretched in layout mode by the corner nearest the middle of the screen.
   */
  let { id, label, layout, mode, flow = false, update = null, busy = null, hold = 0, down = false, options = null, mirror = true, size = null, children } = $props();

  let box = $state();
  let dragged = $state(null);
  let x = $derived(dragged?.x ?? layout.x);
  let y = $derived(dragged?.y ?? layout.y);
  let sides = $derived(size && (dragged?.size ?? layout.size ?? size));
  let mirrored = $derived(mirror && !flow && layout.x > 0.5);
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
    const move = (moved) => {
      let left = start.x * roomX + moved.clientX - start.px;
      let top = start.y * roomY + moved.clientY - start.py;
      if (!moved.shiftKey) [left, top] = [snap(left, width, innerWidth), snap(top, height, innerHeight, down)];
      dragged = { x: clamp(left / roomX), y: clamp(top / roomY, lowest) };
    };
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      if (dragged) save(dragged);
      dragged = null;
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
  }

  // The corner follows the pointer, the one across from it stays put.
  function stretch(event) {
    if (event.button !== 0) return;
    event.stopPropagation();
    const [px, py] = [event.clientX, event.clientY];
    const from = box.getBoundingClientRect();
    const [wide, high] = sides;
    const [leftward, upward] = [layout.x >= 0.5, layout.y >= 0.5];
    const least = [240, 110];
    /** One axis: the new side, and the share of the room left that keeps the far edge where it is. */
    const axis = (moved, back, start, length, side, room, smallest) => {
      const most = back ? start + length : room - start;
      const grown = Math.min(most, Math.max(smallest * layout.scale, length + (back ? -moved : moved)));
      const begins = back ? start + length - grown : start;
      return [Math.round(side + (grown - length) / layout.scale), room - grown < 1 ? 0.5 : Math.min(1, Math.max(0, begins / (room - grown)))];
    };
    const move = (moved) => {
      const [width, x] = axis(moved.clientX - px, leftward, from.left, from.width, wide, innerWidth, least[0]);
      const [height, y] = axis(moved.clientY - py, upward, from.top, from.height, high, innerHeight, least[1]);
      dragged = { x, y, size: [width, height] };
    };
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      if (dragged) save(dragged);
      dragged = null;
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
  }

  function menu(event) {
    if (!editing) return;
    const across = { x: 0.5 };
    const upright = { y: down ? Math.max(0, (1 - box.getBoundingClientRect().height / innerHeight) / 2) : 0.5 };
    rightClick(event, label, [
      { text: 'PLACE' },
      { text: 'CENTER', run: () => save({ ...across, ...upright }) },
      { text: 'CENTER HORIZONTALLY', run: () => save(across) },
      { text: 'CENTER VERTICALLY', run: () => save(upright) },
      { text: 'SHOWS' },
      { text: layout.on ? 'HIDE' : 'SHOW', run: () => save({ on: !layout.on }) },
      ...(update ? [{ text: onUpdate ? 'ALWAYS' : 'ONLY ON UPDATE', run: () => save({ onUpdate: !onUpdate }) }] : []),
      ...(size && layout.size ? [{ text: 'USUAL SIZE', run: () => save({ size: undefined }) }] : []),
      ...(options?.(app.view.settings) ?? []).map(([text, patch]) => ({ text, run: () => setSettings(patch) })),
    ]);
  }

  const resize = (step) =>
    save({ scale: Math.round(Math.min(WIDGET_SCALE[1], Math.max(WIDGET_SCALE[0], layout.scale + step)) * 10) / 10 });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="widget"
  oncontextmenu={menu}
  onpointerdown={drag}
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
  <div
    class="pane"
    class:sharp={curve}
    bind:contentRect={null, (rect) => rect && ((w = rect.width / sharp), (h = rect.height / sharp))}
    style:transform={curve ? `${matrix ?? ''} scale(${1 / sharp})` : null}
  >
    {#if editing}
      <div class="handle" class:below={y < 0.06} style:zoom={sharp}>
        <Tag text={label} color={layout.on ? 'var(--amber)' : 'var(--grey)'} size={12} />
        <span class="grip"></span>
        <button onpointerdown={(event) => event.stopPropagation()} onclick={() => resize(-0.1)} title="Smaller">−</button>
        <span class="scale">{Math.round(layout.scale * 100)}%</span>
        <button onpointerdown={(event) => event.stopPropagation()} onclick={() => resize(0.1)} title="Larger">+</button>
        <button onpointerdown={(event) => event.stopPropagation()} onclick={menu} title="More" aria-label="More">
          <svg width="4" height="12" viewBox="0 0 4 12" fill="currentColor"><path d="M0 0h3v3H0zM0 4.5h3v3H0zM0 9h3v3H0z" /></svg>
        </button>
      </div>
    {/if}
    <!-- Being laid out, its own buttons and fields rest: a press on them drags. -->
    <div class:mirrored inert={editing} style:zoom={layout.scale * sharp} style:width={sides && `${sides[0]}px`} style:height={sides && `${sides[1]}px`} in:shown|global={{ key: id }}>{@render children()}</div>
    {#if editing && size}
      <button class="corner" class:left={layout.x >= 0.5} class:up={layout.y >= 0.5} style:zoom={sharp} onpointerdown={stretch} title="Drag to resize" aria-label="Resize"></button>
    {/if}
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
    cursor: move;
    user-select: none;
  }
  /* On the pane, so the frame bends with it. */
  .editing .pane {
    outline: 1px dashed var(--amber);
    outline-offset: 2px;
    background: rgba(255, 153, 0, 0.05);
  }
  .editing .sharp {
    outline-width: 2px;
    outline-offset: 4px;
  }
  /* Laid out from right to left: rows, accent bars, what is narrower than the rest. Words and numbers still read as written. */
  .mirrored {
    direction: rtl;
    text-align: right;
  }
  .mirrored :global(*) {
    unicode-bidi: plaintext;
  }
  .mirrored :global(:is(input, textarea)) {
    direction: ltr;
    text-align: left;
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
    background: rgba(0, 0, 0, 0.8);
    padding: 2px 4px;
  }
  /* Toward the middle of the screen, so all of it can be reached. */
  .right .handle {
    left: auto;
    right: 0;
  }
  .handle.below {
    bottom: auto;
    top: calc(100% + 4px);
  }
  /* Two sides of the corner, thick enough to see and grab. */
  .corner,
  .corner:hover:not(:disabled),
  .corner:active:not(:disabled) {
    position: absolute;
    right: -4px;
    bottom: -4px;
    width: 20px;
    height: 20px;
    padding: 0;
    border: solid var(--amber);
    border-width: 0 5px 5px 0;
    background: transparent;
    cursor: nwse-resize;
  }
  .corner.left {
    right: auto;
    left: -4px;
    border-width: 0 0 5px 5px;
    cursor: nesw-resize;
  }
  .corner.up {
    bottom: auto;
    top: -4px;
    border-width: 5px 5px 0 0;
    cursor: nesw-resize;
  }
  .corner.left.up {
    border-width: 5px 0 0 5px;
    cursor: nwse-resize;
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
