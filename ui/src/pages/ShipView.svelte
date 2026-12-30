<script>
  import { onMount, untrack } from 'svelte';
  import { pinch } from '../lib/pinch.js';
  import { anchored, project, unproject } from '../lib/map.js';
  import { boxOf, drawable, nice } from '../lib/site.js';
  import { scene } from '../lib/scene.js';

  /**
   * One vehicle's model (server/data/vehicles.py) or crate's (crates.py), drawn like the map's buildings (lib/scene.js):
   * flat orange solids with outlines. Left drag turns it, right drag moves it, the wheel zooms.
   * `mesh` comes unpacked (`unpack` in lib/site.js). Keyed by the vehicle, so it never changes here.
   */
  let { mesh, packed } = $props();

  const START = { yaw: -Math.PI * 0.8, pitch: 0.42 };
  const { part, half, middle } = untrack(() => {
    const part = { shape: 0, x: 0, y: 0, z: 0, turn: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], base: 0 };
    part.box = boxOf(part, packed);
    part.width = Math.max(...packed.size);
    const middle = [0, 1, 2].map((axis) => (part.box.low[axis] + part.box.high[axis]) / 2);
    return { part, half: Math.hypot(...packed.size) / 2 + 1, middle };
  });

  // A crate's steps are centimetres: outlines from smaller jumps than a building's.
  const edge = untrack(() => Math.min(0.12, Math.max(...packed.size) * 0.012));

  let width = $state(0);
  let tall = $state(0);
  let canvas;
  let stage3d = null;
  let failed = $state(false);
  let camera = $state.raw({ ...START, target: middle, scale: 1 });
  // Scale 1 fits the model as it stands at first.
  const [across, high] = untrack(() => {
    const flat = { ...START, target: middle, scale: 1 };
    let [x, y] = [0, 0];
    for (let at = 0; at < mesh.points.length; at += 3) {
      const spot = project(flat, [mesh.points[at], mesh.points[at + 1], mesh.points[at + 2]]);
      [x, y] = [Math.max(x, Math.abs(spot.x)), Math.max(y, Math.abs(spot.y))];
    }
    return [x * 2, y * 2];
  });
  let fit = $derived(Math.max(0.01, Math.min(width / across, tall / high) * 0.92));
  let view = $derived({ ...camera, scale: camera.scale * fit });
  let bar = $derived(nice(90 / (view.scale || 1)));

  onMount(() => {
    stage3d = scene(canvas, { drawn: [part], shapes: [{ ...drawable(mesh), color: '#ff9900' }] });
    failed = !stage3d;
    return () => stage3d?.end();
  });
  $effect(() => {
    if (!stage3d || !width) return;
    stage3d.draw({ view, width, tall, half, edge });
  });

  // Same handling as Interior.svelte: what's under the pointer stays under it.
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
    const point = hit(spot) ?? camera.target;
    drag = { x: event.clientX, y: event.clientY, point, spot: project(view, point), camera, pan: event.button === 2 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event) {
    if (!drag) return;
    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
    const pitch = Math.min(Math.PI / 2, Math.max(-Math.PI / 2, drag.camera.pitch + dy * 0.006));
    const turned = drag.pan ? camera : { ...camera, yaw: drag.camera.yaw + dx * 0.006, pitch };
    const spot = drag.pan ? { ...drag.spot, x: drag.spot.x + dx, y: drag.spot.y + dy } : drag.spot;
    camera = { ...turned, target: anchored({ ...turned, scale: view.scale }, drag.point, spot) };
  }
  let held = null; // what two fingers landed on
  /** Wheel listener by hand: Svelte's are passive, and the page would scroll too. */
  function zooms(node) {
    const wheel = (event) => {
      event.preventDefault();
      const at = pointer(event, node);
      const point = event.by && !event.first && held ? held : (hit(at) ?? unproject(view, { ...at, depth: 0 }));
      held = point;
      const scale = Math.min(30, Math.max(0.5, camera.scale * Math.exp(-event.deltaY * 0.0015)));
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
  class="view"
  bind:clientWidth={width}
  bind:clientHeight={tall}
  {@attach zooms}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={() => (drag = null)}
  onpointercancel={() => (drag = null)}
  ondblclick={() => (camera = { ...START, target: middle, scale: 1 })}
  oncontextmenu={(event) => event.preventDefault()}
>
  <canvas bind:this={canvas}></canvas>
  <svg viewBox="{-width / 2} {-tall / 2} {width || 1} {tall || 1}">
    <g transform="translate({-width / 2 + 8} {tall / 2 - 12})">
      <path class="rule" d="M0 -4V0H{bar * view.scale}V-4" />
      <text x={bar * view.scale + 6} y="4">{bar} m</text>
    </g>
  </svg>
  {#if failed}<p class="dim">No WebGL 2 here: the model can't be drawn.</p>{/if}
</div>

<style>
  .view {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 260px;
    overflow: hidden;
    cursor: grab;
    touch-action: none;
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
  .rule {
    fill: none;
    stroke: var(--orange);
    stroke-width: 1;
  }
  text {
    fill: var(--orange);
    font-size: 11px;
  }
  .dim {
    position: absolute;
    inset: auto 0 40% 0;
    text-align: center;
    color: var(--grey);
  }
</style>
