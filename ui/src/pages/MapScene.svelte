<script>
  import { onMount, untrack } from 'svelte';
  import { calm } from '../lib/calm.svelte.js';
  import { GAS, afloat, bodyOf, declutter, project, unproject } from '../lib/map.js';
  import { plain } from '../lib/markup.js';
  import { ground, heightAt, lined, relief, settle, struck, tile } from '../lib/planet.js';
  import { drawable, KINDS } from '../lib/site.js';
  import { mapFile } from '../lib/store.svelte.js';
  import { world } from '../lib/world.js';

  /**
   * What the MAP shows for real, under its markers: planets and moons with their ground, and from closer up what stands on
   * them and floats between them. Everything comes in as you get near and goes once you're off, the nearest first; nothing
   * waits for it. `closeUp` loads a place's survey file. `wires` (bodies without a picture, as nets of lines) and `rings` (orbits): `at`, `radius`, `color`; they plot themselves from `since` on (ms, 0 = there already). `skinned`: the bodies drawn here, `near`: the places, for the map to
   * leave out its wireframes and list their insides. `ghost` counts the frames of a flight (0 = none), which are blurred along the way, `sights` and all; `ahead` is the camera it ends at: what's there loads first, and before all else `sought`, the place picked, however far off it still is. `sky`: the system whose sky from the game lies behind it all, null for black. `pick(spot)`: the point drawn at a spot of the view, or null. `rise(place)`: a spot of open ground, `place`, lifted onto it.
   */
  let { camera, width, height, map, drawn, version, closeUp, wires, rings, grids = [], sectors = false, sky = null, since, ghost = 0, ahead = null, sought = null, sights = null, skinned = $bindable([]), near = $bindable([]), pick = $bindable(null), rise = $bindable(null) } = $props();

  const DETAIL = 150; // px from its middle to its edge: from here on its full ground loads
  const FROM = { city: 1 / 500, station: 1 / 100 }; // px a metre: from here on places are drawn, big ones from further
  const CLOSE = 1 / 30; // the rest
  const KEPT = { skins: 14, grounds: 2, sites: 14 };
  const AT_ONCE = 4;
  const AGAIN = 10_000; // ms until something that failed is tried again

  let canvas;
  let stage = $state.raw(null);
  let links = $state.raw(null); // body → its surface file
  let arrived = $state(0); // counts what came in
  const skins = new Map(); // body → { skin, what it's made of (`whole`: `heightAt` in lib/planet.js), link of its ground, used }
  const grounds = new Map(); // body → { used }
  const sites = new Map(); // site file → { place, set, own, doors, names, used, since }
  const busy = new Set();
  let turn = 0;

  onMount(() => {
    stage = world(canvas);
    pick = (spot) => {
      const near = stage?.pick(spot.x / width + 0.5, spot.y / height + 0.5);
      return near == null ? null : unproject(camera, { ...spot, depth: near * camera.scale });
    };
    return () => stage?.end();
  });
  $effect(() => {
    version;
    mapFile('surfaces').then((file) => (links = file)).catch((error) => console.warn('surfaces', error));
  });

  let skies = $state.raw({}); // system → its sky's file; none in older data
  $effect(() => {
    version;
    mapFile('sky').then((file) => (skies = file ?? {})).catch((error) => console.warn('sky', error));
  });
  $effect(() => {
    const link = sky && skies[sky];
    if (!stage) return;
    let gone = false;
    stage.under(null);
    arrived = untrack(() => arrived) + 1;
    if (link)
      mapFile(...link)
        .then(async (file) => file && createImageBitmap(await (await fetch(`data:image/webp;base64,${file.picture}`)).blob()))
        .then((picture) => {
          if (gone || !picture) return;
          stage.under(picture);
          arrived++;
        })
        .catch((error) => console.warn('sky', error));
    return () => (gone = true);
  });

  /** Loads `key` unless it's under way; `work` puts it where it belongs. Tried again later if it can't be had. */
  function fetching(key, work) {
    if (busy.has(key)) return;
    busy.add(key);
    work()
      .then((done) => {
        if (!done) throw new Error('not available');
        busy.delete(key);
      })
      .catch((error) => {
        console.warn('map', key, error);
        setTimeout(() => (busy.delete(key), arrived++), AGAIN);
      })
      .finally(() => arrived++);
  }
  /** Lets go of what was used longest ago. */
  function trim(store, most, drop) {
    if (store.size <= most) return;
    for (const [key, held] of [...store].sort((a, b) => a[1].used - b[1].used).slice(0, store.size - most)) {
      if (held.used === turn) break; // on screen
      drop(held);
      store.delete(key);
    }
  }
  async function dress(id) {
    const file = await mapFile(...links[id]);
    if (!file || !stage) return false;
    const picture = await createImageBitmap(await (await fetch(`data:image/webp;base64,${file.picture}`)).blob());
    const heights = file.heights ? await relief(file.heights) : null;
    skins.set(id, { skin: stage.skin(picture, heights, file.turn), radius: file.radius ?? null, whole: { relief: heights, turn: file.turn }, link: file.ground, used: turn });
    trim(skins, KEPT.skins, ({ skin }) => skin.end());
    lift();
    return true;
  }
  async function refine(id) {
    const file = await mapFile(...skins.get(id).link);
    if (!file) return false;
    const tiles = await Promise.all([...new Set(file.tiles.map(([name]) => name))].map(async (name) => [name, await mapFile(...file.tiles.find(([other]) => other === name))]));
    if (tiles.some(([, one]) => !one)) return false;
    const unpacked = new Map(await Promise.all(tiles.map(async ([name, one]) => [name, await tile(one)])));
    const whole = await ground(file);
    if (!skins.has(id) || !stage) return true;
    const held = skins.get(id);
    held.whole = { ...held.whole, ground: whole, tiles: file.tiles.map(([name]) => unpacked.get(name)) };
    held.skin.detail(whole, held.whole.tiles);
    lift();
    grounds.set(id, { id, used: turn });
    trim(grounds, KEPT.grounds, ({ id }) => {
      const rough = skins.get(id);
      if (!rough) return;
      rough.whole = { relief: rough.whole.relief, turn: rough.whole.turn };
      rough.skin.coarsen();
    });
    return true;
  }
  /** Anew each time ground comes in: whoever stands on it moves along. */
  const lift = () => (rise = (place) => {
    const [body, held] = [map.byId.get(place.parent), skins.get(place.parent)];
    if (!body || !held) return place.at;
    const way = place.pos.map((value) => value / Math.hypot(...place.pos));
    const high = (held.radius ?? body.radius) + heightAt(held.whole, way);
    return way.map((value, axis) => value * high + body.at[axis]);
  });
  const COLORS = Object.fromEntries(Object.entries(KINDS).map(([kind, [, color]]) => [kind, color]));
  const NAMED = ['pad', 'cargo', 'building', 'power', 'defence'];
  const breathe = () => new Promise((done) => setTimeout(done));
  async function build(place) {
    const file = await closeUp(place);
    if (!file || !stage) return false;
    const body = bodyOf(map, place);
    const set = settle(place.id, body && !(file.space && afloat(body, place.at)) ? place.at.map((value, axis) => value - body.at[axis]) : null, file);
    const shapes = [];
    for (const shape of file.shapes) {
      shapes.push(shape && { ...drawable(shape.mesh), color: COLORS[shape.kind] });
      await breathe(); // the map keeps moving meanwhile
    }
    // One name per kind of module, the biggest of each.
    const names = new Map();
    for (const part of set.parts) {
      const { name, kind } = file.shapes[part.shape];
      if (NAMED.includes(kind) && !(names.get(name)?.width >= part.width)) names.set(name, { ...part, name, kind });
    }
    sites.set(place.site[0], { place, set, own: stage.place(shapes, set.land), doors: file.interiors ?? [], names: [...names.values()].sort((a, b) => b.width - a.width), used: turn, since: performance.now() });
    trim(sites, KEPT.sites, ({ own }) => own.end());
    return true;
  }

  // What's in view, and what it still lacks.
  let bodies = $derived(links ? drawn.filter(({ place }) => links[place.id] && !GAS.has(place.id)) : []); // every one in view, however small; gas giants stay wireframes
  /** Whether a ball's rock is in the way from `eye` to `spot`, short of `room` m before it. */
  function walled(ball, eye, spot, room) {
    const way = spot.map((value, axis) => value - eye[axis]);
    const long = Math.hypot(...way);
    const out = eye.map((value, axis) => value - ball.at[axis]);
    const along = way.reduce((sum, value, axis) => sum + (value / long) * out[axis], 0);
    const under = along * along - out.reduce((sum, value) => sum + value * value, 0) + (ball.radius * 0.99) ** 2;
    const hit = under > 0 ? -along - Math.sqrt(under) : -1;
    return hit > 0 && hit < long - room;
  }
  /**
   * Places close enough to the eye to show, the nearest first; one for each file. All around it, not just what the view
   * is pointed at: a turn or a zoom finds them there already.
   */
  function around(camera) {
    if (!map) return [];
    const files = new Map();
    const here = drawn[0]?.place.system;
    const toward = [-Math.sin(camera.yaw) * Math.cos(camera.pitch), -Math.cos(camera.yaw) * Math.cos(camera.pitch), Math.sin(camera.pitch)];
    const eye = camera.target.map((value, axis) => value + (toward[axis] * camera.focal) / camera.scale);
    for (const place of map.places) {
      if (!place.site || place.loose || place.system !== here) continue;
      const reach = sites.get(place.site[0])?.set.wide ?? 1500;
      const away = Math.hypot(...place.at.map((value, axis) => value - eye[axis]));
      if (camera.focal / Math.max(1, away - reach) < (FROM[place.kind] ?? CLOSE)) continue;
      const body = bodyOf(map, place);
      if (body && !GAS.has(body.id) && walled(body, eye, place.at, reach)) continue; // over the horizon
      const held = files.get(place.site[0]);
      if (!held || held.away > away) files.set(place.site[0], { place, body, away });
    }
    return [...files.values()].sort((a, b) => a.away - b.away).slice(0, KEPT.sites);
  }
  let places = $derived(around(camera));
  let coming = $derived(ahead ? around(ahead) : []);
  let grown = $derived(ahead && links ? map.places.filter(({ id, at, radius, system }) => radius * ahead.scale > DETAIL && system === drawn[0]?.place.system && links[id] && !GAS.has(id) && Math.hypot(...at.map((value, axis) => value - ahead.target[axis])) < radius * 2) : []);
  $effect(() => {
    arrived;
    if (!stage) return;
    turn++;
    for (const { place: { id }, size } of [...grown.map((place) => ({ place, size: Infinity })), ...bodies]) {
      const held = skins.get(id);
      if (!held) fetching(id, () => dress(id));
      else {
        held.used = turn;
        if (grounds.has(id)) grounds.get(id).used = turn;
        else if (size > DETAIL && held.link) fetching(`ground ${id}`, () => refine(id));
      }
    }
    // What a flight only passes by isn't worth the wait.
    const first = sought?.site && !sought.loose && sought;
    for (const place of [...(first ? [first] : []), ...(ahead ? coming : places).map(({ place }) => place)]) {
      const held = sites.get(place.site[0]);
      if (held) held.used = turn;
      else if (place === first || [...busy].filter((key) => key.startsWith('site')).length < AT_ONCE) fetching(place.site[0], () => build(place));
    }
    untrack(() => {
      const [skins_, near_] = [bodies.filter(({ place }) => skins.has(place.id)).map(({ place }) => place.id), places.filter(({ place }) => sites.has(place.site[0])).map(({ place }) => ({ id: place.id, doors: sites.get(place.site[0]).doors }))];
      if (skins_.join() !== skinned.join()) skinned = skins_;
      if (near_.map(({ id }) => id).join() !== near.map(({ id }) => id).join()) near = near_;
    });
  });

  // A flight's motion blur: each picture smeared along the way the camera just went, laid over it and fading. At half size: it's a blur anyway.
  const SMEAR = 6; // copies between the last picture and this one
  let trail;
  let went = null; // the camera of the flight's last picture
  function haunt() {
    const old = trail.getContext('2d');
    if (!ghost) {
      if (went) old.clearRect(0, 0, trail.width, trail.height);
      went = null;
      return;
    }
    const [wide, tall] = [Math.ceil(canvas.width / 2), Math.ceil(canvas.height / 2)];
    if (trail.width !== wide || trail.height !== tall) Object.assign(trail, { width: wide, height: tall });
    const px = wide / width;
    old.globalCompositeOperation = 'source-over';
    old.fillStyle = 'rgba(0, 0, 0, 0.16)';
    old.fillRect(0, 0, wide, tall);
    old.globalCompositeOperation = 'lighten';
    // Where what's now in the middle was, and how big.
    const was = went ? project(went, camera.target) : { x: 0, y: 0 };
    const grew = went ? went.scale / camera.scale : 1;
    if (Math.hypot(was.x, was.y) < width && grew > 0.3 && grew < 3) {
      for (let copy = 1; copy <= SMEAR; copy++) {
        const back = copy / SMEAR;
        const size = grew ** back;
        old.globalAlpha = 1 - 0.5 * back;
        old.drawImage(canvas, wide / 2 + was.x * back * px - (wide * size) / 2, tall / 2 + was.y * back * px - (tall * size) / 2, wide * size, tall * size);
      }
    }
    old.globalAlpha = 1;
    // The sights leave theirs too.
    old.lineWidth = 2 * px;
    if (sights) {
      old.strokeStyle = '#00e5ff';
      old.beginPath();
      for (const line of [[sights.x, 0, sights.x, height], [0, sights.y, width, sights.y]]) old.moveTo(line[0] * px, line[1] * px), old.lineTo(line[2] * px, line[3] * px);
      old.stroke();
      old.strokeStyle = '#ffc400';
      for (const frame of sights.frames) old.strokeRect(frame.x * px, frame.y * px, frame.wide * px, frame.tall * px);
    }
    went = camera;
  }

  let star = $derived(map?.places.find(({ kind, system }) => kind === 'star' && system === drawn[0]?.place.system));
  const PRINT = 900; // ms a place takes to print in
  const PLOT = 600; // the lines
  let now = $state(0);
  $effect(() => {
    arrived;
    now;
    if (!stage || !width || !height) return;
    const off = (at) => at.map((value, axis) => value - camera.target[axis]);
    const toward = [-Math.sin(camera.yaw) * Math.cos(camera.pitch), -Math.cos(camera.yaw) * Math.cos(camera.pitch), Math.sin(camera.pitch)];
    const balls = bodies.filter(({ place }) => skins.has(place.id)).map(({ place, depth, size, dot }) => {
      const at = off(place.at);
      const { skin, whole, radius: own } = skins.get(place.id);
      const radius = own ?? place.radius; // the terrain's own: a few hundred metres off for some
      // How high the ground is in the middle of the view.
      const high = size > DETAIL ? struck(whole, radius, at.map((value) => -value), toward) : null;
      const gap = Math.max(0, (camera.focal - depth) / camera.scale); // m from the eye, about
      const round = size > width / 6;
      // Never smaller than its dot: from across the system it is still its picture.
      return { id: place.id, skin, radius: Math.max(radius, (dot * gap) / camera.focal), at, base: high ?? 0, every: round && whole.relief ? lined(1 / camera.scale) : 0 };
    });
    const plotted = calm() ? 1 : Math.min(1, (performance.now() - since) / PLOT);
    let printing = plotted < 1;
    const standing = places.filter(({ place }) => sites.has(place.site[0])).map(({ place, body }) => {
      const { place: held, set, own, since } = sites.get(place.site[0]);
      const share = calm() ? 1 : Math.min(1, (performance.now() - since) / PRINT);
      printing ||= share < 1;
      return { place: own, parts: set.parts, at: off(held.at), axes: set.axes, patch: set.patch, ball: balls.find(({ id }) => id === body?.id), share };
    });
    stage.world({ view: camera, width, tall: height, balls, sites: standing, wires: wires.map((wire) => ({ ...wire, at: off(wire.at) })), rings: rings.map((ring) => ({ ...ring, at: off(ring.at) })), grids: grids.map((grid) => ({ ...grid, at: off(grid.at) })), sectors, star: star && off(star.at), share: plotted });
    haunt();
    if (printing) {
      const frame = requestAnimationFrame((time) => (now = time));
      return () => cancelAnimationFrame(frame);
    }
  });

  // Buildings' names, once there's room for them.
  let names = $derived.by(() => {
    arrived;
    if (camera.scale < 0.25) return [];
    const all = places.flatMap(({ place }) => {
      const held = sites.get(place.site[0]);
      return (held?.names ?? [])
        .filter(({ width }) => width * camera.scale > 26)
        .map((part) => ({ key: `${place.id}:${part.name}`, text: plain(part.name).toUpperCase(), color: COLORS[part.kind], ...project(camera, held.place.at.map((value, axis) => value + part.top[axis])) }));
    });
    // The markers' names keep their spots.
    const marks = places.map(({ place }) => ({ text: plain(place.text.name), ...project(camera, place.at) })).map((mark) => ({ ...mark, x: mark.x - 8 }));
    const free = declutter([...marks, ...all.filter(({ x, y }) => Math.abs(x) < width / 2 && Math.abs(y) < height / 2).map((name) => ({ ...name, y: name.y - 8 }))]);
    return free.filter(({ key }) => key).slice(0, 14);
  });
</script>

<canvas bind:this={canvas}></canvas>
<canvas bind:this={trail} class="ghost"></canvas>
<svg viewBox="{-width / 2} {-height / 2} {width || 1} {height || 1}">
  {#each names as { key, text, color, x, y } (key)}<text style:fill={color} {x} {y}>{text}</text>{/each}
</svg>

<style>
  canvas,
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  /* Only ever adds light, so the new picture stays as it is. */
  .ghost {
    opacity: 0.5;
    mix-blend-mode: lighten;
  }
  text {
    font-size: 12px;
    paint-order: stroke;
    stroke: var(--background);
    stroke-width: 3px;
  }
</style>
