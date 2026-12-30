<script>
  import { onMount } from 'svelte';
  import Hint from '../hud/Hint.svelte';
  import Grip from '../hud/Grip.svelte';
  import { lineup } from '../lib/lineup.js';
  import { showroom } from '../lib/showroom.js';
  import { unpack } from '../lib/site.js';
  import { short } from '../lib/garage.js';
  import { mapFile, remember, remembered } from '../lib/store.svelte.js';
  import { openVehicle } from '../lib/missions.svelte.js';

  /**
   * The org's ships in a 3D hall (lib/showroom.js), a lane per member, all to one scale. `people`: `[{ id, name, note,
   * ships: [vehicle, …] }]`; `info` is drawn for the ship under the pointer; `onperson` when a member's name on the
   * floor is pressed. A ship without a model stands there as a box its size.
   */
  let { people, info, onperson } = $props();

  let floor = $derived(lineup(people));
  const TALL = 600;
  let high = $state(remembered('fleetStage', TALL));
  $effect(() => remember('fleetStage', high));
  let width = $state(0);
  let tall = $state(0);

  let canvas;
  let hall = $state.raw(null);
  let failed = $state(false);
  let point = $state.raw(null);
  onMount(() => {
    const own = (hall = showroom(canvas, { onpoint: (hit) => (point = hit), onpress: ({ ship, lane }) => (ship ? openVehicle(ship.id) : onperson(lane.id)) }));
    failed = !own;
    let gone = false;
    const tried = new Set();
    const pause = (ms) => new Promise((done) => setTimeout(done, ms));
    // Models come a few at a time, nearest lane first. The server allows 60 files a minute: a refused one waits.
    async function fetchModels() {
      while (!gone) {
        const next = floor.lanes.flatMap(({ ships }) => ships).find(({ vehicle }) => vehicle.model && !tried.has(vehicle.id))?.vehicle;
        if (!next) {
          await pause(500); // another filter may ask for more
          continue;
        }
        tried.add(next.id);
        const file = await mapFile(...next.model).catch(() => null);
        const mesh = file?.mesh && (await unpack(file.mesh));
        if (gone) return;
        if (mesh) own.model(next.id, mesh, file.mesh);
        else {
          await pause(20000);
          tried.delete(next.id);
        }
      }
    }
    if (own) for (let i = 0; i < 3; i++) fetchModels();
    return () => ((gone = true), own?.end());
  });
  $effect(() => void (width && tall && hall?.fit(width, tall)));
  $effect(() => void hall?.park(floor, new Map(people.map(({ id, note }) => [id, note])), (vehicle) => short(vehicle.text.name)));

  /** The page must not scroll along: Svelte's wheel listeners are passive. */
  function still(node) {
    const wheel = (event) => event.preventDefault();
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }
</script>

<div class="view" class:hit={point} style:height="{high}px" bind:clientWidth={width} bind:clientHeight={tall} {@attach still}>
  <canvas bind:this={canvas} aria-label="The org's ships in 3D, a lane per member"></canvas>
  {#if point?.ship}<div class="info">{@render info(point.ship, point.lane)}</div>{/if}
  <div class="corner"><Hint text={`All to one scale; the floor's squares are ${floor.grid} m. Drag turns, right-drag moves, the wheel zooms, a double-click starts over. Click a ship to open it, a name for only theirs. Grey boxes: no model yet, true size.`} /></div>
  {#if failed}<p class="dim">No WebGL 2 here: the fleet can't be drawn.</p>{/if}
</div>
<Grip flat label="Resize the fleet" size={() => high} onsize={(px) => (high = Math.max(280, Math.min(1600, Math.round(px))))} onreset={() => (high = TALL)} />

<style>
  .view {
    position: relative;
    overflow: hidden;
    border: 1px solid var(--line);
    cursor: grab;
    user-select: none;
  }
  .view.hit {
    cursor: pointer;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .info {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 230px;
    padding: 6px 9px;
    background: #0b0b0b;
    border: 1px solid var(--line);
    border-left: 3px solid var(--cyan);
    font-size: 13px;
    pointer-events: none;
  }
  .dim {
    position: absolute;
    inset: auto 0 40% 0;
    text-align: center;
    color: var(--grey);
  }
  .corner {
    position: absolute;
    top: 4px;
    right: 4px;
  }
</style>
