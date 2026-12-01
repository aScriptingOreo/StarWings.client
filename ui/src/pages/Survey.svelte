<script>
  import { onMount, untrack } from 'svelte';
  import Tag from '../hud/Tag.svelte';
  import { plain } from '../lib/markup.js';
  import { declutter, project } from '../lib/map.js';
  import { blink, typing } from '../lib/mapfx.js';
  import { boxOf, contours, drawable, ground, nice, partsOf, reach, spacing } from '../lib/site.js';
  import { scene } from '../lib/scene.js';

  /**
   * Close-up of one place: its buildings (simplified game meshes, solid with their edges drawn) on the
   * ground they stand on. Prints in once: the ground, then contours, then the buildings rise outward,
   * then names. WebGL, as a big site has hundreds of thousands of triangles. Nothing redraws unless the
   * view changes. `shapes` come unpacked (`mesh`).
   */
  let { place, rows, shapes, space = false, here = false, onback } = $props();

  const KINDS = {
    building: ['BUILDINGS', '#ff9900'],
    pad: ['LANDING', '#39ff14'],
    cargo: ['CARGO', '#00e6ff'],
    power: ['UTILITIES', '#ffc400'],
    defence: ['WALLS / DEFENCE', '#ff3030'],
    road: ['ROADS', '#8a8a8a'],
    rock: ['ROCKS', '#6b5a43'],
  };
  const NAMED = ['pad', 'cargo', 'building', 'power', 'defence']; // labelled, in this order
  const LABELS = 14;

  // The place never changes under this component: the map keys it.
  const { half, land, every, lines, drawn, counts } = untrack(() => {
    const parts = partsOf(rows);
    for (const part of parts) if (part.shape >= 0) part.box = boxOf(part, shapes[part.shape]);
    // What's built sets the frame; a place of rocks only is framed by those.
    const solid = parts.filter((part) => part.box);
    const built = solid.filter((part) => shapes[part.shape].kind !== 'rock');
    const framed = built.length ? built : solid;
    const side = ({ box }, axis) => box.high[axis] - box.low[axis];
    const weigh = (part) => Math.max(side(part, 0), side(part, 1), side(part, 2)) + 0.1;
    const all = framed.reduce((sum, part) => sum + weigh(part), 0);
    const center = [0, 1, 2].map((axis) => framed.reduce((sum, part) => sum + weigh(part) * (part.box.low[axis] + part.box.high[axis]), 0) / 2 / all);
    if (!space) center[2] = 0;
    for (const part of parts) {
      [part.x, part.y] = [part.x - center[0], part.y - center[1]];
      if (space) part.z -= center[2];
      if (part.box) part.box = boxOf(part, shapes[part.shape]);
    }
    const axes = space ? [0, 1, 2] : [0, 1];
    const half = reach(
      framed.map((part) => {
        const ends = Math.max(...axes.map((axis) => Math.max(Math.abs(part.box.low[axis]), Math.abs(part.box.high[axis]))));
        // A box turned 45° looks larger than what's in it.
        const round = Math.hypot(...axes.map((axis) => (part.box.low[axis] + part.box.high[axis]) / 2)) + Math.max(...shapes[part.shape].size) / 2;
        return { away: Math.min(ends, round), weight: weigh(part) };
      }),
    );
    const land = space ? null : ground(parts, half);
    const every = land ? spacing(land) : null;
    const drawn = solid.filter(({ box }) => [0, 1].every((axis) => box.low[axis] < half * 1.6 && box.high[axis] > -half * 1.6));
    const counts = {};
    for (const part of drawn) {
      counts[shapes[part.shape].kind] = (counts[shapes[part.shape].kind] ?? 0) + 1;
      part.middle = [0, 1, 2].map((axis) => (part.box.low[axis] + part.box.high[axis]) / 2);
      part.width = weigh(part);
      // Where it rises from.
      part.base = part.floor == null ? part.middle[2] : Math.max(part.box.low[2], part.floor);
    }
    return { half, land, every, lines: land ? contours(land, every) : [], drawn, counts };
  });
  // One name per kind of module: the biggest of each, the rest show on hover.
  const size = (part) => shapes[part.shape].size.reduce((product, side) => product * (side + 0.1), 1);
  const namedParts = (() => {
    const best = new Map();
    for (const part of drawn) {
      const { name, kind } = shapes[part.shape];
      if (!NAMED.includes(kind)) continue;
      if (!best.has(name) || size(best.get(name)) < size(part)) best.set(name, part);
    }
    return [...best.values()].sort((a, b) => size(b) - size(a));
  })();
  const middle = (() => {
    if (space) return 0;
    const z = drawn.map((part) => part.z).sort((a, b) => a - b);
    return z[Math.floor(z.length / 2)] ?? 0;
  })();

  let width = $state(0);
  let tall = $state(0);
  let canvas;
  let stage3d = null;
  let failed = $state(false); // no WebGL 2 here
  let off = $state([]); // kinds hidden
  let camera = $state.raw({ target: [0, 0, untrack(() => middle)], yaw: 0.5, pitch: 0.75, scale: 0 });
  let hovered = $state(null);
  let built = $state(0); // 0–1, how far the print-in got
  let fit = $derived(Math.min(width, tall) / 2 / (half * 1.08));
  let view = $derived({ ...camera, scale: (camera.scale || 1) * fit });

  onMount(() => {
    const colors = Object.fromEntries(Object.entries(KINDS).map(([kind, [, color]]) => [kind, color]));
    stage3d = scene(canvas, { drawn, land, lines, shapes: shapes.map((shape) => shape && { ...drawable(shape.mesh), color: colors[shape.kind] }) });
    failed = !stage3d;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      built = Math.min(1, (now - start) / 1500);
      if (built < 1) frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
      stage3d?.end();
    };
  });
  let named = $derived(built === 1);
  // Progress of one stage of the print-in, 0–1.
  const stage = (from, to) => Math.min(1, Math.max(0, (built - from) / (to - from)));

  $effect(() => {
    if (!stage3d || !width) return;
    stage3d.draw({
      view,
      width,
      tall,
      half,
      ground: stage(0, 0.35),
      contour: stage(0.25, 0.55),
      // Rise from the middle outward.
      grow: (part) => Math.min(1, Math.max(0, stage(0.45, 1) * 1.6 - Math.min(0.6, (Math.hypot(part.x, part.y) / half) * 0.5))),
      hidden: (part) => off.includes(shapes[part.shape].kind),
      hovered,
    });
  });

  // Names: what matters most first, where they fit; the hovered part always.
  const top = (part) => project(view, [part.middle[0], part.middle[1], part.box.high[2]]);
  let labels = $derived(
    !named
      ? []
      : declutter(
          namedParts
            .filter((part) => !off.includes(shapes[part.shape].kind))
            .map((part) => ({ part, ...top(part), text: shapes[part.shape].name.toUpperCase() }))
            .filter(({ x, y }) => Math.abs(x) < width / 2 && Math.abs(y) < tall / 2)
            .map((label) => ({ ...label, x: label.x + 12, y: label.y - 12 })),
        ).slice(0, LABELS),
  );
  let tip = $derived(hovered && { ...top(hovered), text: shapes[hovered.shape].name });
  let north = $derived(project({ ...view, target: [0, 0, 0], scale: 18 }, [0, 1, 0]));
  let bar = $derived(nice(110 / (view.scale || 1)));

  // Left drag turns, right drag moves, the wheel zooms.
  let drag = null;
  function down(event) {
    drag = { x: event.clientX, y: event.clientY, camera, pan: event.button === 2 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event) {
    if (!drag) return hover(event);
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.pan) {
      const cos = Math.cos(camera.yaw);
      const sin = Math.sin(camera.yaw);
      const right = -dx / view.scale;
      const ahead = dy / view.scale / Math.max(0.3, Math.sin(camera.pitch));
      const [x, y, z] = drag.camera.target;
      camera = { ...camera, target: [x + right * cos + ahead * sin, y - right * sin + ahead * cos, z] };
    } else {
      const pitch = Math.min(Math.PI / 2, Math.max(0.12, drag.camera.pitch + dy * 0.006));
      camera = { ...camera, yaw: drag.camera.yaw + dx * 0.006, pitch };
    }
  }
  function hover(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left - width / 2;
    const y = event.clientY - box.top - tall / 2;
    let best = null;
    let closest = 18;
    for (const part of drawn) {
      if (off.includes(shapes[part.shape].kind)) continue;
      const spot = project(view, part.middle);
      const away = Math.hypot(spot.x - x, spot.y - y);
      if (away < closest) [best, closest] = [part, away];
    }
    hovered = best;
  }
  /** Wheel listener by hand: Svelte's are passive, and the page would scroll too. */
  function zooms(node) {
    const wheel = (event) => {
      event.preventDefault();
      // Zooming out past the whole place goes back to the map.
      if (event.deltaY > 0 && (camera.scale || 1) <= 0.5) return onback();
      camera = { ...camera, scale: Math.min(40, Math.max(0.5, (camera.scale || 1) * Math.exp(-event.deltaY * 0.0015))) };
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }
  const toggle = (kind) => (off = off.includes(kind) ? off.filter((other) => other !== kind) : [...off, kind]);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="survey"
  bind:clientWidth={width}
  bind:clientHeight={tall}
  {@attach zooms}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={() => (drag = null)}
  onpointercancel={() => (drag = null)}
  oncontextmenu={(event) => event.preventDefault()}
>
  <canvas bind:this={canvas}></canvas>
  <svg viewBox="{-width / 2} {-tall / 2} {width || 1} {tall || 1}">
    {#each labels as label, index (label.part)}
      <g transform="translate({label.x.toFixed(1)} {label.y.toFixed(1)})" style:--c={KINDS[shapes[label.part.shape].kind][1]}>
        <path class="lead" in:blink|global={{ delay: index * 70 }} d="M-12 12L-2 2" />
        <text in:typing|global={{ delay: index * 70 + 250 }} y="4">{label.text}</text>
      </g>
    {/each}
    {#if tip}<text class="tip" x={tip.x} y={tip.y - 8}>{tip.text}</text>{/if}
    {#if !space}<g transform="translate({width / 2 - 34} {tall / 2 - 40})">
      <line class="north" x1={-north.x} y1={-north.y} x2={north.x} y2={north.y} />
      <text class="n" x={north.x * 1.5} y={north.y * 1.5 + 4}>N</text>
    </g>{/if}
    <g transform="translate({-width / 2 + 8} {tall / 2 - 26})">
      <path class="north" d="M0 -4V0H{bar * view.scale}V-4" />
      <text class="n left" x={bar * view.scale + 6} y="4">{bar} m</text>
    </g>
  </svg>
  <!-- Panels keep their own clicks. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="info" onpointerdown={(event) => event.stopPropagation()}>
    <Tag text="SURVEY" color="var(--amber)" />
    <b>{plain(place.text.name)}</b>
    {#if failed}<span class="dim">Surveys need WebGL 2, which this PC doesn't offer.</span>{/if}
    {#if here}<span class="here">You are in this area</span>{/if}
    <span class="dim">{drawn.length} parts{land ? ` · contours every ${every} m` : ''}</span>
    <button onclick={onback}>BACK TO MAP</button>
    {#each Object.entries(KINDS).filter(([kind]) => counts[kind]) as [kind, [label, color]] (kind)}
      <button class="kind" aria-pressed={!off.includes(kind)} style:--c={color} onclick={() => toggle(kind)}>{label} {counts[kind]}</button>
    {/each}
  </div>
  <span class="hint">DRAG turn · RIGHT-DRAG move · WHEEL zoom, out to leave{land ? ' · ground estimated from what stands on it' : ''}</span>
</div>

<style>
  .survey {
    position: absolute;
    inset: 0;
    background: var(--background);
    cursor: grab;
    touch-action: none;
  }
  .survey:active {
    cursor: grabbing;
  }
  canvas,
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  svg {
    pointer-events: none;
  }
  text {
    font-size: 12px;
    fill: var(--c, var(--white));
    paint-order: stroke;
    stroke: var(--background);
    stroke-width: 3px;
  }
  .lead,
  .north {
    fill: none;
    stroke: var(--c, var(--orange));
  }
  .tip {
    text-anchor: middle;
    font-size: 14px;
  }
  .n {
    text-anchor: middle;
    fill: var(--orange);
  }
  .left {
    text-anchor: start;
  }
  .info {
    position: absolute;
    top: 4px;
    left: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    max-width: 240px;
    padding: 5px 8px;
    background: var(--panel);
    border-left: 3px solid var(--amber);
    font-size: 14px;
    cursor: default;
  }
  .info b {
    font-size: 17px;
  }
  .here {
    color: var(--green);
  }
  .kind {
    padding: 0 6px;
    border: none;
    border-left: 3px solid var(--off);
    background: transparent;
    color: var(--grey);
    font-size: 12px;
  }
  .kind[aria-pressed='true'] {
    border-left-color: var(--c);
    color: var(--c);
  }
  .dim,
  .hint {
    color: var(--grey);
    font-size: 13px;
  }
  .hint {
    position: absolute;
    left: 6px;
    bottom: 0;
    pointer-events: none;
  }
</style>
