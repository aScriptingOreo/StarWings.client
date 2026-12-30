<script>
  import { onMount } from 'svelte';
  import Hint from '../hud/Hint.svelte';
  import Grip from '../hud/Grip.svelte';
  import { lineup } from '../lib/lineup.js';
  import { showroom } from '../lib/showroom.js';
  import { unpack } from '../lib/site.js';
  import { short } from '../lib/garage.js';
  import { readyModel, roughShips, shipModel } from '../lib/models.js';
  import { remember, remembered } from '../lib/store.svelte.js';
  import { openVehicle } from '../lib/missions.svelte.js';
  import { lasting } from '../lib/calm.svelte.js';

  /**
   * The org's ships in a 3D hall (lib/showroom.js), a lane per member or one for all, to one scale. `people`: `[{ id, name, note,
   * flag, ships }]` as `lineup` takes them, `beside`: small lanes share a row; `info` is drawn for the ship under the pointer, `facts(vehicle)` is what its sign on the floor says (lib/sign.js); `onperson` when a member's name on the
   * floor is pressed. A ship without any model stands there as a box its size. While `filter` stays the same, a change is
   * someone's hangar changing: ships fly in and out, and a line says whose. `lows` links the file of rough copies, drawn until a
   * ship's model is there.
   */
  let { people, info, facts, lows, filter, sort, beside = false, onperson } = $props();

  let floor = $derived(lineup(people, beside));
  const TALL = 600;
  let high = $state(remembered('fleetStage', TALL));
  $effect(() => remember('fleetStage', high));
  let width = $state(0);
  let tall = $state(0);

  let canvas;
  let hall = $state.raw(null);
  let failed = $state(false);
  let walking = $state(false);
  const tried = new Set();
  let point = $state.raw(null);
  onMount(() => {
    const own = (hall = showroom(canvas, { onpoint: (hit) => (point = hit), onpress: ({ ship, lane }) => (ship ? openVehicle(ship.id) : onperson(lane.id)), onwalk: (on) => (walking = on) }));
    failed = !own;
    let gone = false;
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
        const model = await shipModel(next).catch(() => null);
        if (gone) return;
        if (model) own.model(next, model.mesh, model);
        else {
          await pause(20000);
          tried.delete(next.id);
        }
      }
    }
    if (own) for (let i = 0; i < 3; i++) fetchModels();
    return () => ((gone = true), own?.end());
  });
  let rough = $state.raw({});
  $effect(() => {
    if (lows) roughShips(lows).then((ships) => (rough = ships), (error) => console.error('rough ships', error));
  });
  const sketched = new Set();
  // What is in memory already stands there at once; rough copies for the rest.
  $effect(() => {
    for (const { vehicle } of floor.lanes.flatMap(({ ships }) => ships)) {
      if (!hall || tried.has(vehicle.id)) continue;
      const model = readyModel(vehicle);
      if (model) {
        tried.add(vehicle.id);
        hall.model(vehicle, model.mesh, model);
        continue;
      }
      if (!rough[vehicle.id] || sketched.has(vehicle.id)) continue;
      sketched.add(vehicle.id);
      const shape = rough[vehicle.id];
      unpack(shape).then((mesh) => hall.model(vehicle, mesh, shape, true));
    }
  });
  $effect(() => void (width && tall && hall?.fit(width, tall)));
  let news = $state.raw([]); // [{ key, name, text, came }], newest last
  let last = null;
  let count = 0;
  const SHOWN = 8000;
  $effect(() => {
    const [live, stay] = [last?.filter === filter, last?.sort === sort];
    last = { filter, sort };
    hall?.park(floor, new Map(people.map(({ id, note }) => [id, note])), facts, { live, stay: live && stay, ms: live ? lasting(1200) : 0 }).then((changed) => {
      if (!changed?.length) return;
      const said = changed.map(({ name, vehicles, came }) => ({ key: ++count, name, came, text: vehicles.length > 3 ? `${vehicles.length} ships` : vehicles.map((vehicle) => short(vehicle.text.name)).join(', ') }));
      news = [...news, ...said].slice(-5);
      setTimeout(() => (news = news.filter((one) => !said.includes(one))), SHOWN);
    });
  });

  /** The page must not scroll along: Svelte's wheel listeners are passive. */
  function still(node) {
    const wheel = (event) => event.preventDefault();
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }
</script>

<div class="view" class:hit={point} style:height="{high}px" bind:clientWidth={width} bind:clientHeight={tall} {@attach still}>
  <canvas bind:this={canvas} aria-label="The org's ships in 3D"></canvas>
  {#if point?.ship}<div class="info">{@render info(point.ship, point.lane)}</div>{/if}
  <div class="corner"><Hint text={`All to one scale; the floor's squares are ${floor.grid} m. Drag turns, right-drag moves, the wheel zooms, down to the floor: there you walk (W A S D, Shift runs, drag to look, wheel out to take off). A double-click starts over. Click a ship to open it, a name for only theirs. Colours are the classes above; the numbers on the floor are of stock ships, power counted in Gladiuses. Rough ones: the model is still loading. Plain boxes: no model, true size.`} /></div>
  <div class="news" role="status">{#each news as { key, name, text, came } (key)}<span class:came><b>{came ? '+' : '−'}</b> {name}: {text}</span>{/each}</div>
  {#if walking}<div class="walking">W A S D WALK · SHIFT RUN · DRAG LOOK · WHEEL OUT TO TAKE OFF</div>{/if}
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
  .news {
    position: absolute;
    left: 8px;
    bottom: 8px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    pointer-events: none;
  }
  .news span {
    padding: 2px 9px;
    background: #0b0b0b;
    border-left: 3px solid var(--red);
    color: var(--white);
    font-size: 15px;
  }
  .news b {
    color: var(--red);
  }
  .news .came {
    border-left-color: var(--green);
  }
  .news .came b {
    color: var(--green);
  }
  .walking {
    position: absolute;
    right: 8px;
    bottom: 8px;
    padding: 1px 9px;
    background: #0b0b0b;
    border-left: 3px solid var(--orange);
    color: var(--amber);
    font-size: 13px;
    pointer-events: none;
  }
  .corner {
    position: absolute;
    top: 4px;
    right: 4px;
  }
</style>
