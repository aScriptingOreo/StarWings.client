<script module>
  // Where the log last placed you, kept while its newer codes (mission beacons) name no known place.
  let last = null;
  // Where each pilot was before their jump, and when its last reading came (memberId → place id, `{ jump, at }`).
  const origins = new Map();
  const heard = new Map();
</script>

<script>
  import { tick, untrack } from 'svelte';
  import NoData from './NoData.svelte';
  import Notice from '../hud/Notice.svelte';
  import Deposits from './Deposits.svelte';
  import Interior from './Interior.svelte';
  import MapScene from './MapScene.svelte';
  import Search from '../hud/Search.svelte';
  import Sure from '../hud/Sure.svelte';
  import Tag from '../hud/Tag.svelte';
  import { coarse, pinch } from '../lib/pinch.js';
  import { plain } from '../lib/markup.js';
  import Jump, { load as loadVehicles } from '../hud/Jump.svelte';
  import Sun from '../hud/Sun.svelte';
  import Menu from '../hud/Menu.svelte';
  import Badge from '../hud/Badge.svelte';
  import ShipIcon from '../hud/ShipIcon.svelte';
  import { SIZE } from '../lib/shipicons.js';
  import { along, chevrons, clock as countdown, convoys, heading, online, running, seat, vessels } from '../lib/pilots.js';
  import { flown } from '../lib/quantum.js';
  import { clock as time } from '../lib/clock.svelte.js';
  import HangarClock from '../hud/HangarClock.svelte';
  import { PLACE as EXEC } from '../lib/hangar.js';
  import { askHangar } from '../lib/hangar.svelte.js';
  import { sector, sectorsIn } from '../lib/sectors.js';
  import { GAS, add, afloat, anchored, bodyOf, called, central, centred, chain, closeness, declutter, distance, facing, focused, footed, groundCode, index, length, level, locate, merge, ordered as orderedAt, project, resolve, sectorAt, spun, stand, systemOf, touch, unproject, within } from '../lib/map.js';
  import { familiesOf, furnish, terrain, unpack } from '../lib/site.js';
  import { calm, lasting } from '../lib/calm.svelte.js';
  import { blink, typing } from '../lib/mapfx.js';
  import { context } from '../lib/radio.svelte.js';
  import { arrived, blip, clunk, motor } from '../lib/servo.js';
  import { spotSays } from '../lib/spot.svelte.js';
  import { answerRally, goal as lead, led, marking, nameOf, whereabouts } from '../lib/goal.svelte.js';
  import { plotted } from '../lib/route.js';
  import Pane from '../hud/Pane.svelte';
  import { app, call, gameData, logShards, mapFile, popped, setExactSpot, remember, remembered, remote } from '../lib/store.svelte.js';
  import { indexed, placesOf, rocksAt } from '../lib/mining.js';
  import { jump, openBreak, percent } from '../lib/missions.svelte.js';
  import { MARKS, elsewhere, mark } from '../lib/board.js';
  import Notes from './Notes.svelte';
  import { board } from '../lib/board.svelte.js';
  import { notes } from '../lib/notes.svelte.js';
  import { hhmm, level as gauge, mode, placeText, shortShard } from '../lib/hud.js';
  import { hotkeyText } from '../lib/radio.js';
  import { nav } from '../lib/nav.svelte.js';

  // One map from the whole system down to a single building: MapScene draws the planets and what stands on them, the markers
  // go over it. Places and their positions come from the game files (map files, from the server: the systems at
  // once, each body's places, its ground and each place's buildings when you get to them); your own spot
  // is the last place Game.log named, with altitude and heading from telemetry. The game shares no
  // coordinates, so between two named places the pin stays on the last one.
  let map = $state.raw(null);
  let loading = $state(true); // no verdict on missing data until the first load is over
  let version = $derived(app.view.dataVersion);
  $effect(() => {
    load(version)
      .catch((error) => console.error('map_file', error))
      .finally(() => (loading = false));
  });
  let systems = {}; // id → system file
  let bodies = {}; // id → body file
  let asked = new Map(); // body → its file on the way, or there
  let shapes = {}; // links to the buildings several places share, by family
  async function load(now) {
    const root = await mapFile('map');
    if (now === version) shapes = root?.shapes ?? {};
    const files = await Promise.all(Object.entries(root?.systems ?? {}).map(async ([id, link]) => [id, await mapFile(...link)]));
    if (now !== version) return; // a newer pack came in meanwhile
    systems = Object.fromEntries(files.filter(([, file]) => file));
    bodies = {};
    asked = new Map();
    map = Object.keys(systems).length ? index(merge(systems, bodies)) : null;
  }
  /** Fetches what's on a body, once; its markers then print in. */
  function need(body) {
    const link = Object.values(systems).find((file) => file.bodies[body])?.bodies[body];
    if (link && !asked.has(body)) asked.set(body, needed(body, link));
    return asked.get(body);
  }
  async function needed(body, link) {
    const now = version;
    const file = await mapFile(...link);
    if (now !== version) return;
    if (!file) return void setTimeout(() => asked.delete(body), 10_000); // offline: try again later
    bodies[body] = file;
    map = index(merge(systems, bodies));
    if (phase !== 'wires') points();
  }

  // The inside of a building: its file is named by its place's (`interiors`), or by `?interior=` (previews).
  let interior = $state.raw(null); // { name, shapes, wings }
  let opening = $state.raw(null); // { file, failed }
  async function openInterior(link, name) {
    const mine = (opening = { file: link[0], failed: false });
    const loaded = await (async () => {
      const file = await mapFile(...link);
      return file && { name, wings: file.wings, shapes: await Promise.all(file.shapes.map(async (shape) => ({ ...shape, mesh: await unpack(shape) }))) };
    })().catch((error) => void console.warn('interior', link, error));
    if (opening !== mine) return;
    opening = loaded ? null : { ...mine, failed: true };
    interior = loaded ?? null;
  }
  // What the layer under the markers shows: bodies with their ground, places with their buildings, and the point at a spot of the view.
  let skinned = $state.raw([]);
  let near = $state.raw([]);
  let pick = $state.raw(null);
  let rise = $state.raw(null);
  /** Where a place is drawn: spots of open ground (marks, pilots on the move) lie on the ground, not at the body's radius. */
  const spotOf = (place) => (place.ground === true && rise?.(place)) || place.at;
  async function closeUp(place) {
    const file = await mapFile(...place.site);
    if (!file) return null;
    const families = familiesOf(file).filter((family) => shapes[family]);
    const shared = Object.fromEntries(await Promise.all(families.map(async (family) => [family, await mapFile(...shapes[family])])));
    const full = furnish(file, shared);
    const meshes = await Promise.all(full.shapes.map(async (shape) => shape && { ...shape, mesh: await unpack(shape) }));
    return { id: place.id, ...full, shapes: meshes, terrain: full.terrain ? await terrain(full.terrain) : null };
  }

  const SYSTEMS = [
    ['stanton', 'STANTON'],
    ['pyro', 'PYRO'],
    ['nyx', 'NYX'],
  ];
  // Kinds the filter row turns on and off; bodies always show.
  const LAYERS = [
    ['city', 'CITIES'],
    ['station', 'STATIONS'],
    ['outpost', 'OUTPOSTS'],
    ['lagrange', 'LAGRANGE'],
    ['jump', 'JUMP POINTS'],
    ['asteroid', 'ASTEROIDS'],
  ];
  const LIGHT = '#b4b4b4'; // grey itself marks a layer that's off
  const COLORS = {
    star: 'var(--amber)',
    planet: 'var(--orange)',
    moon: 'var(--orange)',
    city: 'var(--white)',
    station: 'var(--green)',
    jump: 'var(--cyan)',
    lagrange: LIGHT,
    outpost: 'var(--amber)',
    asteroid: LIGHT,
    poi: 'var(--amber)',
  };
  // Label priority when names would overlap.
  const RANK = ['star', 'planet', 'city', 'station', 'jump', 'moon', 'lagrange', 'poi', 'outpost', 'asteroid'];

  let layers = $state(remembered('mapLayers', ['city', 'station', 'outpost', 'lagrange', 'jump']));
  $effect(() => remember('mapLayers', layers));
  const toggle = (kind) => (layers = layers.includes(kind) ? layers.filter((other) => other !== kind) : [...layers, kind]);
  // Places the game keeps off its own star map (Onyx facilities, Lazarus complexes, spare Lagrange points).
  let hidden = $state(remembered('mapHidden', true));
  $effect(() => remember('mapHidden', hidden));
  let sectors = $state(remembered('mapSectors', false)); // the grid of lib/sectors.js
  $effect(() => remember('mapSectors', sectors));
  let sky = $state(remembered('mapSky', true)); // the game's own, behind everything
  $effect(() => remember('mapSky', sky));

  // You.
  let presence = $derived(app.view.local.presence);
  let hud = $derived(app.view.local.hud);
  let found = $derived(
    map && stand(map, hud, presence, { system: last && locate(map, last)?.system }),
  );
  $effect(() => {
    if (found) last = found.id;
  });
  let you = $derived(found ?? (map && last ? locate(map, last) : null));
  // Deep space: the log only names the system.
  let drifting = $derived(systemOf(presence.placeCode));
  // Your jurisdiction says nothing about where you're going.
  let bound = $derived(map && resolve(map, presence.qtCode, { system: you?.system }));
  let altitude = $derived(hud?.type === 'Ship' && hud.altitude != null ? hud.altitude : null);

  // View.
  const preset = new URLSearchParams(location.search); // `?focus=stanton1` (previews)
  const TILT = 0.6;
  let system = $state('stanton');
  let pose = $state.raw({ target: [0, 0, 0], yaw: 0.5, pitch: TILT, scale: 1e-8 });
  // In perspective: the eye stands `focal` px before the target, 45° from the top of the view to its bottom.
  let camera = $derived({ ...pose, focal: (height || 600) / 2 / Math.tan(Math.PI / 8) });
  let picked = $state(null); // place id
  let hovered = $state(null);
  let width = $state(0);
  let height = $state(0);
  let half = $derived(Math.max(50, Math.min(width, height) / 2));

  let spots = $derived(map ? map.places.filter((place) => place.system === system) : []);
  let star = $derived(spots.find((place) => place.kind === 'star'));
  // The outermost planet; a jump point further out may need a turn of the wheel.
  let extent = $derived(Math.max(1, ...spots.filter((place) => place.kind === 'planet').map((place) => Math.hypot(...place.at))));
  const fit = (metres) => half / metres;
  let wide = $derived(fit(extent * 1.05)); // px per metre with the whole system in view
  const CLOSE = 24; // px a metre at most

  // Print-in: wireframes and orbits plot first (`wires`), then markers blink on and names type
  // out one by one (`points`), then things just appear as they come into view (`idle`).
  let phase = $state('wires');
  let since = $state(0); // when the wires began to draw themselves (ms); 0 while flying, they're already there
  let clock;
  function points() {
    clearTimeout(clock);
    phase = 'points';
    clock = setTimeout(() => (phase = 'idle'), lasting(3000));
  }
  function printIn() {
    clearTimeout(clock);
    phase = 'wires';
    since = performance.now();
    clock = setTimeout(points, lasting(700));
  }
  $effect(() => () => clearTimeout(clock));

  /** Flies to a camera, then prints its markers; a newer flight or a drag takes over. */
  let flight = 0;
  // ENHANCE, after Blade Runner's photo reader: a few big moves with a standstill after each, like a heavy machine with notches. The
  // world turns until the place faces you while the sights go out to it, then a frame is drawn around every zoom level to come, and
  // each grows to fill the view.
  const MOVE = 260; // ms: slow to get going, then stops dead
  const RECOIL = [140, 0.035]; // ms, how far past the notch it bounces
  const REST = { turn: 130, zoom: 380 }; // ms it stands still
  const PER_LEVEL = 9; // times bigger, about; `LEVELS` at most
  const LEVELS = 3;
  let enhance = $state.raw(null); // { spot, aim: 0 to 1, levels: [camera], from, to: which of them are drawn, label }
  let ghost = $state(0); // counts a flight's frames, for the afterimage; 0 = none
  let landingAt = $state.raw(null); // the camera a flight ends at, so what's there loads on the way
  let enhanced;
  let playing = [];
  /** One of the machine's sounds (SETTINGS > APP), or silence: cuts off the last one's motor either way. */
  function sound(what, ...how) {
    for (const source of playing) source.stop();
    playing = [];
    if (!what || !remembered('sounds', true) || !remembered('mapSounds', true)) return;
    const audio = context();
    const made = what(audio, audio.currentTime, ...how);
    if (what === motor) playing = made;
  }
  $effect(() => () => clearTimeout(enhanced));
  /** Where the sights and the levels' frames are drawn, px. */
  let sights = $derived.by(() => {
    if (!enhance) return null;
    const { spot, aim, levels = [], from = 0, to = 0, label } = enhance;
    const at = project(camera, spot);
    const held = (value, most) => Math.max(-most, Math.min(most, value)) * aim;
    const frames = levels.slice(from, to).flatMap((level, i) => {
      const [a, b] = [-1, 1].map((side) => project(camera, unproject({ ...level, focal: camera.focal }, { x: (side * width) / 2, y: (side * height) / 2, depth: 0 })));
      const wide = b.x - a.x;
      return wide < 8 || wide > width * 1.5 ? [] : [{ n: from + i + 1, x: width / 2 + a.x, y: height / 2 + a.y, wide, tall: b.y - a.y, times: level.scale / levels.first }];
    });
    return { x: width / 2 + held(at.x, width * 0.45), y: height / 2 + held(at.y, height * 0.45), frames, label };
  });
  function land() {
    enhance = null;
    ghost = 0;
    landingAt = null;
    if (!flight) return;
    sound();
    cancelAnimationFrame(flight);
    flight = 0;
    legs = [];
    if (phase === 'wires') points();
  }
  let legs = []; // the rest of the way
  function fly(...way) {
    aim = null;
    cancelAnimationFrame(flight);
    clearTimeout(clock);
    phase = 'wires';
    since = 0;
    const from = camera;
    // Too far to see both ends: out first, then in.
    const far = distance(from.target, way[0].target);
    const out = fit(far * 1.25);
    if (far * Math.min(from.scale, way[0].scale) > half * 0.85) way.unshift({ target: from.target, scale: out });
    const [{ spot = way[0].target, ...there }, ...rest] = way;
    const next = bounded({ ...from, ...there }, there.target); // a flight may leave the turn as it is
    legs = rest;
    landingAt = { ...next, ...rest.at(-1) };
    const roll = (next.roll ?? 0) - (from.roll ?? 0);
    const turn = Math.atan2(Math.sin(next.yaw - from.yaw), Math.cos(next.yaw - from.yaw));
    const grows = next.scale / from.scale;
    const rolled = Math.atan2(Math.sin(roll), Math.cos(roll));
    /** The camera `turned` of the way round and `part` of the way in. */
    const along = (turned, part) => {
      const scale = from.scale * grows ** part;
      // What's flown to closes in on the middle of the screen steadily, however much bigger it gets.
      const left = Math.abs(grows - 1) < 0.01 ? 1 - part : (1 / scale - 1 / next.scale) / (1 / from.scale - 1 / next.scale);
      return {
        target: part === 1 ? next.target : next.target.map((value, axis) => value + (from.target[axis] - value) * left),
        scale,
        yaw: from.yaw + turn * turned,
        pitch: from.pitch + (next.pitch - from.pitch) * turned,
        roll: (from.roll ?? 0) + rolled * turned,
      };
    };
    const into = grows > 1.5;
    // What happens one after the other: `way` is [turned, part] at its start and end, none = stand still.
    const moves = [];
    const angle = Math.max(Math.abs(turn), Math.abs(next.pitch - from.pitch), Math.abs(rolled));
    const turns = Math.min(4, Math.max(2, Math.ceil(angle / 0.5)));
    const label = grows < 0.67 ? 'PULL BACK' : 'TRACK';
    for (let i = 0; i < turns; i++) {
      const [a, b] = [i / turns, (i + 1) / turns];
      moves.push({ ms: MOVE, way: [[a, into ? 0 : a], [b, into ? 0 : b]], drawn: { aim: [a, b], label } }, { ms: REST.turn, hit: true });
    }
    if (into) {
      const count = Math.min(legs.length ? 2 : LEVELS, Math.max(1, Math.round(Math.log(grows) / Math.log(PER_LEVEL))));
      const levels = Array.from({ length: count }, (_, i) => along(1, (i + 1) / count));
      levels.first = from.scale;
      for (let to = 1; to <= count; to++) moves.push({ ms: to < count ? 110 : 320, drawn: { aim: [1, 1], levels, to, label: 'FRAME' } });
      for (let level = 0; level < count; level++) {
        const drawn = { aim: [1, 1], levels, from: level, to: count, label: `ENHANCE ${level + 1}/${count}` };
        moves.push({ ms: MOVE, way: [[1, level / count], [1, (level + 1) / count]], drawn }, { ms: level + 1 < count ? REST.zoom : RECOIL[0], hit: true, drawn: { ...drawn, from: level + 1 } });
      }
    }
    clearTimeout(enhanced);
    let [ran, was] = [0, 0]; // ms into the first of `moves`
    let notch = [[0, 0], [0, 0]]; // the last way gone
    let drawn = null;
    let heard = null; // the move whose sound has started
    const step = (now) => {
      // Loading what comes into view can hold up a picture: then the machine waits too, and no move is missed.
      ran += was ? Math.min(34, now - was) : 0;
      was = now;
      while (moves.length && ran >= moves[0].ms) ran -= moves.shift().ms;
      if (!calm() && moves.length) {
        const move = moves[0];
        if (move.way) notch = move.way;
        if (move !== heard) {
          heard = move;
          const zooms = notch[1][1] > notch[0][1] && into;
          if (move.way) sound(motor, move.ms / 1000, zooms);
          else if (move.hit) sound(clunk, zooms ? 1 : 0.6);
          else sound(blip);
        }
        drawn = move.drawn ?? drawn;
        const part = move.way ? (ran / move.ms) ** 3 : 1 + (move.hit && ran < RECOIL[0] ? RECOIL[1] * Math.sin((ran / RECOIL[0]) * Math.PI) : 0);
        const [turned, near] = notch[0].map((value, i) => value + (notch[1][i] - value) * part);
        pose = along(turned, near);
        const [a, b] = drawn.aim;
        enhance = { spot, ...drawn, aim: a + (b - a) * Math.min(1, part) };
        ghost++;
        return void (flight = requestAnimationFrame(step));
      }
      pose = along(1, 1);
      if (legs.length) return fly(...legs);
      land();
      if (calm()) return;
      enhance = { spot, aim: 1, label: 'LOCK' };
      sound(arrived);
      enhanced = setTimeout(() => (enhance = null), 500);
    };
    flight = requestAnimationFrame(step);
  }
  $effect(() => () => cancelAnimationFrame(flight));

  /** Places in one of Nyx I's towns sit in the town, which sits on the planet. */
  const inTown = (place) => map.byId.get(place.parent)?.kind === 'poi';
  /** The camera that frames a place: a body whole, what sits at a body with that body, the rest in the system. */
  function frame(place) {
    if (place.kind === 'star') return { target: place.at, scale: wide };
    if (place.radius) return { target: place.at, scale: fit(place.radius * 1.5) };
    const parent = map.byId.get(place.parent);
    const around = place.kind === 'poi' ? map.places.filter((spot) => spot.parent === place.id && spot.pos) : [];
    if (around.length) return { target: place.at, scale: fit(Math.max(3000, ...around.map((spot) => Math.hypot(...spot.pos) * 1.2))) };
    if (inTown(place)) return { target: parent.at, scale: fit(Math.max(3000, Math.hypot(...place.pos) * 1.3)) };
    if (parent?.radius && parent.kind !== 'star') {
      return { target: parent.at, scale: fit(Math.max(parent.radius, Math.hypot(...place.pos)) * 1.3) };
    }
    return { target: place.at, scale: wide * 4 };
  }
  function goTo(place, { spot, ...next }) {
    if (place.system !== system) {
      // From the whole of the other system on: there's nothing to fly through in between.
      land();
      system = place.system;
      pose = { ...camera, target: star?.at ?? [0, 0, 0], scale: wide, pitch: TILT, roll: 0 };
    }
    fly(...around(place, next), { spot, ...next });
  }
  /** To what's at a planet or moon, always by way of all of it: first there from elsewhere, and from its other side back until you see it turn. */
  function around(place, next) {
    const body = chain(map, place).slice(1).find((spot) => spot.radius && spot.kind !== 'star');
    if (!body) return [];
    const [here, there] = [camera.target, place.at].map((at) => at.map((value, axis) => value - body.at[axis]));
    const [near, far] = [Math.hypot(...here), Math.hypot(...there)];
    const round = near < body.radius * 3;
    const whole = fit(Math.max(body.radius, far, round ? near : 0) * 1.3);
    if (next.scale < whole * 1.5) return [];
    if (!round || camera.scale < whole / 1.5) return [{ target: body.at, scale: whole, ...seenFrom(place) }];
    if (near < body.radius * 0.5 || camera.scale < whole * 1.5) return [];
    const apart = Math.acos(Math.max(-1, Math.min(1, here.reduce((sum, value, axis) => sum + value * there[axis], 0) / near / far)));
    return apart < 0.35 ? [] : [{ target: body.at, scale: whole, yaw: facing(here), pitch: Math.asin(here[2] / near) }];
  }
  function visit(place) {
    if (!place) return;
    picked = place.id;
    interior = null;
    goTo(place, { spot: spotOf(place), ...frame(place), ...seenFrom(place) });
  }
  /** The turn that puts a place on a body in front of it. */
  function seenFrom(place, tilt = 0) {
    const body = !place.radius && !place.loose && chain(map, place).slice(1).find((spot) => spot.radius);
    if (!body || body.kind === 'star') return {};
    const offset = place.at.map((value, axis) => value - body.at[axis]);
    return { yaw: facing(offset), pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, Math.asin(offset[2] / Math.hypot(...offset)) - tilt)) };
  }
  /** About how far a place reaches from its middle, m. */
  const sizeOf = (place) => ({ city: 2500, station: 1500 })[place.kind] ?? 700;
  /** Right down to a place, looked at from a slant. */
  async function enter(place) {
    if (place.loose) {
      // Where exactly is in its body's file.
      picked = place.id;
      await need(bodyOf(map, place)?.id);
      if (picked !== place.id) return; // somewhere else meanwhile
      place = map.byId.get(place.id) ?? place;
    }
    if (place.radius || place.kind === 'star' || (!place.site && !place.ground)) return visit(place);
    picked = place.id;
    interior = null;
    const body = chain(map, place).slice(1).find((spot) => spot.radius);
    const slant = body && afloat(body, place.at) ? {} : seenFrom(place, 0.7); // afloat: from above its decks
    goTo(place, { spot: spotOf(place), target: spotOf(place), scale: fit(sizeOf(place)), pitch: TILT, ...slant });
  }
  function overview(to = system) {
    interior = null;
    if (to === system) return fly({ target: star.at, scale: wide, pitch: TILT });
    land();
    picked = null;
    system = to;
    pose = { ...camera, target: star?.at ?? [0, 0, 0], scale: wide, pitch: TILT };
    printIn();
  }

  // Back and forward: the system, what is picked and where the camera is.
  let settled = $state(false); // the opening view is set
  let restored = null; // came up from a step: opens there instead of on you
  nav('map', () => (settled ? { system, picked, pose } : undefined), (was) => {
    if (!settled) return void (restored = was);
    land();
    interior = null;
    const moved = was.system !== system;
    ({ system, picked, pose } = was);
    if (moved) printIn();
  });

  // Opens on you (once the data and the size are there), else on the whole system you're in. Sent here
  // to a place (a shop in FINDER): on that place, turned so it's on the near side of its body.
  let opened = false;
  $effect(() => {
    if (opened || !map || !width) return;
    opened = true;
    untrack(async () => {
      const sent = map.byId.get(jump.place ?? preset.get('focus'));
      jump.place = null;
      const first = sent ?? (preset.has('system') || (drifting && !found) ? null : you);
      const body = first?.loose && chain(map, first).find((spot) => spot.radius);
      if (body) {
        system = first.system; // its files may take a moment
        await need(body.id);
      }
      const start = map.byId.get(first?.id) ?? null;
      system = preset.get('system') ?? start?.system ?? drifting ?? system;
      pose = { ...camera, ...(start ? frame(start) : { target: star.at, scale: wide }) };
      const ground = sent && !start.loose && chain(map, start).slice(1).find((spot) => spot.radius);
      if (ground && ground.kind !== 'star') pose = { ...camera, yaw: facing(start.at.map((part, axis) => part - ground.at[axis])) };
      pose = bounded(camera, camera.target);
      picked = start?.id ?? null;
      if (restored) ({ system, picked, pose } = restored);
      settled = true;
      printIn();
    });
  });

  // Drag turns around the middle of the view, or a planet you're close to like a globe (`globe`), right drag moves along, the wheel zooms in on it. Capture starts with the drag, so
  // plain clicks still reach places.
  let drag = null;
  let slid = false; // the right button moved the map: no menu when it's let go
  const pointer = (event, node) => {
    const box = node.getBoundingClientRect();
    return { x: event.clientX - box.left - width / 2, y: event.clientY - box.top - height / 2 };
  };
  /** What's drawn at `spot`: ground or a building, else a body still a wireframe. */
  function hit(spot) {
    const point = pick?.(spot);
    if (point) return point;
    const body = drawn.filter(({ place, x, y, size }) => size > WIRE && Math.hypot(spot.x - x, spot.y - y) < size).sort((a, b) => b.depth - a.depth)[0];
    const surface = body && touch(camera, body.place, spot);
    return surface ? add(body.place.at, surface) : null;
  }
  /** The body whose ground the spot `point` is on, once it's bigger than the view. */
  const under = (view, point) => spots.find((body) => body.radius && body.kind !== 'star' && body.radius * view.scale > half && distance(point, body.at) > body.radius * 0.5 && !afloat(body, point));
  /** Near ground: finer steps (`fine`), and the camera stands on it (`bounded`, turned by `turn` and `tilt`). */
  const fine = (body) => (body ? 1 - 0.6 * closeness(body.radius * camera.scale, half) : 1);
  function bounded(view, point, turn = 0, tilt = 0) {
    const body = under(view, point);
    return body ? footed(view, level(point.map((value, axis) => value - body.at[axis])).up, closeness(body.radius * view.scale, half), turn, tilt) : footed(view, null, 0, turn, tilt);
  }
  /**
   * What the pointer has hold of: a place's marker, else the ground or building under it, but nothing far behind the place picked
   * or the structures close by (`within`). Close to a gas giant its clouds don't count either, or what floats over them would
   * swing away: then it's the spot as deep as what the camera looks at.
   */
  function grab(spot) {
    const off = (marker) => Math.hypot(marker.x - spot.x, marker.y - spot.y);
    const marker = drawn.filter((one) => !one.place.radius && !one.behind && off(one) < 14).sort((a, b) => off(a) - off(b))[0];
    if (marker) return spotOf(marker.place);
    const point = hit(spot);
    const cloud = point && spots.find((body) => GAS.has(body.id) && body.radius * camera.scale > half && distance(point, body.at) < body.radius * 1.001);
    if (point && whole(point)) return point; // a body seen from afar
    const held = within(camera, spot, cloud ? null : point, structures().map((place) => ({ at: spotOf(place), size: sizeOf(place) })), { x: width / 2, y: height / 2 });
    return held ?? (cloud ? unproject(camera, { ...spot, depth: 0 }) : null);
  }
  /** The place picked and those close by. */
  const structures = () => [picked, ...near.map(({ id }) => id)].map((id) => id && locate(map, id)).filter((place) => place && !place.radius && place.kind !== 'star' && !place.loose && place.system === system);
  const CLOSE_UP = 60; // px a place reaches from its middle to be what's looked at, instead of the planet it's on
  /** The planet or moon under the pointer once it's bigger than the view, unless a place is looked at close up: `{ body, held }`, the spot of it at the pointer. */
  function globe(spot, least = half) {
    const near = (place) => distance(place.at, unproject({ ...camera, focal: 0 }, { x: 0, y: 0, depth: camera.focal })) - place.radius;
    const body = spots.filter((place) => place.radius && place.kind !== 'star' && place.radius * camera.scale > least && touch(camera, place, spot)).sort((a, b) => near(a) - near(b))[0];
    if (!body) return null;
    const inView = structures().some((place) => {
      const { x, y } = project(camera, spotOf(place));
      const edge = Math.abs(project(camera, add(spotOf(place), [0, 0, sizeOf(place)])).y - y) + Math.abs(project(camera, add(spotOf(place), [sizeOf(place), 0, 0])).x - x);
      return edge > CLOSE_UP && Math.abs(x) < width / 2 + edge && Math.abs(y) < height / 2 + edge;
    });
    if (inView) return null;
    const point = !GAS.has(body.id) && hit(spot);
    return { body, held: point && !afloat(body, point) ? point : add(body.at, touch(camera, body, spot)) };
  }
  /** `view` with the globe `body` drawn toward the middle by `share`, and the spot `point` of it turned under the pointer at `spot`. */
  function settle(view, body, point, spot, share) {
    const middle = centred(view, body.at, share * central((body.radius * view.scale) / half));
    return focused(spun(middle, body.at, point, project(middle, point), spot), point);
  }
  /** The body `point` is on, while all of it fits the view. */
  const whole = (point) => spots.find((body) => body.radius && body.kind !== 'star' && body.radius * camera.scale <= half && distance(point, body.at) < body.radius * 1.05);
  /**
   * What a turn goes round: what's in the middle of the view, so nothing swings past it, or a body's middle while all of
   * it is in view. Never what's under the pointer: off to a side or far behind, everything else swept round it.
   */
  function pivot() {
    const point = grab({ x: 0, y: 0 }) ?? camera.target;
    return whole(point)?.at ?? point;
  }
  function down(event) {
    slid = false;
    const spot = pointer(event, event.currentTarget);
    const pan = event.button === 2;
    // The middle button, or Shift, always turns and tilts.
    const held = event.button !== 1 && !event.shiftKey && globe(spot);
    if (held) return void (drag = { x: event.clientX, y: event.clientY, camera, moved: false, pan, point: held.held, spot, globe: held.body });
    const point = pan ? (grab(spot) ?? grab({ x: 0, y: 0 }) ?? camera.target) : pivot();
    if (!pan) pose = focused(camera, point); // the same picture, about what's turned round
    // A turn takes the camera's target to the depth of its middle (depth 0): the picture stays, and so does what it stands on.
    drag = { x: event.clientX, y: event.clientY, camera, moved: false, pan, point, spot: project(camera, point), ground: camera.target, fine: fine(under(camera, point)) };
  }
  function move(event) {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      slid = drag.pan;
      land();
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (drag.globe) {
      pose = settle(drag.camera, drag.globe, drag.point, { x: drag.spot.x + dx, y: drag.spot.y + dy }, Math.min(1, Math.hypot(dx, dy) / 200));
      return;
    }
    const rate = 0.006 * drag.fine;
    // A turn counts from where it started; a pan stands anew on the ground it got to.
    const turned = drag.pan ? bounded(camera, camera.target) : bounded(drag.camera, drag.ground, dx * rate, dy * rate);
    const spot = drag.pan ? { ...drag.spot, x: drag.spot.x + dx, y: drag.spot.y + dy } : drag.spot;
    pose = { ...turned, target: anchored(turned, drag.point, spot) };
  }
  const up = () => (drag = aim = null);
  let aim = null;
  /** Wheel listener by hand: Svelte's are passive, and the page would scroll too. */
  function zooms(node) {
    const wheel = (event) => {
      event.preventDefault();
      land();
      const spot = pointer(event, node);
      // One look for as long as the pointer rests and nothing else moves the camera: the spot stays under it. What the camera looks at then lies as deep as that spot.
      // Two fingers keep hold of what they landed on.
      if (event.by ? event.first || !aim : aim?.pose !== pose || Math.hypot(aim.x - spot.x, aim.y - spot.y) > 2) {
        aim = { ...spot, point: grab(spot) ?? unproject(camera, { ...spot, depth: 0 }) };
        aim.globe = globe(spot, half * 0.35)?.body;
        if (aim.globe && afloat(aim.globe, aim.point)) aim.globe = null; // a station before it is what's zoomed on
      }
      const by = event.by ?? Math.exp(-event.deltaY * 0.0015 * fine(under(camera, aim.point)));
      const from = focused(camera, aim.point); // zooming goes toward what's under the pointer
      const next = bounded({ ...from, scale: Math.min(CLOSE, Math.max(wide / 3, from.scale * by)) }, from.target);
      const { x, y, depth } = project(from, aim.point);
      const to = { x: x + (event.dx ?? 0), y: y + (event.dy ?? 0), depth };
      pose = { ...next, target: anchored(next, aim.point, to) };
      if (aim.globe) pose = settle(pose, aim.globe, aim.point, to, 1 - Math.exp(-2 * Math.abs(Math.log(by))));
      aim.pose = pose;
      drag = null;
    };
    node.addEventListener('wheel', wheel, { passive: false });
    const apart = pinch(node);
    return () => (apart(), node.removeEventListener('wheel', wheel));
  }

  /** Whether `ball` stands between the eye and `spot`. */
  function hides(ball, spot) {
    const hit = touch(camera, ball, spot);
    return Boolean(hit) && project(camera, add(ball.at, hit)).depth > spot.depth + ball.radius * camera.scale * 0.01;
  }
  /** Whether the body a place is on or around stands in front of it. */
  function shadowed(place, spot) {
    const ball = chain(map, place).slice(1).find((held) => held.radius);
    // A gas giant's wireframe is gone up close, so it hides nothing then.
    if (!ball || ball.kind === 'star' || (GAS.has(ball.id) && ball.radius * camera.scale > Math.max(width, height))) return false;
    return hides(ball, spot);
  }

  // What's on screen. A place shows once it stands clear of what it sits at, so zooming in reveals
  // more. Lagrange and jump points that hold a station show as that station.
  let staffed = $derived(new Set(spots.filter((place) => place.kind === 'station').map((place) => place.parent)));
  let marked = $derived(new Set([picked, you?.id, bound?.id, ...board.of('marker').map((entry) => entry.item), ...plan.map(({ to }) => to.id)]));
  let drawn = $derived.by(() => {
    const out = [];
    // In perspective, things far behind the ground in view come into the picture: not those.
    const walls = spots.filter((ball) => ball.radius && ball.kind !== 'star' && !GAS.has(ball.id) && ball.radius * camera.scale > half);
    for (const place of spots) {
      const body = Boolean(place.radius);
      const pinned = marked.has(place.id);
      if (!body && !pinned) {
        const gate = place.kind === 'jump' || place.kind === 'lagrange';
        if (place.hidden && !gate && !hidden) continue;
        if (gate && staffed.has(place.id)) continue;
        if (place.kind !== 'poi' && !layers.includes(place.kind)) continue;
      }
      if (place.loose) continue; // its body's file isn't in yet
      const spot = project(camera, place.at);
      const parent = map.byId.get(place.parent);
      // A ball's outline: bigger the nearer it is, and with the eye inside it, all over.
      const reach_ = body ? place.radius * camera.scale : 0;
      const size = body ? (reach_ * camera.focal) / Math.sqrt(Math.max((camera.focal / 20) ** 2, (camera.focal - spot.depth) ** 2 - reach_ ** 2)) : 0;
      // A planet close by stays wherever its middle lands: it's around the eye.
      if (reach_ < camera.focal / 5 && (Math.abs(spot.x) > width / 2 + size + 20 || Math.abs(spot.y) > height / 2 + size + 20)) continue;
      if (!pinned && walls.some((ball) => ball !== place && ball !== parent && hides(ball, spot))) continue;
      let behind = false;
      if (parent && parent.kind !== 'star') {
        const reach = (parent.radius ?? 0) * camera.scale;
        const surface = parent.radius && Math.hypot(...place.pos) < parent.radius * 1.1;
        const apart = Math.hypot(...place.pos) * camera.scale;
        // Surface places wait for a body big enough to read, the rest until they clear its edge.
        const point = parent.kind === 'lagrange' || parent.kind === 'jump';
        if (!pinned && !point && (surface ? reach < 60 : apart < reach + 14)) continue;
        behind = shadowed(place, spot);
      }
      out.push({ place, ...spot, size, behind, dot: body ? ({ planet: 8, moon: 5 }[place.kind] ?? 4.5) : 3 });
    }
    return out;
  });
  // Until the wires are done only bodies show, unnamed.
  let shownSpots = $derived((phase === 'wires' ? drawn.filter((spot) => spot.place.radius) : drawn).toSorted((a, b) => rank(a) - rank(b)));
  const turnOf = (index) => Math.min(1400, index * 45);
  const WIRE = 8; // px: smaller bodies are dots
  // Bodies whose ground is drawn need none; a gas giant's goes once the view is inside it.
  let wires = $derived(drawn.filter(({ place, size }) => size >= WIRE && !skinned.includes(place.id) && !(GAS.has(place.id) && size > Math.max(width, height))).map(({ place }) => ({ at: place.at, radius: place.radius, ...(place.kind === 'star' ? { color: '#ffc400', glow: 0.55 } : { color: '#ff9900' }) })));
  // Sectors: lines on the ground (lib/world.js), or on the bare globe of a gas giant; their names over whatever fills enough of the view.
  let gridded = $derived(sectors ? drawn.filter(({ place, size }) => size > 90 && place.radius && place.kind !== 'star') : []);
  let grids = $derived(gridded.filter(({ place }) => GAS.has(place.id)).map(({ place }) => ({ at: place.at, radius: place.radius })));
  let codes = $derived(phase === 'wires' || flying ? [] : gridded.flatMap(({ place }) => sectorsIn(camera, place, { x: width / 2, y: height / 2 }, GAS.has(place.id) ? 0 : undefined).map((one) => ({ ...one, key: place.id + one.code }))));
  // Orbits: planets around the star, moons around their planet, while they fit the view.
  let rings = $derived(
    spots
      .filter((place) => place.kind === 'planet' || place.kind === 'moon')
      .map((place) => ({ place, center: map.byId.get(place.parent)?.at ?? [0, 0, 0], radius: Math.hypot(place.pos[0], place.pos[1]) }))
      .filter(({ radius }) => radius * camera.scale > 20 && radius * camera.scale < 4000)
      .map(({ place, center, radius }) => ({ at: add(center, [0, 0, place.pos[2]]), radius, color: '#ff9900' })),
  );
  // Off the system's plane (jump points): a line down to it shows how far.
  let stalks = $derived(
    drawn
      .filter(({ place }) => Math.abs(place.at[2]) * camera.scale > 8 && Math.abs(place.at[2]) > 1e9)
      .map((spot) => ({ ...spot, foot: project(camera, [spot.place.at[0], spot.place.at[1], 0]) })),
  );
  // A pin on a body itself (the log only named the body) points at its edge, not its middle.
  function pinAt(spot) {
    if (!spot || spot.system !== system) return null;
    const place = spot.loose ? map.byId.get(spot.parent) : spot;
    const { x, y, depth } = project(camera, spotOf(place));
    return { x, y: place.radius ? y - Math.max(6, (place.radius * camera.scale * camera.focal) / Math.max(camera.focal / 20, camera.focal - depth)) : y, behind: shadowed(place, { x, y, depth }) };
  }
  let pin = $derived(you && !you.radius && !you.loose ? pinAt(you) : null);
  /** The middle of a place on screen, and half the frame round it: a pin stands on top of a planet, this goes round it. */
  function aimAt(spot) {
    const pin = pinAt(spot);
    if (!pin) return null;
    const { x, y } = project(camera, spotOf(spot.loose ? map.byId.get(spot.parent) : spot));
    return { ...pin, x, y, r: Math.max(12, y - pin.y + 5) };
  }
  const corners = (r) => [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => `M${x} ${y - Math.sign(y) * 6}V${y}H${x - Math.sign(x) * 6}`).join('');
  let goal = $derived(aimAt(bound));
  // You and your wing (everyone in ORG VIEW): at the last place their own app named, or on the line of their jump.
  let pilots = $derived.by(() => {
    if (!map) return [];
    const members = (app.view.wing?.members ?? []).filter((member) => member.memberId !== app.view.ownId);
    return [{ memberId: 'you', displayName: 'YOU', hud, presence, own: true, connected: true, wingId: app.view.activeOrg?.wingId }, ...members].map((one) => {
      const id = one.memberId;
      const place = one.own ? found : stand(map, one.hud, one.presence);
      const ship = one.hud?.type === 'Ship' ? one.hud : null;
      const pilot = { id, name: one.displayName, own: Boolean(one.own), online: one.connected, wingId: one.wingId, says: placeText(one.presence?.place, one.presence?.placeCode), hud: one.hud, ship, place, crew: one.presence?.crew, shard: one.presence?.shard, away: Boolean(presence.shard && one.presence?.shard && one.presence.shard !== presence.shard) };
      const jump = ship?.jump;
      // Their own app names where the jump began; up to v0.1.14 it says the system, then what this window saw counts.
      const known = heard.get(id);
      if (!jump) {
        // Out of the seat mid-jump the game says no more of the ship: the last word stands until it's due.
        if (!ship && place?.kind === 'star' && known && Date.now() - known.at < known.jump.eta * 1000) return { ...pilot, ...known };
        heard.delete(id);
        if (place && place.kind !== 'star') origins.set(id, place.id);
        return pilot;
      }
      const before = place && place.kind !== 'star' ? place : locate(map, origins.get(id));
      // The game names only places on its own map: none for a mission's beacon or a party member.
      const to = resolve(map, jump.to ?? one.presence?.qtCode, { system: before?.system });
      const news = !known || known.jump.eta !== jump.eta || known.jump.left !== jump.left;
      // Seen only once they were under way: no line, just the ship at its destination.
      const flight = { jump, at: news ? Date.now() : known.at, ship, place: before ?? place, to, from: to && before && before.system === to.system && before.id !== to.id ? before : null };
      heard.set(id, flight);
      return { ...pilot, ...flight };
    });
  });
  // Everyone linked, by wing, in the list on the left; also those the map has no spot for.
  let roster = $derived(app.view.wing ? online(pilots, app.view.wing.wings?.length ? app.view.wing.wings : (app.view.org?.wings ?? [])) : []);
  let ships = $derived(vessels(pilots));
  let flyers = $derived(
    ships
      .filter(({ to }) => to?.system === system)
      .map((pilot) => {
        const now = running(pilot.jump, time.now - pilot.at);
        const [from, to] = [pilot.from?.at, pilot.to.at];
        const here = from ? along(from, to, now.left) : to;
        const spot = project(camera, here);
        return { ...pilot, ...now, x: spot.x, y: spot.y, start: from && project(camera, from), end: ahead(here, to), axes: heading(from ? to.map((value, axis) => value - from[axis]) : [0, 1, 0]) };
      }),
  );
  /** Where the line from `here` to `to` ends on screen: `to`, or as far toward it as is still before the eye. */
  function ahead(here, to) {
    const [start, end] = [project(camera, here), project(camera, to)];
    const eye = camera.focal * 0.97;
    if (end.depth <= eye || start.depth >= eye) return end;
    const share = (eye - start.depth) / (end.depth - start.depth);
    return project(camera, here.map((value, axis) => value + (to[axis] - value) * share));
  }
  let leads = $derived(convoys(flyers, SIZE));
  let flying = $derived(flyers.find((pilot) => pilot.own));
  /** What a card adds under someone: a jump the game doesn't name the end of, and where they say they're headed. */
  const adds = (pilot, to) => [
    ...(pilot.jump && !pilot.to ? [{ text: '→ Unmarked point', eta: running(pilot.jump, time.now - pilot.at).eta }] : []),
    ...(pilot.hud?.goal && !pilot.own && pilot.hud.goal.id !== to?.id ? [{ nav: true, text: plain(pilot.hud.goal.name) }] : []),
  ];
  // Where your wingmates say they're headed: a faint line there.
  let headed = $derived(
    pilots.flatMap((pilot) => {
      const goal = !pilot.own && pilot.hud?.goal && locate(map, pilot.hud.goal.id);
      if (!goal || goal.system !== system || goal.id === pilot.to?.id || pilot.away) return [];
      const start = flyers.find(({ people }) => people.some(({ id }) => id === pilot.id)) ?? (!pilot.to && pilot.place && (!pilot.place.radius || pilot.jump) ? pinAt(pilot.place) : null);
      return start ? [{ id: pilot.id, start, end: aimAt(goal) }] : [];
    }),
  );
  // Everyone else, one mark per place, their ships under it.
  let mates = $derived.by(() => {
    const at = new Map();
    for (const pilot of ships) {
      // A log that only named the body is no position: not drawn.
      const spot = !pilot.to && pilot.place && (pilot.jump || (!pilot.place.radius && !pilot.place.loose)) && pinAt(pilot.place);
      if (!spot) continue;
      const { place } = pilot;
      // Below the spot: your own pin stands on top.
      const mark = at.get(place.id) ?? { id: place.id, x: spot.x, y: project(camera, place.loose ? map.byId.get(place.parent).at : spotOf(place)).y, people: [], ships: [] };
      if (pilot.own) mark.people.unshift(...pilot.people); // your own card, first
      else mark.people.push(...pilot.people);
      const vehicle = pilot.ship && vehicleOf(pilot.ship.model);
      if (vehicle?.model && mark.ships.length < 3) mark.ships.push({ id: pilot.id, vehicle, axes: aimedAt(pilot) });
      if (place.drift) mark.drift = place.drift;
      at.set(place.id, mark);
    }
    return [...at.values()];
  });
  // Their ships' models, once someone is in one.
  let vehicles = $state.raw(null);
  $effect(() => {
    if (pilots.some(({ ship }) => ship)) loadVehicles(version).then((files) => (vehicles = files?.list ?? null)).catch((error) => console.error('vehicles', error));
  });
  let known = $derived(new Map([...new Set(pilots.map(({ ship }) => ship?.model).filter(Boolean))].map((model) => [model, flown(vehicles, model)])));
  const vehicleOf = (model) => known.get(model) ?? null;
  const PARKED = heading([0, 1, 0]);
  /** Which way a ship points: its compass heading once it's over open ground. */
  function aimedAt({ place, ship }) {
    if (!place.drift || ship.heading == null) return PARKED;
    const { up, north, east } = level(place.pos);
    const [n, e] = [Math.cos((ship.heading * Math.PI) / 180), Math.sin((ship.heading * Math.PI) / 180)];
    return heading(north.map((value, axis) => value * n + east[axis] * e), up);
  }
  // A small card beside each: who, in what, in what shape, and how long a jump has left.
  const CARD = 156;
  const MOST = 4; // people on one card
  const LEAD = 16;
  // Every panel folds to its title line (hud/Pane.svelte). Where there's no room for more, one is open at a time.
  let narrow = $derived(width > 0 && (width < 700 || height < 420));
  let aside = $state(null); // that one, by its name here
  let folded = $state(remembered('mapFolded', []));
  $effect(() => remember('mapFolded', folded));
  // Where NAVIGATE leads next stays in view.
  const open = (pane) => (narrow && pane !== 'way' ? aside === pane : !folded.includes(pane));
  const reveal = (pane) => ((aside = pane), (folded = folded.filter((other) => other !== pane)));
  const fold = (pane) => (!open(pane) ? reveal(pane) : narrow && pane !== 'way' ? (aside = null) : (folded = [...folded, pane]));
  // The controls lie in the map: how high the bar on top and the legend at the bottom right are, for the panels between.
  let high = $state(0);
  let tall = $state(0);
  let leftPanel = $state();
  let sidePanel = $state();
  /** The info panels over the map, as boxes from its middle: cards don't go under them. Read on each layout of the cards. */
  function panels() {
    const middle = sidePanel?.parentElement.getBoundingClientRect();
    if (!middle) return [];
    const [cx, cy] = [middle.left + middle.width / 2, middle.top + middle.height / 2];
    return [...(leftPanel?.children ?? []), ...sidePanel.children, ...sidePanel.parentElement.querySelectorAll('.bar > *, .legend')].map((node) => {
      const box = node.getBoundingClientRect();
      return [box.left - cx - 6, box.top - cy - 6, box.width + 12, box.height + 12];
    });
  } // px of line between a ship and its card
  let cards = $derived.by(() => {
    const high = (rows) => 4 + rows * 14;
    const rows = (people, to) => Math.min(people.length, MOST) + (people.length > MOST) + people.slice(0, MOST).flatMap((pilot) => adds(pilot, to)).length;
    // `reach`: half the box the ships (or the mark) take up, where the line to the card starts.
    const all = [
      ...flyers.map((pilot) => ({ id: `jump:${pilot.id}`, x: pilot.x, y: pilot.y, w: CARD, h: high(2 + rows(pilot.people, pilot.to)), reach: [SIZE / 2, SIZE / 2], people: pilot.people, jump: pilot })),
      ...mates.filter(({ people }) => people.length).map(({ id, x, y, people, ships }) => ({
        id: `at:${id}`, x, y: ships.length ? y + 12 + SIZE / 2 : y + 8, w: CARD, h: high(rows(people)), reach: ships.length ? [(ships.length * SIZE) / 2, SIZE / 2] : [6, 6], people,
      })),
    ]
      .map((card) => ({ ...card, gap: Math.max(...card.reach) + LEAD }))
      .sort((a, b) => b.people.some(({ own }) => own) - a.people.some(({ own }) => own)); // yours takes its seat first
    const poles = flags.map(({ x, y, lines }) => [x - 4, y - 36 - Math.min(lines.length, 3) * 13, 24 + 6.5 * Math.max(...lines.slice(0, 3).map((line) => line.length)), 40 + Math.min(lines.length, 3) * 13]);
    const seats = seat(all, width, height, [...poles, ...panels()]);
    return all.filter(({ id }) => seats.has(id)).map((card) => {
      const [left, top] = seats.get(card.id);
      // The line: from the edge of the ships' box to the nearest point of the card.
      const end = [Math.min(left + card.w, Math.max(left, card.x)), Math.min(top + card.h, Math.max(top, card.y))];
      const [dx, dy] = [end[0] - card.x, end[1] - card.y];
      const out = Math.max(Math.abs(dx) / card.reach[0], Math.abs(dy) / card.reach[1]) || 1;
      const own = card.people.length === 1 && card.people[0].own;
      return { ...card, left, top, own, lead: [card.x + dx / out, card.y + dy / out, ...end] };
    });
  });
  let carded = $derived(new Set(cards.map(({ id }) => id)));
  // Marks the org put on places (rally, hostile, loot), gone after two hours, and notes, which stay until deleted. Read
  // again when one changes. Notes of your own server always show, from afar as a count on their planet or moon; those of
  // other servers only from close by, greyed out.
  const FAR = 1e8; // metres across the view
  let far = $derived(width / camera.scale > FAR);
  board.refresh();
  let flags = $derived.by(() => {
    const at = new Map();
    const put = (id, text, color, away = false) => {
      const flag = at.get(id) ?? { id, ...pinAt(locate(map, id)), color, away, lines: [] };
      if (flag.x == null) return;
      flag.lines.push({ text: text.length > 44 ? `${text.slice(0, 43)}…` : text, color, away });
      at.set(id, flag);
    };
    for (const entry of map ? board.of('marker') : []) {
      const { kind, text, color } = mark(entry);
      put(entry.item, text ? `${kind}: ${text}` : kind, color);
    }
    const counts = new Map(); // body → notes on it
    for (const note of map ? notes.all : []) {
      const away = elsewhere(note, presence.shard);
      const place = locate(map, note.item);
      if (!place || (far && away)) continue;
      const body = far && bodyOf(map, place);
      if (body) counts.set(body.id, (counts.get(body.id) ?? 0) + 1);
      else put(note.item, note.note, mark(note).color, away);
    }
    for (const [id, count] of counts) put(id, `${count} ${count === 1 ? 'NOTE' : 'NOTES'}`, 'var(--white)');
    return [...at.values()];
  });
  // The same marks as a list, newest first.
  let orders = $derived((map ? board.of('marker') : []).map((entry) => ({ ...entry, ...mark(entry), where: orderedAt(map, entry.item) })).filter(({ where }) => where).sort((a, b) => b.at - a.at));
  /** Heads for a rally, and shows the way there. */
  async function answer(order) {
    call('say_spot', { text: await answerRally(order) });
    aside = null;
    await tick();
    if (plan.length) showWay();
  }
  let markText = $state('');
  let orderText = $state('');
  const putMark = async (kind) => (await board.post({ kind: 'marker', item: chosen.id, note: `${kind} ${orderText.trim()}`.trim() })) && (orderText = '');
  // A note is about the server you write it on, as your own Game.log names it (nothing from telemetry is stored on the
  // server), or about every one.
  let server = $state(null);
  let everywhere = $state(false);
  let joined = $derived(presence.shard); // on its own: `presence` is new with every reading
  $effect(() => {
    if (!joined) return void (server = null);
    logShards().then((stays) => (server = stays.find((stay) => !stay.left)?.shard ?? null));
  });
  const putNote = async () => (await notes.add({ item: chosen.id, note: markText.trim(), place: everywhere ? null : server, share: org && notes.sharing })) && (markText = '');
  let listing = $state(false); // the table of notes
  let org = $derived(Boolean(app.view.session && app.view.activeOrg));
  // Marking where you stand, and being led somewhere.
  let spotName = $state('');
  let way = $derived(led(map, app.view.local));
  // The way there, leg by leg: from where a jump under way ends, else from you.
  let plan = $derived(way ? plotted(map, pilots.find(({ own }) => own)?.to ?? whereabouts(map, app.view.local) ?? you, way.place) : []);
  let course = $derived(
    plan.filter((leg) => leg.system === system).map((leg) => ({ ...leg, parts: leg.line.slice(1).map((to, index) => [ahead(to, leg.line[index]), ahead(leg.line[index], to)]).filter((ends) => ends.every(({ x }) => Math.abs(x) < 1e7)) })),
  );
  let target = $derived(way && !way.place.loose ? aimAt(way.place) : null);
  function navigate(place) {
    lead.set(place.id, notes.all.find((note) => note.item === place.id)?.note ?? nameOf(map, place.id));
    aside = null; // the map, not the panel
    if (plan.length) showWay();
  }
  /** Frames the way: its part in the system in view, else where it starts. */
  function showWay() {
    const first = plan.find((leg) => leg.system === system) ?? plan[0];
    if (!first) return visit(way.place);
    interior = null;
    aside = null;
    const line = plan.filter((leg) => leg.system === first.system).flatMap((leg) => leg.line);
    const middle = [0, 1, 2].map((axis) => (Math.min(...line.map((spot) => spot[axis])) + Math.max(...line.map((spot) => spot[axis]))) / 2);
    const reach = Math.max(500, ...line.map((spot) => distance(spot, middle)));
    const last = plan.findLast((leg) => leg.system === first.system).to;
    const body = chain(map, last).find((spot) => spot.radius && spot.kind !== 'star');
    // Around one planet or moon: with the end of it in front.
    const turn = body && reach < body.radius * 3 ? seenFrom(last, 0.3) : { pitch: TILT };
    goTo(first.to, { target: middle, scale: fit(reach * 1.4), ...turn });
  }
  $effect(() => {
    if (way) for (const spot of chain(map, way.place)) if (spot.radius) need(spot.id);
  });
  const crowd = (people) => people.slice(0, 3).map(({ name, own }) => (own ? 'YOU' : name)).join(', ') + (people.length > 3 ? ` +${people.length - 3}` : '');

  // Right-click: what can be done with the place, the mark or the spot of ground under the pointer.
  let menu = $state.raw(null);
  let noteField = $state();
  const GROUND = 40; // px: a smaller body is marked as a whole
  function aimed(target, spot) {
    const flag = flags.find(({ x, y }) => spot.x > x - 8 && spot.x < x + 24 && spot.y > y - 52 && spot.y < y + 6);
    if (flag) return locate(map, flag.id);
    const place = map.byId.get(target.closest?.('.place')?.dataset.id);
    if (place && !place.radius) return place;
    const bodies = drawn.filter(({ place, size, x, y }) => place.radius && Math.hypot(spot.x - x, spot.y - y) <= Math.max(size, 9)).sort((a, b) => b.depth - a.depth);
    const body = bodies[0];
    if (!body) return null;
    return body.size < GROUND || body.place.kind === 'star' ? body.place : locate(map, groundCode(body.place, (pick?.(spot) ?? add(body.place.at, touch(camera, body.place, spot) ?? [0, 0, body.place.radius])).map((value, axis) => value - body.place.at[axis])));
  }
  /** Double-click: down to a place, to a planet or moon as a whole, and once that fills the view, closer to the very spot each time. */
  function approach(event) {
    const spot = pointer(event, event.currentTarget);
    const place = aimed(event.target, spot);
    if (!place) return;
    if (place.ground !== true || event.target.closest?.('.place')?.dataset.id === place.id) return void enter(place);
    const body = map.byId.get(place.parent);
    if (body.radius * camera.scale < half * 0.6) return visit(body);
    interior = null;
    goTo(place, { spot: spotOf(place), target: spotOf(place), scale: Math.min(fit(sizeOf(place)), camera.scale * 6) });
  }
  function ask(event) {
    event.preventDefault();
    drag = null;
    if (slid) return;
    const box = event.currentTarget.getBoundingClientRect();
    const [x, y] = [event.clientX - box.left, event.clientY - box.top];
    const place = aimed(event.target, { x: x - width / 2, y: y - height / 2 });
    if (!place) {
      const items = [{ text: 'WHOLE SYSTEM', run: () => overview() }, ...(you ? [{ text: 'MY POSITION', run: () => visit(you) }] : [])];
      return void (menu = { x, y, title: SYSTEMS.find(([id]) => id === system)[1], items });
    }
    const items = [{ text: 'FOCUS', run: () => visit(place) }];
    items.push({ text: 'NAVIGATE', run: () => navigate(place) });
    if (place.site || place.ground) items.push({ text: 'CLOSE UP', run: () => enter(place) });
    if (app.view.session && app.view.activeOrg) {
      items.push({ text: `MARK FOR ${app.view.activeOrg.name.toUpperCase()}, 2 HOURS` });
      for (const [kind, color] of Object.entries(MARKS)) items.push({ text: kind, color, run: () => ((picked = place.id), board.post({ kind: 'marker', item: place.id, note: kind })) });
    }
    items.push({ text: 'WRITE A NOTE…', run: () => ((picked = place.id), reveal('place'), tick().then(() => noteField?.focus())) });
    const own = [...board.of('marker'), ...notes.all].filter((entry) => entry.item === place.id && notes.may(entry));
    if (own.length) items.push({ text: 'TAKE DOWN' });
    for (const entry of own) items.push({ text: entry.own ? entry.note : `${mark(entry).kind} by ${entry.author}`, sure: true, run: () => notes.remove(entry) });
    const on = place.ground ? `${plain(map.byId.get(place.parent).text.name)} ` : '';
    menu = { x, y, title: on + plain(place.text.name), items };
  }
  // Bodies big enough to read, and those of the marked places, fetch what's on them.
  $effect(() => {
    for (const { place, size } of drawn) if (place.radius && size > 20) need(place.id);
    for (const id of marked) {
      if (!id || !map?.byId.has(id)) continue;
      for (const spot of chain(map, map.byId.get(id))) if (spot.radius) need(spot.id);
    }
  });
  if (import.meta.env.DEV && preset.has('interior')) openInterior([`interior-${preset.get('interior')}`], preset.get('name') ?? 'Onyx Facility');
  // `?close` goes right down to the focused place (previews).
  let previewed = !preset.has('close');
  $effect(() => {
    if (previewed || !chosen || chosen.loose || phase === 'wires') return;
    previewed = true;
    untrack(() => enter(chosen));
  });
  // What can be mined: the picked place's own rocks, or those of the body it stands on. A star shows
  // its system's belts. `seek` = the ore being looked for (its name), marked on every body that has it.
  let mining = $state.raw(null);
  $effect(() => {
    version;
    Promise.all([gameData('mining'), gameData('crafting').catch(() => null)])
      .then(([data, crafting]) => (mining = indexed(data, crafting)))
      .catch((error) => console.error('game_data', error));
  });
  let seek = $state(preset.get('seek'));
  let fields = $derived.by(() => {
    if (!mining || !chosen) return [];
    const ground = chosen.radius ? chosen : chain(map, chosen).find((spot) => spot.radius);
    return ground && (ground === chosen || ground.kind !== 'star') ? rocksAt(mining, ground.id) : [];
  });
  let bearing = $derived(mining && seek ? placesOf(mining, seek) : []);
  let holding = $derived.by(() => {
    const best = new Map();
    for (const { at, best: chance } of bearing) if (at) best.set(at, Math.max(best.get(at) ?? 0, chance));
    return best;
  });
  let pinText = $derived(found ? 'YOU' : 'LAST KNOWN');

  const edge = (spot) => Math.max(spot.dot, spot.size >= WIRE ? spot.size : 0);
  const rank = ({ place }) => (marked.has(place.id) ? -1 : RANK.indexOf(place.kind) + (place.hidden ? RANK.length : 0));
  let labels = $derived(
    new Set(
      declutter(
        [
          // Your pin, your wing's and their labels keep their spots.
          ...flags.flatMap((flag) => flag.lines.slice(0, 3).map((text, index) => ({ x: flag.x + 20, y: flag.y - 41 - index * 13, text }))),
          ...cards.flatMap((card) => Array.from({ length: Math.ceil(card.h / 13) }, (_, line) => ({ x: card.left, y: card.top + 6 + line * 13, text: 'x'.repeat((CARD - 12) / 6.5) }))),
          ...flyers.filter(({ id }) => !carded.has(`jump:${id}`)).map(({ people, x, y }) => ({ x: x - (crowd(people).length + 5) * 3, y: y + 24, text: `${crowd(people)} 00:00` })),
          ...mates.filter(({ id, people }) => people.length && !carded.has(`at:${id}`)).map((mate) => ({ x: mate.x - crowd(mate.people).length * 3, y: mate.y + 25, text: crowd(mate.people) })),
          ...(pin && !flying ? [{ x: pin.x - 14, y: pin.y - 25, text: pinText }, { x: pin.x - 9, y: pin.y - 11, text: '' }] : []),
          ...drawn
            .filter((spot) => !spot.behind || marked.has(spot.place.id))
            .sort((a, b) => rank(a) - rank(b) || a.place.id.localeCompare(b.place.id))
            .map((spot) => ({ x: spot.x + edge(spot) + 4, y: spot.y, text: plain(spot.place.text.name), id: spot.place.id })),
        ],
      ).map((label) => label.id),
    ),
  );
  const tag = (spot) => spot.place.id === hovered || labels.has(spot.place.id);

  let chosen = $derived(picked && map ? locate(map, picked) : null);
  /** The body the picked place stands on. */
  let ground = $derived.by(() => {
    const body = chosen && !chosen.radius && !chosen.loose && bodyOf(map, chosen);
    return body && distance(body.at, chosen.at) < body.radius * 1.1 ? body : null;
  });
  /** Your sector, no finer than your spot is known. */
  let standing = $derived.by(() => {
    const body = you && bodyOf(map, you);
    const wide = body && body.radius * (Math.PI / 12);
    return body && sectorAt(map, you, [3, 2, 1].find((digits) => (you.drift ?? 0) < wide / 3 ** digits) ?? 0);
  });
  let typed = $state('');
  let doors = $derived(near.find(({ id }) => id === chosen?.id)?.doors ?? []);
  $effect(() => {
    if (chosen?.text.name === EXEC) askHangar();
  });
  const path = (place) => chain(map, place).slice(1).map((spot) => plain(spot.text.name)).join(' · ');
  // Ores are in the search too; several records can share a name.
  let ores = $derived([...new Map((mining?.elements ?? []).filter((ore) => ore.text).map(({ text }) => [text.name, { id: `ore:${text.name}`, name: text.name, kind: 'ORE', ore: true }])).values()]);
  /** A sector typed in the search ("D7-5", "hurston d7"): of the body named, else of the one looked at. */
  let squares = $derived.by(() => {
    const [, name, code] = /^(?:(.*\S)\s+)?([a-z]\s?\d.*)$/i.exec(typed.trim()) ?? [];
    const found = code && sector(code);
    if (!found) return [];
    const bodies = spots.filter((place) => place.radius && place.kind !== 'star');
    const looked = drawn.filter(({ place, size }) => bodies.includes(place) && size > 90).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0]?.place;
    const body = name ? bodies.find((place) => plain(place.text.name).toLowerCase().startsWith(name.toLowerCase())) : (looked ?? (chosen && bodyOf(map, chosen)));
    return body ? [{ id: `sector:${body.id}`, name: `${plain(body.text.name)} ${found.code}`, kind: 'SECTOR', terms: [typed], sector: found, body }] : [];
  });
  /** Flies to a sector, straight over it, with the grid on. */
  function toSector({ sector: { lat, lon, side }, body }) {
    const place = locate(map, `${body.id}@${lat.toFixed(4)},${lon.toFixed(4)}`);
    picked = place.id;
    interior = null;
    sectors = true;
    goTo(place, { spot: place.at, target: place.at, scale: fit((body.radius * side * Math.PI) / 360 * 1.4), ...seenFrom(place) });
  }
  let items = $derived(
    (map?.places ?? [])
      .filter((place) => hidden || !place.hidden)
      .map((place) => ({ id: place.id, name: place.text.name, kind: place.kind.toUpperCase(), terms: [path(place)] }))
      .sort((a, b) => RANK.indexOf(map.byId.get(a.id).kind) - RANK.indexOf(map.byId.get(b.id).kind))
      .concat(ores),
  );
</script>

{#if !map}
  {#if loading}<Notice text="Loading map…" color="var(--amber)" />{:else}<NoData />{/if}
{:else}
  <div class="view" class:narrow bind:clientWidth={width} bind:clientHeight={height} style:--top="{high + 8}px" style:--foot="{tall + (narrow ? 24 : 4)}px">
    <MapScene {camera} {width} {height} {map} {drawn} {version} {closeUp} {wires} {rings} {grids} {sectors} sky={sky ? system : null} {since} {ghost} ahead={landingAt} sought={chosen} {sights} bind:skinned bind:near bind:pick bind:rise />
    {#if sights}
      {@const { x, y, frames, label } = sights}
      <svg class="enhance" {width} {height} aria-hidden="true">
        <path class="grid" d={Array.from({ length: 23 }, (_, i) => `M${(width * (i + 1)) / 24} 0V${height}`).join('') + Array.from({ length: 15 }, (_, i) => `M0 ${(height * (i + 1)) / 16}H${width}`).join('')} />
        <path class="ticks" d={Array.from({ length: 95 }, (_, i) => `M${(width * (i + 1)) / 96} ${height - (i % 4 === 3 ? 14 : 7)}V${height}`).join('') + Array.from({ length: 63 }, (_, i) => `M0 ${(height * (i + 1)) / 64}h${i % 4 === 3 ? 14 : 7}`).join('')} />
        <path class="aim" d="M{x} 0V{y - 10}M{x} {y + 10}V{height}M0 {y}H{x - 10}M{x + 10} {y}H{width}" />
        {#each frames as { n, x, y, wide, tall, times }, i (n)}
          <rect class:next={!i} {x} {y} width={wide} height={tall} />
          {#if wide > 70}<text class="level" x={x + 6} y={y + 18}>{n} ×{times < 10 ? times.toFixed(1) : Math.round(times).toLocaleString('en-US')}</text>{/if}
        {/each}
        <text x="24" y={height - 40}>{label} · X {String(Math.round(x)).padStart(4, '0')} Y {String(Math.round(y)).padStart(4, '0')}</text>
      </svg>
    {/if}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <svg
      {@attach zooms}
      viewBox="{-width / 2} {-height / 2} {width || 1} {height || 1}"
      onpointerdown={down}
      onmousedown={(event) => event.button === 1 && event.preventDefault()}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={up}
      oncontextmenu={ask}
      ondblclick={approach}
    >
      {#each codes as { key, code, x, y } (key)}<text class="sector" x={x + 5} y={y - 5}>{code}</text>{/each}
      {#each stalks as { place, x, y, foot } (place.id)}
        <line class="stalk" x1={x} y1={y} x2={foot.x} y2={foot.y} />
      {/each}
      {#if phase !== 'wires'}
        {#each course as leg (leg.id)}
          <path class="way" class:hand={leg.hand} d={chevrons(leg.parts, width, height)} />
        {/each}
        {#if target}<path class="course" d={corners(target.r)} transform="translate({target.x.toFixed(1)} {target.y.toFixed(1)})" />{/if}
      {/if}
      {#if phase !== 'wires' && pin && goal && !flying && !course.some(({ to }) => to.id === bound.id)}<path class="way cyan" d={chevrons([[pin, goal]], width, height)} />{/if}
      {#if phase !== 'wires'}
        {#each headed as { id, start, end } (id)}
          <line class="route headed" x1={start.x} y1={start.y} x2={end.x} y2={end.y} />
        {/each}
        {#each leads.filter(({ start }) => start) as pilot (pilot.id)}
          <line class="route flown" x1={pilot.start.x} y1={pilot.start.y} x2={pilot.x} y2={pilot.y} />
          <path class="way cyan" d={chevrons([[pilot, pilot.end]], width, height)} />
        {/each}
      {/if}
      {#each shownSpots as spot, index (spot.place.id)}
        {@const { place, x, y } = spot}
        <g
          class="place"
          data-id={place.id}
          class:behind={spot.behind}
          in:blink|global={{ on: phase !== 'idle' && !(spot.size >= WIRE), delay: turnOf(index) }}
          transform="translate({x.toFixed(1)} {y.toFixed(1)})"
          style:--c={COLORS[place.kind]}
          role="button"
          tabindex="-1"
          aria-label={plain(place.text.name)}
          onclick={() => (picked = place.id)}
          onkeydown={(event) => event.key === 'Enter' && enter(place)}
          onpointerenter={() => (hovered = place.id)}
          onpointerleave={() => (hovered = null)}
        >
          <circle class="hit" r={coarse ? 18 : 9} />
          {#if spot.size >= WIRE}
            <!-- The wireframe is the mark. -->
          {:else if spot.place.radius}
            {#if !skinned.includes(place.id)}<circle class="mark" r={spot.dot} />{/if}
          {:else if place.kind === 'station'}
            <rect class="mark" x="-3" y="-3" width="6" height="6" />
          {:else if place.kind === 'jump'}
            <path class="mark hollow" d="M0 -5L5 0L0 5L-5 0Z" />
          {:else}
            <path class="mark" d="M0 -3.5L3.5 0L0 3.5L-3.5 0Z" />
          {/if}
          {#if holding.has(place.id)}
            <circle class="holds" r={edge(spot) + 4} />
            {#if phase !== 'wires' && tag(spot)}<text class="chance" x={edge(spot) + 6} y="17">{percent(holding.get(place.id))}</text>{/if}
          {/if}
          {#if phase !== 'wires' && tag(spot)}<text x={edge(spot) + 4} y="4" in:typing|global={{ on: phase === 'points', delay: turnOf(index) + 300 }}>{plain(place.text.name).toUpperCase()}</text>{/if}
        </g>
      {/each}
      {#if phase !== 'wires' && goal}
        <g class="goal" in:blink|global={{ on: phase === 'points' }} transform="translate({goal.x.toFixed(1)} {goal.y.toFixed(1)})">
          <path d={corners(goal.r)} />
        </g>
      {/if}
      {#if phase !== 'wires'}
        {#each mates as mate (mate.id)}
          {#if mate.drift * camera.scale > 8}<circle class="drift" cx={mate.x} cy={mate.y} r={mate.drift * camera.scale} />{/if}
          {#if mate.people.length}
            <g class="you mate" in:blink|global={{ on: phase === 'points' }} transform="translate({mate.x.toFixed(1)} {mate.y.toFixed(1)})">
              <path d="M0 5L6 15H-6Z" />
              {#if !carded.has(`at:${mate.id}`)}<text y={mate.ships.length ? 24 + SIZE : 28}>{crowd(mate.people)}</text>{/if}
            </g>
          {/if}
        {/each}
      {/if}
      {#if phase !== 'wires'}
        {#each flags as flag (flag.id)}
          <g class="flag" class:behind={flag.behind} class:away={flag.away} style:--c={flag.color} in:blink|global={{ on: phase === 'points' }} transform="translate({flag.x.toFixed(1)} {flag.y.toFixed(1)})">
            <path d="M0 -4V-46H16L12 -41L16 -36H0" />
            {#each flag.lines.slice(0, 3) as { text, color, away }, index (index)}<text class:away={away && !flag.away} style:--c={color} x="20" y={-37 - index * 13}>{text}</text>{/each}
          </g>
        {/each}
      {/if}
      {#if phase !== 'wires' && pin && !flying}
        <g class="you" in:blink|global={{ on: phase === 'points' }} transform="translate({pin.x.toFixed(1)} {pin.y.toFixed(1)})">
          <path d="M0 -5L7 -17H-7Z" />
          <text y="-21">{pinText}</text>
        </g>
      {/if}
    </svg>
    {#if phase !== 'wires'}
      <div class="crew">
        <svg class="leads">
          {#each cards as { id, lead: [x1, y1, x2, y2], own } (id)}
            <line class:own x1={x1.toFixed(1)} y1={y1.toFixed(1)} x2={x2.toFixed(1)} y2={y2.toFixed(1)} />
          {/each}
        </svg>
        {#each mates as { id, x, y, ships } (id)}
          {#each ships as ship, index (ship.id)}
            <div class="ship" style:translate="{(x + (index - ships.length / 2) * SIZE).toFixed(1)}px {(y + 12).toFixed(1)}px"><ShipIcon vehicle={ship.vehicle} axes={ship.axes} yaw={camera.yaw} pitch={camera.pitch} roll={camera.roll} /></div>
          {/each}
        {/each}
        {#each leads as pilot (pilot.id)}
          {@const vehicle = vehicleOf(pilot.ship.model)}
          <div class="ship" style:translate="{(pilot.x - SIZE / 2).toFixed(1)}px {(pilot.y - SIZE / 2).toFixed(1)}px">
            {#if vehicle?.model}<ShipIcon {vehicle} axes={pilot.axes} yaw={camera.yaw} pitch={camera.pitch} roll={camera.roll} />{:else}<i></i>{/if}
            {#if !carded.has(`jump:${pilot.id}`)}<b class:own={pilot.own}>{crowd(pilot.people)}{pilot.eta == null ? '' : ` ${countdown(pilot.eta)}`}</b>{/if}
          </div>
        {/each}
        {#each cards as card (card.id)}
          <div class="card" class:own={card.own} style:width="{CARD}px" style:height="{card.h}px" style:translate="{card.left.toFixed(1)}px {card.top.toFixed(1)}px">
            {#each card.people.slice(0, MOST) as pilot (pilot.id)}
              <span class:away={pilot.away} title={pilot.away ? 'On another server' : null}>
                <b class:own={pilot.own}>{pilot.name}</b>
                {#if pilot.away}<em>OTHER SERVER</em>{/if}
                {#if pilot.aboard}<em class="aboard">{pilot.ship.role ?? 'Crew'}</em>{/if}
                {#each pilot.aboard ? [] : pilot.ship ? [['HULL', pilot.ship.hull], ['SHD', pilot.ship.shields]] : [['HP', pilot.hud?.health]] as [label, value] (label)}
                  <i>{label}</i><u style:color={value == null ? null : gauge(value)}>{value == null ? '--' : Math.round(value)}</u>
                {/each}
              </span>
              {#each adds(pilot, card.jump?.to) as { nav, text, eta }}
                <span class="add" title={nav ? 'Where they say they are headed (NAVIGATE)' : "The game doesn't name where this jump ends"}>{#if nav}<i>NAV</i>{/if}<em class:to={!nav}>{text}</em>{#if eta != null}<b class="cyan">{countdown(eta)}</b>{/if}</span>
              {/each}
            {/each}
            {#if card.people.length > MOST}<span class="dim">+{card.people.length - MOST} more</span>{/if}
            {#if card.jump}
              <span><em class="to">→ {plain(card.jump.to.text.name)}</em></span>
              <span>{#if card.jump.eta != null}<i>ETA</i><b class="cyan">{countdown(card.jump.eta)}</b>{/if}{#if card.jump.left != null}<u class="far">{length(card.jump.left)}</u>{/if}</span>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
    {#if listing}<Notes {map} {system} {server} shard={presence.shard} org={org ? app.view.activeOrg.name : null} onvisit={(id) => ((listing = false), enter(locate(map, id)))} onclose={() => (listing = false)} />{/if}
    {#if menu}<Menu {...menu} {width} {height} onclose={() => (menu = null)} />{/if}
    <div class="left" bind:this={leftPanel}>
    <Pane tag={found || !you ? 'YOU' : 'LAST KNOWN'} color={found ? 'var(--green)' : 'var(--amber)'} name={you ? plain(you.text.name) : ''} open={open('you')} onfold={() => fold('you')}>
    <div class="info">
      {#if you}
        <span class="dim">{path(you)}</span>
        {#if standing && you.ground !== true}<span><i>SECTOR</i> {standing}</span>{/if}
      {:else}
        <span class="dim">{presence.place ?? 'No place in Game.log yet'}</span>
      {/if}
      {#if !found && you && presence.place}<span class="dim">Log says: {presence.place}</span>{/if}
      {#if altitude != null}<span><i>ALT</i> {length(altitude)}</span>{/if}
      {#if hud?.heading != null}<span><i>HDG</i> {Math.round(hud.heading)}°</span>{/if}
      {#if presence.qt}
        <span class="cyan"><i>QT</i> {plain(presence.qt)}{bound && you && bound.system === you.system ? ` · ${length(distance(you.at, bound.at))}` : ''}</span>
      {/if}
      {#if !remote}<button class="exact" class:on={app.view.settings.exactSpot} aria-pressed={app.view.settings.exactSpot} onclick={() => setExactSpot(!app.view.settings.exactSpot)}
        title="Reads the position the game copies when you type /showlocation, nothing else you copy. The hotkey works without this: it copies the command for you to paste, and puts back what was on your clipboard. Your wing sees it on the map.">EXACT POSITION {app.view.settings.exactSpot ? 'ON' : 'OFF'}</button>{/if}
      {#if app.view.settings.exactSpot && !remote}<span class="dim hint-spot">{spotSays() || (app.view.settings.hotkeys.locate ? `To pin your exact spot: press ${hotkeyText(app.view.settings.hotkeys.locate)} in game, paste in the chat, press Enter` : 'Type /showlocation in the game chat, to pin your exact spot')}</span>{/if}
      {#if app.view.settings.exactSpot && !remote}
        {#if marking.waiting}
          <span class="mine"><b>{marking.waiting.text}</b> waits for your /showlocation <button onclick={marking.stop}>CANCEL</button></span>
        {:else}
          <form class="mine" onsubmit={(event) => (event.preventDefault(), marking.start(spotName, everywhere), (spotName = ''))}>
            <input maxlength="120" placeholder="Name this spot" aria-label="Name for the spot you stand on" bind:value={spotName} />
            <button title="Kept as a note{org && notes.sharing ? ` for ${app.view.activeOrg.name}` : ' only you see'}, until it's deleted. Then type /showlocation in the game chat: that is what tells StarWing where you are. In game: /mark <name> in the overlay's chat.">MARK MY POSITION</button>
            {#if server}<label class="framed"><span>FOR</span><select bind:value={everywhere}><option value={false}>{shortShard(server)}</option><option value={true}>Every server</option></select></label>{/if}
            {#if org}<label title="On: everyone in {app.view.activeOrg.name} sees it, for good; it can be deleted, not made yours alone again. Off: only you, on this device. You can share it later."><input type="checkbox" bind:checked={notes.sharing} /> Share with the org</label>{/if}
          </form>
        {/if}
      {/if}
    </div>
    </Pane>
    {#if way}
      <Pane tag="NAVIGATE" color="var(--green)" name={way.name} open={open('way')} onfold={() => fold('way')}>
      <div class="info">
        <span class="green">{way.what}</span>
        {#if way.more}<span>{way.more}</span>{/if}
        {#if way.how}<span class="dim">{way.how}</span>{/if}
        <span class="acts"><button title="Show the whole way" onclick={showWay}>SHOW</button><button onclick={lead.stop}>STOP</button></span>
      </div>
      </Pane>
    {/if}
    {#if orders.length}
      <Pane tag="ORDERS" color="var(--amber)" name={orders.length} open={open('orders')} onfold={() => fold('orders')}>
          <div class="wings">
            {#each orders as order (order.id)}
              <div class="given" style:--c={order.color}>
              <button class="pilot order" class:on={picked === order.item} style:--c={order.color} onclick={() => enter(locate(map, order.item))} title="{order.author}: click to go there">
                <small>{hhmm(order.at)}</small><em>{order.kind}</em><b>{plain(order.where).replaceAll('-', '-\u2060')}</b>
                <i><u>{order.author}</u> {order.text}</i>
              </button>
              {#if order.kind === 'RALLY'}<button class="answer" class:on={lead.target?.id === order.item} title="Head there: shows the jump that ends closest, and your wing sees you're coming" onclick={() => answer(order)}>ANSWER</button>{/if}
              </div>
            {/each}
          </div>
      </Pane>
    {/if}
    {#if roster.length}
      <Pane tag="ONLINE" color="var(--cyan)" name={roster.reduce((sum, { people }) => sum + people.length, 0)} open={open('online')} onfold={() => fold('online')}>
          <div class="wings">
            {#each roster as wing (wing.id)}
              <h4 style:color={wing.color ?? 'var(--orange)'}>{wing.name.toUpperCase()} <small>{wing.people.length}</small></h4>
              {#each wing.people as pilot (pilot.id)}
                {@const spot = pilot.to ?? pilot.place}
                {@const where = !pilot.hud ? 'NOT IN GAME' : pilot.to ? `→ ${plain(pilot.to.text.name)}` : pilot.says}
                <button class="pilot" class:away={pilot.away} disabled={!spot} onclick={() => visit(spot)}
                  title={[pilot.name, where, pilot.away && 'on another server', spot ? 'click to go there' : 'no known place'].filter(Boolean).join(' · ')}>
                  <Badge mode={mode(pilot.hud)} size={0.45} />
                  <b class:own={pilot.own}>{pilot.name}</b>
                  <span class:to={pilot.to}>{where}</span>
                </button>
              {/each}
            {/each}
          </div>
      </Pane>
    {/if}
    </div>
    <div class="side" bind:this={sidePanel}>
    {#if chosen && chosen.system === system}
      <Pane tag={chosen.kind.toUpperCase()} color={COLORS[chosen.kind]} name={plain(chosen.text.name)} open={open('place')} onfold={() => fold('place')}>
      <div class="info">
        <span class="dim">{path(chosen)}</span>
        {#if chosen.radius}<span><i>RADIUS</i> {length(chosen.radius)}</span>{/if}
        {#if you && you.id !== chosen.id && you.system === chosen.system}
          <span><i>FROM YOU</i> {length(distance(you.at, chosen.at))}</span>
          {#if distance(you.at, chosen.at) > 1e6}<Jump metres={distance(you.at, chosen.at)} />{/if}
        {/if}
        {#if chosen.ground === true}<span class="dim">{chosen.degrees}</span>{:else if ground}<span><i>SECTOR</i> {sectorAt(map, chosen)}</span>{/if}
        {#if ground && star}<Sun place={chosen} body={ground} {star} />{/if}
        {#if chosen.text.name === EXEC}<HangarClock size={22} />{/if}
        <div class="acts">
        <button onclick={() => visit(chosen)}>FOCUS</button>
        <button class:on={lead.target?.id === chosen.id} title="Draws the way on the map, and the compass on the overlay leads you there. Your wing sees where you're headed." onclick={() => navigate(chosen)}>NAVIGATE</button>
        {#if chosen.site || chosen.ground}<button onclick={() => enter(chosen)}>CLOSE UP</button>{/if}
        {#each doors as [file, hash, text] (file)}
          <button disabled={opening?.file === file && !opening.failed} onclick={() => openInterior([file, hash], doors.length > 1 ? text : chosen.text.name)}>{doors.length > 1 ? plain(text).toUpperCase() : 'GO INSIDE'}</button>
        {/each}
        </div>
        {#if opening?.failed}<span class="dim">Its inside could not be loaded</span>{/if}
          <div class="marks">
            {#each [...board.of('marker'), ...notes.all].filter((entry) => entry.item === chosen.id) as entry (entry.id)}
              {@const { kind, text, color } = mark(entry)}
              <span class:away={elsewhere(entry, presence.shard)}><b style:color>{kind}</b> {text} <span class="dim">{entry.author} {entry.kind === 'note' ? (entry.place ? shortShard(entry.place) : 'every server') : hhmm(entry.at)}</span>
                {#if notes.may(entry)}<Sure label="Remove" title={entry.own ? 'Delete it' : 'Delete it for everyone'} onsure={() => notes.remove(entry)}>×</Sure>{/if}</span>
            {/each}
            {#if org}
              <h4>ORDER FOR THE ORG, 2 HOURS</h4>
              <input maxlength="100" placeholder="Words with it, if any" aria-label="Words for the order" bind:value={orderText} />
              <span class="kinds">{#each Object.entries(MARKS) as [kind, color] (kind)}<button style:color title="Everyone in {app.view.activeOrg.name} gets it here and on the overlay" onclick={() => putMark(kind)}>{kind}</button>{/each}</span>
            {/if}
            <h4>NOTE, UNTIL IT'S DELETED</h4>
            <span class="kinds"><input maxlength="120" placeholder="What's worth knowing here" aria-label="Note" bind:value={markText} bind:this={noteField} />
              <button disabled={!markText.trim()} title="{org && notes.sharing ? `For ${app.view.activeOrg.name}, until someone deletes it.` : 'Only you see it, until you delete it.'} Its server: {everywhere || !server ? 'every one' : shortShard(server)}." onclick={putNote}>ADD NOTE</button></span>
            {#if server}<label class="framed"><span>FOR</span><select bind:value={everywhere}><option value={false}>{shortShard(server)}</option><option value={true}>Every server</option></select></label>{/if}
            {#if org}<label title="On: everyone in {app.view.activeOrg.name} sees it, for good; it can be deleted, not made yours alone again. Off: only you, on this device. You can share it later."><input type="checkbox" bind:checked={notes.sharing} /> Share with the org</label>{/if}
            {#if board.error}<span class="dim">{board.error}</span>{/if}
          </div>
      </div>
      </Pane>
    {/if}
    {#if mining && (seek || (fields.length && chosen.system === system))}
      <Deposits
        {mining}
        {fields}
        places={bearing}
        bind:seek
        open={open('rocks')}
        onfold={() => fold('rocks')}
        onvisit={(id) => enter(map.byId.get(id))}
        onbreak={(name) => openBreak(mining.elements.findLast((ore) => ore.text?.name === name)?.id ?? '')}
      />
    {/if}
    </div>
    <span class="hint">{coarse ? 'DRAG turn · TWO FINGERS move and zoom · DOUBLE-TAP close up · HOLD mark' : 'DRAG turn · RIGHT-DRAG move · SHIFT-DRAG tilt · WHEEL zoom · DOUBLE-CLICK fly there · RIGHT-CLICK mark'}</span>
    <div class="bar" class:head={popped} bind:clientHeight={high}>
      <label class="framed"><span>System</span><select value={system} onchange={(event) => overview(event.currentTarget.value)}>{#each SYSTEMS as [id, name] (id)}<option value={id}>{name}</option>{/each}</select></label>
      <Search items={[...squares, ...items]} bind:query={typed} onpick={(item) => (item.sector ? toSector(item) : item.ore ? ((seek = item.name), reveal('rocks')) : enter(map.byId.get(item.id)))} placeholder="Find a place, an ore or a sector" />
      <button onclick={() => overview()}>WHOLE SYSTEM</button>
      <button disabled={!you} title="Fly to where you are" onclick={() => visit(you)}>MY POSITION</button>
      <button class="notes" title="Everything you and your org wrote on the map, and notes from coordinates" onclick={() => (listing = true)}>NOTES ({notes.all.length})</button>
    </div>
    <div class="legend" bind:clientHeight={tall}>
      <Pane tag="LEGEND" title="What the map shows, each to switch on and off" open={open('legend')} onfold={() => fold('legend')}>
        {#each LAYERS as [kind, label] (kind)}
          <button class="layer" aria-pressed={layers.includes(kind)} style:--c={COLORS[kind]} onclick={() => toggle(kind)}>{label}</button>
        {/each}
        <button class="layer" aria-pressed={hidden} style:--c={LIGHT} title="Places the game hides from its own star map" onclick={() => (hidden = !hidden)}>GAME-HIDDEN</button>
        <button class="layer" aria-pressed={sectors} style:--c={LIGHT} title="Cuts planets and moons into named squares (D7), each into nine by number pad, 7 8 9 in the north (D7-5). StarWing's own: the game doesn't know them. Type one in the search to fly there." onclick={() => (sectors = !sectors)}>SECTORS</button>
        <button class="layer" aria-pressed={sky} style:--c={LIGHT} title="The system's own sky from the game: its nebulas and stars." onclick={() => (sky = !sky)}>SKY</button>
      </Pane>
    </div>
    {#if interior}
      {#key interior}<Interior name={interior.name} shapes={interior.shapes} wings={interior.wings} onback={() => (interior = null)} />{/key}
    {/if}
  </div>
{/if}

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 4px 6px;
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    padding-right: var(--corner, 0); /* a window's own buttons, set by App */
    pointer-events: none;
  }
  .bar.head {
    pointer-events: auto; /* a window of its own is moved by it */
  }
  .bar > :global(*) {
    pointer-events: auto;
  }
  .bar > :global(.search) {
    margin: 0;
  }
  .bar > button:not(:hover):disabled {
    opacity: 1;
    color: var(--grey);
  }
  .legend {
    position: absolute;
    right: 0;
    bottom: 0;
  }
  .legend > :global(.pane.open) {
    width: 130px;
  }
  .layer {
    display: block;
    width: 100%;
    padding: 0 6px;
    border: none;
    border-left: 3px solid var(--off);
    background: transparent;
    color: var(--grey);
    font-size: 12px;
    text-align: left;
  }
  .layer[aria-pressed='true'] {
    border-left-color: var(--c);
    color: var(--c);
  }
  .view {
    position: relative;
    height: 100%;
    min-height: 260px;
    overflow: hidden;
  }
  svg {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none; /* a finger held down would select names */
    -webkit-touch-callout: none;
  }
  svg:active {
    cursor: grabbing;
  }
  .stalk,
  .route {
    fill: none;
    pointer-events: none;
  }
  .stalk {
    stroke: var(--cyan);
    stroke-opacity: 0.35;
    stroke-dasharray: 2 4;
  }
  .route {
    stroke: var(--cyan);
    stroke-width: 1.5;
    stroke-dasharray: 8 5;
  }
  /* A jump's way, or the one NAVIGATE leads (green; what you fly by hand is dimmer). */
  .way {
    fill: var(--green);
    pointer-events: none;
  }
  .way.cyan {
    fill: var(--cyan);
  }
  .way.hand {
    opacity: 0.6;
  }
  .course {
    fill: none;
    stroke: var(--green);
    stroke-width: 1.5;
    pointer-events: none;
  }
  /* How far off an estimated spot may be. */
  .drift {
    fill: none;
    stroke: var(--cyan);
    stroke-opacity: 0.4;
    stroke-dasharray: 3 5;
    pointer-events: none;
  }
  .headed {
    stroke: var(--white);
    stroke-opacity: 0.45;
    stroke-dasharray: 1 5;
  }
  .flown {
    stroke-dasharray: none;
    stroke-opacity: 0.5;
  }
  /* Ships and cards stand over the map, which stays clickable through them; spots count from the middle. */
  .crew {
    position: absolute;
    left: 50%;
    top: 50%;
    pointer-events: none;
  }
  .ship,
  .card {
    position: absolute;
  }
  .ship {
    mix-blend-mode: lighten;
  }
  /* A thin line from each pilot's ships to their card. */
  .leads {
    position: absolute;
    overflow: visible;
    width: 1px;
    height: 1px;
  }
  .leads line {
    stroke: var(--cyan);
    stroke-opacity: 0.55;
  }
  .leads line.own {
    stroke: var(--green);
  }
  /* No model: a plain square where the ship would be. The name stands under it when its card has no room. */
  .ship > i {
    display: block;
    width: 8px;
    height: 8px;
    margin: 20px;
    background: var(--cyan);
  }
  .ship > b {
    position: absolute;
    top: 36px;
    left: 50%;
    translate: -50% 0;
    color: var(--cyan);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }
  .ship > b.own {
    color: var(--green);
  }
  .card {
    box-sizing: border-box;
    padding: 2px 5px;
    background: rgba(0, 0, 0, 0.72);
    border-left: 2px solid var(--cyan);
    font-size: 12px;
    line-height: 14px;
  }
  .card.own {
    border-left-color: var(--green);
  }
  .card span {
    display: flex;
    align-items: baseline;
    gap: 4px;
    white-space: nowrap;
  }
  .card i {
    color: var(--grey);
    font-size: 10px;
    font-style: normal;
  }
  .card u {
    min-width: 2.2ch;
    text-align: right;
    text-decoration: none;
    font-variant-numeric: tabular-nums;
  }
  .card u.far {
    margin-left: auto;
    color: var(--grey);
  }
  .card b {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--white);
    font-weight: 600;
  }
  .card b.own {
    color: var(--green);
  }
  .card b.cyan {
    flex: none;
    color: var(--cyan);
    font-size: 14px;
    font-variant-numeric: tabular-nums;
  }
  .card em {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--grey);
    font-size: 10px;
    font-style: normal;
  }
  .card em.aboard {
    margin-inline-start: auto;
    text-transform: uppercase;
  }
  .card span em.to {
    color: var(--cyan);
    font-size: 12px;
  }
  .card .add em {
    color: var(--white);
    font-size: 12px;
  }
  .card .away {
    opacity: 0.55;
  }
  .place {
    cursor: pointer;
    outline: none;
  }
  .behind {
    opacity: 0.3;
  }
  .hit {
    fill: transparent;
  }
  .mark {
    fill: var(--c);
    stroke: var(--c);
  }
  .hollow {
    fill: none;
    stroke-width: 1.5;
  }
  text {
    font-size: 12px;
    fill: var(--c);
    paint-order: stroke;
    stroke: var(--background);
    stroke-width: 3px;
  }
  .goal {
    fill: none;
    stroke: var(--cyan);
    stroke-width: 2;
    pointer-events: none;
  }
  .you {
    pointer-events: none;
  }
  .you path {
    fill: var(--green);
    stroke: var(--background);
  }
  .you text {
    fill: var(--green);
    text-anchor: middle;
    font-size: 13px;
  }
  .flag {
    pointer-events: none;
  }
  .away {
    opacity: 0.4;
  }
  .flag path {
    fill: var(--c);
    stroke: var(--background);
  }
  .flag text {
    fill: var(--c);
    font-size: 13px;
  }
  .marks {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 6px;
  }
  .marks :global(button) {
    padding: 0 8px;
  }
  .kinds {
    display: flex;
    gap: 4px;
  }
  .kinds input {
    flex: 1;
    min-width: 0;
  }
  .marks h4 {
    margin: 6px 0 0;
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .mate path {
    fill: var(--cyan);
  }
  .mate text {
    fill: var(--cyan);
  }
  .info {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
  }
  /* You, then who is online; what doesn't fit scrolls. */
  .left {
    position: absolute;
    top: var(--top);
    left: 0;
    bottom: 22px; /* the hint */
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    pointer-events: none;
  }
  .pilot,
  .pilot:is(:hover, :active):not(:disabled) {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: left;
  }
  h4 {
    margin: 4px 0 1px;
    font-size: 13px;
    font-weight: 600;
  }
  h4 small {
    color: var(--grey);
  }
  .pilot {
    width: 100%;
    height: 21px;
    font-size: 13px;
    white-space: nowrap;
  }
  .pilot:hover:not(:disabled) {
    background: rgba(0, 230, 255, 0.14);
  }
  .pilot:disabled {
    opacity: 1;
  }
  .pilot.away {
    opacity: 0.55;
  }
  .pilot b,
  .pilot span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pilot b {
    flex: none;
    max-width: 110px;
    font-size: 14px;
    font-weight: 600;
  }
  .pilot b.own {
    color: var(--green);
  }
  .pilot span {
    flex: 1;
    min-width: 0;
    text-align: right;
    color: var(--grey);
  }
  .pilot span.to {
    color: var(--cyan);
  }
  .order,
  .order:is(:hover, :active):not(:disabled) {
    flex-wrap: wrap;
    gap: 0 6px;
    height: auto;
    padding: 2px 0 2px 5px;
  }
  .given {
    display: flex;
    align-items: stretch;
    border-left: 2px solid var(--c);
    margin-top: 3px;
  }
  .given .order {
    flex: 1;
    min-width: 0;
  }
  .answer {
    flex: none;
    height: auto;
    padding: 0 6px;
    font-size: 12px;
  }
  .sector {
    fill: var(--white);
    font-size: 10px;
    stroke-width: 2px;
    opacity: 0.45;
    pointer-events: none;
  }
  .order.on {
    background: rgba(255, 153, 0, 0.14);
  }
  .order small {
    color: var(--grey);
    font-size: 12px;
  }
  .order em {
    color: var(--c);
    font-size: 12px;
    font-style: normal;
  }
  .order b {
    flex: 1;
    min-width: 0;
    max-width: none;
    white-space: normal;
  }
  .order u {
    color: var(--grey);
    text-decoration: none;
  }
  .order i {
    flex-basis: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--white);
  }
  .exact {
    align-self: flex-start;
    margin-top: 4px;
    padding: 0 6px;
    font-size: 12px;
    pointer-events: auto;
  }
  .exact.on {
    background: var(--orange);
    color: #000;
  }
  .mine {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    margin-top: 4px;
    pointer-events: auto;
  }
  .mine > input {
    flex: 1 0 100%;
    min-width: 0;
  }
  .mine b {
    font-size: 14px;
  }
  .green {
    color: var(--green);
  }
  .hint-spot {
    max-width: 220px;
    white-space: normal;
  }
  /* The picked place, then its rocks, mirrored so they hug the right edge; the map stays draggable between and around them. */
  .side {
    position: absolute;
    top: var(--top);
    right: 0;
    bottom: var(--foot);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    pointer-events: none;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 2px;
  }
  .holds {
    fill: none;
    stroke: var(--green);
    stroke-width: 2;
    pointer-events: none;
  }
  text.chance {
    fill: var(--green);
  }
  .info b {
    font-size: 17px;
    color: var(--white);
  }
  i {
    font-style: normal;
    color: var(--orange);
    font-size: 12px;
  }
  .cyan {
    color: var(--cyan);
  }
  .dim,
  .hint {
    color: var(--grey);
    font-size: 13px;
  }
  .hint {
    position: absolute;
    left: 4px;
    bottom: 0;
    pointer-events: none;
  }
  .narrow > .left {
    z-index: 1; /* an open one over the other side's titles */
  }
  .narrow :global(.pane:not(.open)) {
    max-width: 170px;
  }
  .narrow > .legend {
    bottom: 20px; /* the hint runs under it */
  }
  .narrow > .hint {
    left: 0;
    right: 0;
    text-align: center;
  }
  @media (max-width: 700px) {
    .bar > button {
      flex: 1 1 auto;
      padding: 0 8px;
    }
    .bar > :global(.search) {
      flex: 1;
      width: auto;
      min-width: 150px;
    }
  }
  .enhance {
    position: absolute;
    inset: 0;
    pointer-events: none;
    fill: none;
  }
  .enhance path,
  .enhance rect {
    shape-rendering: crispEdges;
  }
  .enhance .grid {
    stroke: rgba(0, 229, 255, 0.2);
  }
  .enhance .ticks {
    stroke: rgba(0, 229, 255, 0.6);
  }
  .enhance .aim {
    stroke: var(--cyan);
    stroke-width: 2;
  }
  .enhance rect {
    stroke: var(--amber);
    stroke-width: 1;
  }
  .enhance .next {
    stroke-width: 4;
  }
  .enhance text {
    fill: var(--cyan);
    font-size: 20px;
    letter-spacing: 2px;
  }
  .enhance .level {
    fill: var(--amber);
    font-size: 14px;
    letter-spacing: 1px;
  }
</style>
