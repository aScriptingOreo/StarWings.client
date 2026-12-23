<script>
  import { calm } from '../lib/calm.svelte.js';
  import { onMount, untrack } from 'svelte';
  import Tag from '../hud/Tag.svelte';
  import { plain } from '../lib/markup.js';
  import { anchored, declutter, project, unproject } from '../lib/map.js';
  import { blink, typing } from '../lib/mapfx.js';
  import { boxOf, contours, crowd, drawable, framing, ground, nice, extent, partsOf, spacing, tiles } from '../lib/site.js';
  import { scene } from '../lib/scene.js';

  /**
   * Close-up of one place: its buildings (simplified game meshes, solid with their edges drawn) on the
   * ground they stand on. Prints in once: the ground, then contours, then the buildings rise outward,
   * then names. WebGL, as a big site has hundreds of thousands of triangles. Nothing redraws unless the
   * view changes. `shapes` come unpacked (`mesh`), and so does `terrain`, the ground's real heights, where
   * the data has them; otherwise the ground is estimated. `marks` (`id`, `at`, `text`): what an area of
   * several sites is made of, the platform straight above it last; it opens on the site that is `place`. `doors`
   * (`text`, `open`): buildings that can be looked at from inside; `shut`: the last one tried couldn't be loaded.
   */
  let { place, rows, shapes, terrain = null, sea = null, marks = null, space = false, here = false, doors = [], shut = false, onback } = $props();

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
  const TILT = { yaw: 0.5, pitch: 0.75 };
  const DRY = '#c79600'; // contours above the sea, and below it
  const WET = '#1f5cd6';

  // The place never changes under this component: the map keys it.
  const { half, land, grid, every, lines, drawn, counts, sited } = untrack(() => {
    const parts = partsOf(rows);
    for (const part of parts) if (part.shape >= 0) part.box = boxOf(part, shapes[part.shape]);
    // What's built sets the frame; a place of rocks only is framed by those.
    const solid = parts.filter((part) => part.box);
    const built = solid.filter((part) => shapes[part.shape].kind !== 'rock');
    const framed = built.length ? built : solid;
    const side = ({ box }, axis) => box.high[axis] - box.low[axis];
    const weigh = (part) => Math.max(side(part, 0), side(part, 1), side(part, 2)) + 0.1;
    // All of it has to fit, however far it spreads.
    // A region has ground alone: its corners frame it.
    const corners = () => [{ low: [...terrain[0][0].slice(0, 2), 0], high: [...terrain.at(-1).at(-1).slice(0, 2), 0] }];
    const { middle: center, half } = extent(framed.length ? framed.map((part) => part.box) : corners());
    if (!space) center[2] = 0;
    for (const part of parts) {
      [part.x, part.y] = [part.x - center[0], part.y - center[1]];
      if (space) part.z -= center[2];
      if (part.box) part.box = boxOf(part, shapes[part.shape]);
    }
    const sited = marks?.map(({ id, at: [x, y, z], text }) => ({ id, text, at: [x - center[0], y - center[1], z] })) ?? [];
    const real = terrain?.map((row) => row.map(([x, y, z]) => [x - center[0], y - center[1], z]));
    const land = space ? null : real ? tiles(real) : ground(parts, half);
    // Every eighth row and column of it, as line ends.
    const grid = real
      ? [real, real[0].map((_, column) => real.map((row) => row[column]))].flatMap((lines) =>
          lines.filter((_, index) => index % 8 === 0).flatMap((line) => line.slice(1).flatMap((point, index) => [...line[index], ...point])),
        )
      : null;
    const every = land ? spacing(land) : null;
    const drawn = solid;
    const counts = {};
    for (const part of drawn) {
      counts[shapes[part.shape].kind] = (counts[shapes[part.shape].kind] ?? 0) + 1;
      part.middle = [0, 1, 2].map((axis) => (part.box.low[axis] + part.box.high[axis]) / 2);
      part.width = weigh(part);
      // Where it rises from.
      part.base = part.floor == null ? part.middle[2] : Math.max(part.box.low[2], part.floor);
    }
    const rings = land ? contours(land, every) : [];
    // Those under the sea are drawn on its surface, as on a sea chart.
    const wet = ([[, , z]]) => sea != null && z < sea;
    const lines = [{ lines: rings.filter((line) => !wet(line)), color: DRY }, { lines: rings.filter(wet).map((line) => line.map(([x, y]) => [x, y, sea])), color: WET }];
    return { half, land, grid, every, lines, drawn, counts, sited };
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

  // Where the view starts: where most of the place stands, or of an area the site that was picked, with the rest around it.
  const start = untrack(() => {
    const own = sited.find(({ id }) => id === place.id);
    if (!own) {
      const built = drawn.filter((part) => shapes[part.shape].kind !== 'rock');
      const seen = built.length ? built : drawn;
      return seen.length ? { ...framing(TILT, crowd(seen).map((part) => [part, null]), shapes), scale: 0 } : { target: [0, 0, middle], scale: 0 };
    }
    const away = (part, { at }) => Math.hypot(part.middle[0] - at[0], part.middle[1] - at[1]);
    const near = drawn.filter((part) => away(part, own) < 1500 && sited.every((other) => away(part, own) <= away(part, other)));
    if (!near.length) return { target: own.at, scale: half / 500 };
    const { middle: target, half: room } = extent(near.map((part) => part.box));
    return { target, scale: half / room };
  });

  let width = $state(0);
  let tall = $state(0);
  let canvas;
  let stage3d = null;
  let failed = $state(false); // no WebGL 2 here
  let off = $state([]); // kinds hidden
  let camera = $state.raw({ ...TILT, ...start });
  let hovered = $state(null);
  let built = $state(0); // 0–1, how far the print-in got
  let fit = $derived(Math.min(width, tall) / 2 / (half * 1.08));
  // Until you zoom, where most is built fills the view.
  let zoomed = $derived(camera.scale || (start.room ? Math.max(1, (Math.min((width - 60) / 2 / start.room[0], (tall - 60) / 2 / start.room[1]) * 0.94) / fit) : 1));
  let view = $derived({ ...camera, scale: zoomed * fit });

  onMount(() => {
    // The hole in the middle of such a place: the ground isn't drawn over it.
    const hole = platform ? [platform.at[0], platform.at[1], 22] : [0, 0, 0];
    const colors = Object.fromEntries(Object.entries(KINDS).map(([kind, [, color]]) => [kind, color]));
    stage3d = scene(canvas, { drawn, land, lines, grid, sea, hole, shapes: shapes.map((shape) => shape && { ...drawable(shape.mesh), color: colors[shape.kind] }) });
    failed = !stage3d;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      built = calm() ? 1 : Math.min(1, (now - start) / 1500);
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
  const sites = untrack(() => sited.slice(0, -1).map(({ at, text }) => ({ key: text, at, text, color: '#ffffff' })));
  const platform = untrack(() => sited.at(-1));
  if (platform) sites.push({ key: 'platform', at: [platform.at[0], platform.at[1], 0], text: `ALIGN AND MINE · UNDER ${platform.text}`, color: '#00e6ff' });
  let beam = $derived(platform && [project(view, sites.at(-1).at), project(view, platform.at)]);
  let labels = $derived(
    !named
      ? []
      : declutter(
          sites
            .map((site) => ({ ...site, ...project(view, site.at) }))
            .concat(
              namedParts
                .filter((part) => !off.includes(shapes[part.shape].kind))
                .map((part) => ({ key: part, ...top(part), text: shapes[part.shape].name.toUpperCase(), color: KINDS[shapes[part.shape].kind][1] })),
            )
            .filter(({ x, y }) => Math.abs(x) < width / 2 && Math.abs(y) < tall / 2)
            .map((label) => ({ ...label, x: label.x + 12, y: label.y - 12 })),
        ).slice(0, LABELS),
  );
  let tip = $derived(hovered && { ...top(hovered), text: shapes[hovered.shape].name });
  // Which way is which: the three directions as the camera sees them, the nearest drawn last.
  const AXES = untrack(() => [
    [space ? 'X' : 'E', '#ff3030', [1, 0, 0]],
    [space ? 'Y' : 'N', '#39ff14', [0, 1, 0]],
    [space ? 'Z' : 'UP', '#00e6ff', [0, 0, 1]],
  ]);
  let compass = $derived(AXES.map(([text, color, to]) => ({ text, color, ...project({ ...view, target: [0, 0, 0], scale: 34 }, to) })).sort((a, b) => a.depth - b.depth));
  let bar = $derived(nice(110 / (view.scale || 1)));

  // Left drag turns around the spot under the pointer, right drag moves it along, the wheel zooms in on it.
  let drag = $state.raw(null);
  let aim = null; // the last spot the wheel zoomed on
  const pointer = (event, node) => {
    const box = node.getBoundingClientRect();
    return { x: event.clientX - box.left - width / 2, y: event.clientY - box.top - tall / 2 };
  };
  /** What's drawn at `spot`, as a point. Null where there's nothing. */
  function hit(spot) {
    const near = stage3d?.pick(spot.x / width + 0.5, spot.y / tall + 0.5, half);
    return near == null ? null : unproject(view, { ...spot, depth: near * view.scale });
  }
  /** The spot to hold: what's under the pointer, else in the middle of the view, else what the camera looks at. */
  const hold = (spot) => hit(spot) ?? hit({ x: 0, y: 0 }) ?? camera.target;
  function down(event) {
    const point = hold(pointer(event, event.currentTarget));
    drag = { x: event.clientX, y: event.clientY, point, spot: project(view, point), camera, pan: event.button === 2 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function up() {
    drag = aim = null;
  }
  function move(event) {
    if (!drag) return hover(event);
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    const pitch = Math.min(Math.PI / 2, Math.max(0.12, drag.camera.pitch + dy * 0.006));
    const turned = drag.pan ? camera : { ...camera, yaw: drag.camera.yaw + dx * 0.006, pitch };
    const spot = drag.pan ? { ...drag.spot, x: drag.spot.x + dx, y: drag.spot.y + dy } : drag.spot;
    camera = { ...turned, target: anchored({ ...turned, scale: view.scale }, drag.point, spot) };
  }
  function hover(event) {
    const { x, y } = pointer(event, event.currentTarget);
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
      if (event.deltaY > 0 && zoomed <= 0.5) return onback();
      const at = pointer(event, node);
      // One look for as long as the pointer rests: the spot stays under it.
      if (drag) aim = { at, point: drag.point };
      else if (!aim || Math.hypot(aim.at.x - at.x, aim.at.y - at.y) > 2) aim = { at, point: hit(at) ?? unproject(view, { ...at, depth: 0 }) };
      const scale = Math.min(Math.max(40, half / 20), Math.max(0.5, zoomed * Math.exp(-event.deltaY * 0.0015)));
      const spot = project(view, aim.point);
      const next = { ...camera, scale };
      camera = { ...next, target: anchored({ ...next, scale: scale * fit }, aim.point, { ...spot, depth: (spot.depth * scale * fit) / view.scale }) };
      if (drag) drag = { ...drag, spot: project(view, drag.point), x: event.clientX, y: event.clientY, camera };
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
  onpointerup={up}
  onpointercancel={up}
  oncontextmenu={(event) => event.preventDefault()}
>
  <canvas bind:this={canvas}></canvas>
  <svg viewBox="{-width / 2} {-tall / 2} {width || 1} {tall || 1}">
    {#if beam}<line class="beam" x1={beam[0].x} y1={beam[0].y} x2={beam[1].x} y2={beam[1].y} />{/if}
    {#each labels as label, index (label.key)}
      <g transform="translate({label.x.toFixed(1)} {label.y.toFixed(1)})" style:--c={label.color}>
        <path class="lead" in:blink|global={{ delay: index * 70 }} d="M-12 12L-2 2" />
        <text in:typing|global={{ delay: index * 70 + 250 }} y="4">{label.text}</text>
      </g>
    {/each}
    {#if drag}
      {@const spot = project(view, drag.point)}
      <path class="north" transform="translate({spot.x} {spot.y})" d="M-9 0H-3M3 0H9M0 -9V-3M0 3V9" />
    {/if}
    {#if tip}<text class="tip" x={tip.x} y={tip.y - 8}>{tip.text}</text>{/if}
    <g transform="translate({width / 2 - 62} {tall / 2 - 62})">
      {#each compass as { text, color, x, y, depth } (text)}
        <g style:--c={color} opacity={depth < -1 ? 0.6 : 1}>
          <line class="axis back" x1={-x * 0.45} y1={-y * 0.45} x2="0" y2="0" />
          <line class="axis" x1="0" y1="0" x2={x} y2={y} />
          <circle class="tipdot" cx={x} cy={y} r="3" />
          <text class="n" style:fill={color} x={x * 1.35} y={y * 1.35 + 4}>{text}</text>
        </g>
      {/each}
    </g>
    {#if lines[1].lines.length}<g transform="translate({width / 2 - 14} 0)">
      <path class="north" style:--c={DRY} d="M0 -2V-34M-4 -28L0 -34L4 -28" />
      <path class="north" style:--c={WET} d="M0 2V34M-4 28L0 34L4 28" />
      <path class="north" d="M-6 0H6" />
      <text class="n right" style:fill={DRY} x="-12" y="-16">ABOVE SEA LEVEL</text>
      <text class="n right" style:fill={WET} x="-12" y="24">UNDER SEA LEVEL</text>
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
    <span class="dim">{drawn.length ? `${drawn.length} parts` : 'ground only'}{land ? ` · contours every ${every} m` : ''}</span>
    <button onclick={onback}>BACK TO MAP</button>
    {#if doors.length === 1}
      <button onclick={doors[0].open}>GO INSIDE</button>
    {:else if doors.length}
      <details>
        <summary>INTERIORS {doors.length}</summary>
        {#each doors as { text, open }, index (index)}
          <button class="kind" style:--c="var(--white)" aria-pressed="true" onclick={open}>{text.toUpperCase()}</button>
        {/each}
      </details>
    {/if}
    {#if shut}<span class="dim">The inside could not be loaded.</span>{/if}
    {#each Object.entries(KINDS).filter(([kind]) => counts[kind]) as [kind, [label, color]] (kind)}
      <button class="kind" aria-pressed={!off.includes(kind)} style:--c={color} onclick={() => toggle(kind)}>{label} {counts[kind]}</button>
    {/each}
  </div>
  <span class="hint">DRAG turn around the pointer · RIGHT-DRAG move · WHEEL zoom on it, out to leave{land && !grid ? ' · ground estimated from what stands on it' : ''}</span>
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
  .beam {
    stroke: #00e6ff;
    stroke-dasharray: 6 5;
  }
  .axis {
    stroke: var(--c);
    stroke-width: 2px;
  }
  .axis.back {
    stroke-width: 1px;
    opacity: 0.4;
  }
  .tipdot {
    fill: var(--c);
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
  .right {
    text-anchor: end;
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
  summary {
    color: var(--green);
    cursor: pointer;
  }
  details {
    max-height: 240px;
    overflow-y: auto;
  }
  details .kind {
    display: block;
    margin: 2px 0 0 12px;
    text-align: left;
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
