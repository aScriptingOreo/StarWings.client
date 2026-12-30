<script>
  import { onMount, untrack } from 'svelte';
  import Rail from '../hud/Rail.svelte';
  import Tag from '../hud/Tag.svelte';
  import { coarse, pinch } from '../lib/pinch.js';
  import { anchored, declutter, project, unproject } from '../lib/map.js';
  import { plain } from '../lib/markup.js';
  import { blink, typing } from '../lib/mapfx.js';
  import { boxOf, drawable, extent, framing, inside, nice, within } from '../lib/site.js';
  import { scene } from '../lib/scene.js';

  /**
   * The inside of a building (server/data/interiors.py), cut open like a doll's house: all of it, one wing,
   * or one floor of a wing; a wing's floors can be pulled apart. Same camera and drawing as the map.
   * `shapes` come unpacked (`mesh`).
   */
  let { name, shapes, wings, onback } = $props();

  const CUT = 2.6; // m above a floor where it's cut open
  const UNDER = 1.2; // m below it that still belong to it
  const LABELS = 26;
  const FAR = 1000; // m, half the way across
  const TILT = { yaw: Math.PI / 4, pitch: 0.615 }; // isometric

  // The building never changes under this component: the map keys it.
  const { drawn, parted, half } = untrack(() => {
    const drawn = inside(wings);
    for (const part of drawn) {
      part.box = boxOf(part, shapes[part.shape]);
      part.width = Math.max(...[0, 1, 2].map((axis) => part.box.high[axis] - part.box.low[axis])) + 0.1;
      part.base = 0;
    }
    const parted = wings.map((wing, index) => {
      const own = drawn.filter((part) => part.wing === index);
      const floors = wing.floors.map((level) => level + wing.at[2]);
      const spots = (list) => list.map(([text, ...spot]) => [text, ...within(wing)(spot)]);
      // Where most of it is: a stray piece far off doesn't move its name.
      const middle = [0, 1, 2].map((axis) => own.map((part) => (part.box.low[axis] + part.box.high[axis]) / 2).sort((a, b) => a - b)[own.length >> 1]);
      const across = Math.max(...[0, 1].map((axis) => Math.max(...own.map(({ box }) => box.high[axis])) - Math.min(...own.map(({ box }) => box.low[axis])))) / 2;
      return { ...wing, index, floors, across, middle, rooms: spots(wing.labels), calls: spots(wing.stops) };
    });
    return { drawn, parted, half: extent(drawn.map((part) => part.box)).half };
  });
  const title = ({ id }) => id.replace(/^layout_int_|_\d+$/g, '').replace(/_/g, ' ').toUpperCase();

  // What it opens on: all of it, or the first wing if it's the only one or they stand kilometres apart (a city's).
  const first = untrack(() => (parted.length === 1 || half > FAR ? parted[0] : null));
  let chosen = $state.raw(first); // a wing, or null for all of it
  let floor = $state(null); // one of its levels, or null for all of them
  let apart = $state(false);
  let width = $state(0);
  let tall = $state(0);
  let canvas;
  let stage3d = null;
  let failed = $state(false); // no WebGL 2 here
  /** What's drawn: slices `low` to `high` of a wing (of all, without one), each moved up by `lift`. */
  let bands = $derived.by(() => {
    const slice = (wing, level, lift = 0) => ({ wing: wing.index, low: level - UNDER, high: level + CUT, lift });
    // A wing without floors (a cave) is whole, but you see through its ceiling. Every module of the rest is cut open above its own floors (`stands`), up to the next one; those without at the wing's.
    const cut = (wing) => {
      if (!wing.floors.length) return [{ wing: wing.index, low: -1e6, high: 1e6, lift: 0, open: true }];
      return drawn.filter((part) => part.wing === wing.index).flatMap((part) => {
        const own = shapes[part.shape].stands?.map((level) => part.z + level);
        const levels = own ?? wing.floors.filter((level) => part.box.low[2] < level + CUT && part.box.high[2] > level - UNDER);
        if (!levels.length) return part.box.low[2] > wing.floors.at(-1) ? [] : [{ wing: wing.index, part, low: -1e6, high: 1e6, lift: 0 }];
        return levels.map((level, index) => ({ wing: wing.index, part, low: index || level - part.box.low[2] > 8 ? level - UNDER : -1e6, high: Math.min(level + CUT, (levels[index + 1] ?? Infinity) - UNDER), lift: 0 }));
      });
    };
    if (!chosen) return parted.flatMap(cut);
    if (floor !== null) return [slice(chosen, floor)];
    if (!apart || chosen.floors.length < 2) return cut(chosen);
    const gap = chosen.across * 0.75;
    return chosen.floors.map((level, index) => slice(chosen, level, (index - (chosen.floors.length - 1) / 2) * gap - (level - chosen.middle[2])));
  });
  /** The camera on what `bands` draws, from the corner, all of it in view. `room`: half of what it takes up across and down. */
  function framed(bands) {
    const seen = bands.flatMap((band) => (band.part ? [band.part] : drawn).filter(({ wing, box }) => wing === band.wing && box.high[2] > band.low && box.low[2] < band.high).map((part) => [part, band]));
    return { ...framing(TILT, seen, shapes), scale: 1 };
  }
  let camera = $state.raw(untrack(() => framed(bands)));
  // The list covers the left edge; without the room for it, it folds to a rail there.
  let narrow = $derived(width > 0 && width < 700);
  let listing = $state(false);
  let fit = $derived(Math.max(0.01, Math.min((width - (narrow ? 56 : 380)) / 2 / camera.room[0], tall / 2 / camera.room[1]) * 0.94));
  let view = $derived({ ...camera, scale: camera.scale * fit });

  onMount(() => {
    stage3d = scene(canvas, { drawn, shapes: shapes.map((shape) => shape && { ...drawable(shape.mesh), color: '#ff9900' }) });
    failed = !stage3d;
    return () => stage3d?.end();
  });
  $effect(() => {
    if (!stage3d || !width) return;
    stage3d.draw({ view, width, tall, half, bands });
  });

  /** A spot of a wing where it's drawn now, or null. */
  function shown(wing, [x, y, z]) {
    const band = bands.find((one) => one.wing === wing.index && z > one.low - 0.5 && z < one.high + 2);
    return band && project(view, [x, y, z + band.lift]);
  }
  let labels = $derived.by(() => {
    if (!chosen) return parted.length === 1 ? [] : declutter(parted.map((wing) => ({ key: wing.id, text: title(wing), color: '#ffffff', ...project(view, [wing.middle[0], wing.middle[1], wing.middle[2]]) })));
    const of = (list, color, mark) =>
      list.map(([text, x, y, z], index) => ({ key: `${mark}${index}`, text: `${mark}${plain(text.name).toUpperCase()}`, color, at: shown(chosen, [x, y, z]) })).filter(({ at }) => at);
    return declutter([...of(chosen.rooms, '#39ff14', ''), ...of(chosen.calls, '#00e6ff', 'LIFT · ')].map((label) => ({ ...label, ...label.at })))
      .filter(({ x, y }) => Math.abs(x) < width / 2 && Math.abs(y) < tall / 2)
      .slice(0, LABELS);
  });
  /** Lift shafts: lines through the stops that lie over one another. */
  let shafts = $derived.by(() => {
    const found = new Map();
    for (const [, x, y, z] of floor === null ? (chosen?.calls ?? []) : []) {
      const key = [...found.keys()].find(([a, b]) => Math.hypot(a - x, b - y) < 3) ?? [x, y];
      found.set(key, [...(found.get(key) ?? []), [x, y, z]]);
    }
    return [...found.values()]
      .map((stops) => stops.sort((a, b) => a[2] - b[2]).map((stop) => shown(chosen, stop)).filter(Boolean))
      .filter((stops) => stops.length > 1)
      .map((stops) => `M${stops.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`);
  });
  let bar = $derived(nice(110 / (view.scale || 1)));
  const high = (wing, level) => `${level - wing.at[2] >= 0 ? '+' : ''}${Math.round(level - wing.at[2])} m`;

  /** What the game calls a floor, where it does. */
  const called = (wing, level) =>
    [...wing.rooms, ...wing.calls].find(([text, , , z]) => /level|floor|deck/i.test(text.name) && z > level - UNDER && z < level + CUT)?.[0].name ?? '';

  function pick(wing, level = null, pulled = false) {
    chosen = wing;
    floor = level;
    apart = pulled;
    camera = framed(bands);
  }

  // `?wing=lab&floor=-24` or `&apart` (previews).
  const preset = new URLSearchParams(location.search);
  untrack(() => {
    const wing = import.meta.env.DEV && preset.has('wing') && parted.find(({ id }) => id.includes(preset.get('wing')));
    if (!wing) return;
    const level = preset.has('floor') ? wing.floors.find((one) => Math.round(one - wing.at[2]) === Number(preset.get('floor'))) : null;
    pick(wing, level ?? null, preset.has('apart'));
  });

  // Left drag turns around the spot under the pointer, right drag moves it along, the wheel zooms in on it.
  let drag = $state.raw(null);
  const pointer = (event, node) => {
    const box = node.getBoundingClientRect();
    return { x: event.clientX - box.left - width / 2, y: event.clientY - box.top - tall / 2 };
  };
  function hit(spot) {
    const near = stage3d?.pick(spot.x / width + 0.5, spot.y / tall + 0.5, half);
    return near == null ? null : unproject(view, { ...spot, depth: near * view.scale });
  }
  function down(event) {
    const spot = pointer(event, event.currentTarget);
    const point = hit(spot) ?? hit({ x: 0, y: 0 }) ?? camera.target;
    drag = { x: event.clientX, y: event.clientY, point, spot: project(view, point), camera, pan: event.button === 2 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event) {
    if (!drag) return;
    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
    const pitch = Math.min(Math.PI / 2, Math.max(0.12, drag.camera.pitch + dy * 0.006));
    const turned = drag.pan ? camera : { ...camera, yaw: drag.camera.yaw + dx * 0.006, pitch };
    const spot = drag.pan ? { ...drag.spot, x: drag.spot.x + dx, y: drag.spot.y + dy } : drag.spot;
    camera = { ...turned, target: anchored({ ...turned, scale: view.scale }, drag.point, spot) };
  }
  let held = null; // what two fingers landed on
  /** Wheel listener by hand: Svelte's are passive, and the page would scroll too. */
  function zooms(node) {
    const wheel = (event) => {
      event.preventDefault();
      if (event.deltaY > 0 && camera.scale <= 0.5) {
        const whole = first ? chosen === first && floor === null && !apart : !chosen;
        return whole ? onback() : pick(first);
      }
      const at = pointer(event, node);
      const point = event.by && !event.first && held ? held : (hit(at) ?? unproject(view, { ...at, depth: 0 }));
      held = point;
      const scale = Math.min(40, Math.max(0.5, camera.scale * Math.exp(-event.deltaY * 0.0015)));
      const spot = project(view, point);
      camera = { ...camera, scale, target: anchored({ ...camera, scale: scale * fit }, point, { x: spot.x + (event.dx ?? 0), y: spot.y + (event.dy ?? 0), depth: (spot.depth * scale * fit) / view.scale }) };
      drag = null;
    };
    node.addEventListener('wheel', wheel, { passive: false });
    const apart = pinch(node);
    return () => (apart(), node.removeEventListener('wheel', wheel));
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="interior"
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
    {#each shafts as shaft, index (index)}<path class="shaft" d={shaft} />{/each}
    {#each labels as label, index (label.key)}
      <g transform="translate({label.x.toFixed(1)} {label.y.toFixed(1)})" style:--c={label.color}>
        <path class="mark" in:blink|global={{ delay: index * 40 }} d="M-3 0L0 -3L3 0L0 3Z" />
        <text in:typing|global={{ delay: index * 40 + 150 }} x="7" y="4">{label.text}</text>
      </g>
    {/each}
    <g transform="translate({-width / 2 + (narrow ? 34 : 8)} {tall / 2 - 26})">
      <path class="rule" d="M0 -4V0H{bar * view.scale}V-4" />
      <text class="n" x={bar * view.scale + 6} y="4">{bar} m</text>
    </g>
  </svg>
  <!-- Panels keep their own clicks. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  {#if narrow}<div class="edge" onpointerdown={(event) => event.stopPropagation()}><Rail title="INTERIOR" color="var(--amber)" open={listing} onclick={() => (listing = !listing)} /></div>{/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="info" class:narrow class:shut={narrow && !listing} onpointerdown={(event) => event.stopPropagation()}>
    <Tag text="INTERIOR" color="var(--amber)" />
    <b>{plain(name)}</b>
    {#if failed}<span class="dim">Interiors need WebGL 2, which this PC doesn't offer.</span>{/if}
    <button onclick={onback}>BACK</button>
    {#if !first}<button class="row" aria-pressed={!chosen} onclick={() => pick(null)}>WHOLE PLACE</button>{/if}
    {#each parted as wing (wing.id)}
      {#if parted.length > 1}<button class="row" aria-pressed={chosen === wing} onclick={() => pick(wing)}>{title(wing)}</button>{/if}
      {#if (chosen === wing || parted.length === 1) && wing.floors.length > 1}
        <div class="floors">
          <button class="row" aria-pressed={chosen === wing && floor === null && !apart} onclick={() => pick(wing)}>ALL FLOORS</button>
          <button class="row" aria-pressed={floor === null && apart} onclick={() => pick(wing, null, true)}>PULL APART</button>
          {#each [...wing.floors].reverse() as level (level)}
            <button class="row" aria-pressed={floor === level} onclick={() => pick(wing, level)}>{high(wing, level)}{#if called(wing, level)}<i>{plain(called(wing, level)).toUpperCase()}</i>{/if}</button>
          {/each}
        </div>
      {/if}
    {/each}
  </div>
  <span class="hint">{coarse ? 'DRAG turn · TWO FINGERS move and zoom, out to leave' : 'DRAG turn around the pointer · RIGHT-DRAG move · WHEEL zoom on it, out to leave'}</span>
</div>

<style>
  .interior {
    position: absolute;
    inset: 0;
    background: var(--background);
    cursor: grab;
    touch-action: none;
  }
  .interior:active {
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
  .mark {
    fill: var(--c);
  }
  .shaft {
    fill: none;
    stroke: var(--cyan);
    stroke-dasharray: 5 4;
    opacity: 0.7;
  }
  .rule {
    fill: none;
    stroke: var(--orange);
  }
  .n {
    fill: var(--orange);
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
    max-height: calc(100% - 40px);
    overflow-y: auto;
    padding: 5px 8px;
    background: var(--panel);
    border-left: 3px solid var(--amber);
    font-size: 14px;
    cursor: default;
  }
  .edge {
    position: absolute;
    inset: 0 auto 0 0;
    display: flex;
    background: var(--background);
  }
  .edge > :global(.rail:not(:disabled)) {
    width: 26px;
    margin: 0;
  }
  .narrow {
    left: 28px;
  }
  .shut {
    display: none;
  }
  .narrow ~ .hint {
    left: 32px;
  }
  .info b {
    font-size: 17px;
  }
  .floors {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    margin-left: 12px;
  }
  .row {
    padding: 0 6px;
    border: none;
    border-left: 3px solid var(--off);
    background: transparent;
    color: var(--grey);
    font-size: 13px;
  }
  .row[aria-pressed='true'] {
    border-left-color: var(--orange);
    color: var(--orange);
  }
  .row i {
    margin-left: 8px;
    font-style: normal;
    color: var(--green);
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
