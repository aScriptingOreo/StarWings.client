<script module>
  // Where the log last placed you, kept while its newer codes (mission beacons) name no known place.
  let last = null;
  // Where each pilot was before their jump, and when its last reading came (memberId → place id, `{ jump, at }`).
  const origins = new Map();
  const heard = new Map();
</script>

<script>
  import { tick, untrack } from 'svelte';
  import { cubicInOut } from 'svelte/easing';
  import NoData from './NoData.svelte';
  import Notice from '../hud/Notice.svelte';
  import Deposits from './Deposits.svelte';
  import Interior from './Interior.svelte';
  import Survey from './Survey.svelte';
  import Scanning from '../hud/Scanning.svelte';
  import Search from '../hud/Search.svelte';
  import Section from '../hud/Section.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import Tag from '../hud/Tag.svelte';
  import { plain } from '../lib/markup.js';
  import Jump, { load as loadVehicles } from '../hud/Jump.svelte';
  import Menu from '../hud/Menu.svelte';
  import ShipIcon from '../hud/ShipIcon.svelte';
  import { SIZE } from '../lib/shipicons.js';
  import { along, clock as countdown, heading, running, seat } from '../lib/pilots.js';
  import { flown } from '../lib/quantum.js';
  import { clock as time } from '../lib/clock.svelte.js';
  import HangarClock from '../hud/HangarClock.svelte';
  import { PLACE as EXEC } from '../lib/hangar.js';
  import { askHangar } from '../lib/hangar.svelte.js';
  import { add, chain, declutter, distance, facing, groundCode, index, length, level, locate, merge, orbit, project, resolve, sphere, stand, systemOf, touch } from '../lib/map.js';
  import { familiesOf, furnish, terrain, unpack } from '../lib/site.js';
  import { calm, lasting } from '../lib/calm.svelte.js';
  import { blink, plot, typing } from '../lib/mapfx.js';
  import { spotSays } from '../lib/spot.svelte.js';
  import { app, gameData, mapFile, setExactSpot, remember, remembered } from '../lib/store.svelte.js';
  import { indexed, placesOf, rocksAt } from '../lib/mining.js';
  import { jump, openBreak, percent } from '../lib/missions.svelte.js';
  import { MARKS, mark } from '../lib/board.js';
  import { board } from '../lib/board.svelte.js';
  import { hhmm, level as gauge } from '../lib/hud.js';

  // Places and their positions come from the game files (map files, from the server: the systems at
  // once, each body's places and each place's survey when you get to them); your own spot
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
  let asked = new Set();
  let shapes = {}; // links to the buildings several places share, by family
  async function load(now) {
    const root = await mapFile('map');
    if (now === version) shapes = root?.shapes ?? {};
    const files = await Promise.all(Object.entries(root?.systems ?? {}).map(async ([id, link]) => [id, await mapFile(...link)]));
    if (now !== version) return; // a newer pack came in meanwhile
    systems = Object.fromEntries(files.filter(([, file]) => file));
    bodies = {};
    asked = new Set();
    map = Object.keys(systems).length ? index(merge(systems, bodies)) : null;
  }
  /** Fetches what's on a body, once; its markers then print in. */
  async function need(body) {
    const link = Object.values(systems).find((file) => file.bodies[body])?.bodies[body];
    if (!link || asked.has(body)) return;
    asked.add(body);
    const now = version;
    const file = await mapFile(...link);
    if (now !== version) return;
    if (!file) return void setTimeout(() => asked.delete(body), 10_000); // offline: try again later
    bodies[body] = file;
    map = index(merge(systems, bodies));
    if (phase !== 'wires') points();
  }

  // The survey (close-up) of one place, once its file is in.
  let surveyed = $state(null); // place id
  let survey = $state.raw(null); // { id, shapes, parts }
  let unsurveyed = $state(null); // the place whose survey just failed to load
  async function openSurvey(place) {
    if (!place?.site) return;
    surveyed = place.id;
    survey = null;
    unsurveyed = null;
    // Null when it can't be had (offline, never opened before); bad or older data must not hang the view.
    const loaded = await closeUp(place).catch((error) => void console.warn('survey', place.id, error));
    if (surveyed !== place.id) return;
    if (loaded) return void (survey = loaded);
    unsurveyed = place.text.name;
    leave();
  }
  // The inside of a surveyed building: its file is named by the survey's (`interiors`), or by `?interior=` (previews).
  let interior = $state.raw(null); // { id of the survey it's in, name, shapes, wings }
  let opening = $state.raw(null); // { id, failed }
  async function openInterior(link, name) {
    const mine = (opening = { id: surveyed, failed: false });
    const loaded = await (async () => {
      const file = await mapFile(...link);
      return file && { id: mine.id, name, wings: file.wings, shapes: await Promise.all(file.shapes.map(async (shape) => ({ ...shape, mesh: await unpack(shape) }))) };
    })().catch((error) => void console.warn('interior', link, error));
    if (opening !== mine || surveyed !== mine.id) return;
    opening = loaded ? null : { ...mine, failed: true };
    interior = loaded ?? null;
  }
  async function closeUp(place) {
    const file = await mapFile(...place.site);
    if (!file) return null;
    const families = familiesOf(file).filter((family) => shapes[family]);
    const shared = Object.fromEntries(await Promise.all(families.map(async (family) => [family, await mapFile(...shapes[family])])));
    const full = furnish(file, shared);
    const meshes = await Promise.all(full.shapes.map(async (shape) => shape && { ...shape, mesh: await unpack(shape) }));
    return { id: place.id, ...full, shapes: meshes, terrain: full.terrain ? await terrain(full.terrain) : null, sea: full.terrain?.sea ?? null };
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
  let camera = $state.raw({ target: [0, 0, 0], yaw: 0.5, pitch: TILT, scale: 1e-8 });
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
  const CLOSE = 1 / 50;

  // Print-in: wireframes and orbits plot first (`wires`), then markers blink on and names type
  // out one by one (`points`), then things just appear as they come into view (`idle`).
  let phase = $state('wires');
  let plotting = $state(true); // wires draw themselves; not while flying, they're already there
  // Part of the wires' keys, so a print-in makes them anew. Not a {#key} around their {#each}: Svelte
  // 5.59 loses track of the items when both change at once.
  let round = $state(0);
  let clock;
  function points() {
    clearTimeout(clock);
    plotting = false;
    phase = 'points';
    clock = setTimeout(() => (phase = 'idle'), lasting(3000));
  }
  function printIn() {
    clearTimeout(clock);
    phase = 'wires';
    plotting = true;
    round++;
    clock = setTimeout(points, lasting(700));
  }
  $effect(() => () => clearTimeout(clock));

  /** Flies to a camera, then prints its markers; a newer flight or a drag takes over. */
  let flight = 0;
  let arrive = null; // what a finished flight does instead of printing markers
  function land() {
    if (!flight) return;
    cancelAnimationFrame(flight);
    flight = 0;
    arrive = before = null;
    if (phase === 'wires') points();
  }
  function fly(next, then = null) {
    arrive = then;
    cancelAnimationFrame(flight);
    clearTimeout(clock);
    phase = 'wires';
    plotting = false;
    const from = camera;
    const start = performance.now();
    const step = (now) => {
      const t = calm() ? 1 : Math.min(1, (now - start) / 500);
      const part = cubicInOut(t);
      camera = {
        ...camera,
        target: from.target.map((value, axis) => value + (next.target[axis] - value) * part),
        scale: from.scale * (next.scale / from.scale) ** part,
        pitch: from.pitch + ((next.pitch ?? from.pitch) - from.pitch) * part,
      };
      if (t < 1) return void (flight = requestAnimationFrame(step));
      if (!arrive) return land();
      const done = arrive;
      flight = 0;
      arrive = null;
      done();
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
  function visit(place) {
    if (!place) return;
    picked = place.id;
    surveyed = before = null;
    const next = frame(place);
    if (place.system === system) return fly(next);
    // Another system: nothing to fly through.
    land();
    system = place.system;
    camera = { ...camera, ...next };
    printIn();
  }
  // Into a place's survey and back out to exactly where you were.
  let before = null; // camera
  function enter(place) {
    if (!place.site || place.system !== system) return visit(place);
    picked = place.id;
    before ??= camera;
    fly({ target: place.at, scale: Math.max(camera.scale, fit(15_000)) }, () => openSurvey(place));
  }
  function leave() {
    surveyed = null;
    survey = interior = opening = null;
    if (before) fly(before);
    else printIn();
    before = null;
  }
  function overview(to = system) {
    surveyed = before = null;
    if (to === system) return fly({ target: star.at, scale: wide, pitch: TILT });
    land();
    picked = null;
    system = to;
    camera = { ...camera, target: star?.at ?? [0, 0, 0], scale: wide, pitch: TILT };
    printIn();
  }

  // Opens on you (once the data and the size are there), else on the whole system you're in. Sent here
  // to a place (a shop in FINDER): on that place, turned so it's on the near side of its body.
  let opened = false;
  $effect(() => {
    if (opened || !map || !width) return;
    opened = true;
    untrack(async () => {
      const sent = map.byId.get(jump.place ?? preset.get('focus'));
      jump.place = null;
      const first = sent ?? (drifting && !found ? null : you);
      const body = first?.loose && chain(map, first).find((spot) => spot.radius);
      if (body) {
        system = first.system; // its files may take a moment
        await need(body.id);
      }
      const start = map.byId.get(first?.id) ?? null;
      system = preset.get('system') ?? start?.system ?? drifting ?? system;
      camera = { ...camera, ...(start ? frame(start) : { target: star.at, scale: wide }) };
      const ground = sent && !start.loose && chain(map, start).slice(1).find((spot) => spot.radius);
      if (ground && ground.kind !== 'star') camera = { ...camera, yaw: facing(start.at.map((part, axis) => part - ground.at[axis])) };
      picked = start?.id ?? null;
      printIn();
    });
  });

  // Drag turns, the wheel zooms. Capture starts with the drag, so plain clicks still reach places.
  let drag = null;
  function down(event) {
    if (event.button === 0) drag = { x: event.clientX, y: event.clientY, camera, moved: false };
  }
  function move(event) {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      land();
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const pitch = Math.min(Math.PI / 2, Math.max(-Math.PI / 2, drag.camera.pitch + dy * 0.006));
    camera = { ...camera, yaw: drag.camera.yaw + dx * 0.006, pitch };
  }
  const up = () => (drag = null);
  /** Wheel listener by hand: Svelte's are passive, and the page would scroll too. */
  function zooms(node) {
    const wheel = (event) => {
      event.preventDefault();
      land();
      before = null;
      camera = { ...camera, scale: Math.min(CLOSE, Math.max(wide / 3, camera.scale * Math.exp(-event.deltaY * 0.0015))) };
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }

  /** Whether the body a place is on or around stands in front of it. */
  function shadowed(place, spot) {
    const ball = chain(map, place).slice(1).find((held) => held.radius);
    const middle = ball && ball.kind !== 'star' && project(camera, ball.at);
    return Boolean(middle) && spot.depth < middle.depth && Math.hypot(spot.x - middle.x, spot.y - middle.y) < ball.radius * camera.scale;
  }

  // What's on screen. A place shows once it stands clear of what it sits at, so zooming in reveals
  // more. Lagrange and jump points that hold a station show as that station.
  let staffed = $derived(new Set(spots.filter((place) => place.kind === 'station').map((place) => place.parent)));
  let marked = $derived(new Set([picked, you?.id, bound?.id, ...board.of('marker').map((entry) => entry.item)]));
  let drawn = $derived.by(() => {
    const out = [];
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
      const size = body ? place.radius * camera.scale : 0;
      if (Math.abs(spot.x) > width / 2 + size + 20 || Math.abs(spot.y) > height / 2 + size + 20) continue;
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
      out.push({ place, ...spot, size, behind, dot: body ? (place.kind === 'moon' ? 3 : 4.5) : 3 });
    }
    return out;
  });
  // Until the wires are done only bodies show, unnamed.
  let shownSpots = $derived((phase === 'wires' ? drawn.filter((spot) => spot.place.radius) : drawn).toSorted((a, b) => rank(a) - rank(b)));
  const turnOf = (index) => Math.min(1400, index * 45);
  const WIRE = 8; // px: smaller bodies are dots
  let wires = $derived(drawn.filter((spot) => spot.size >= WIRE).map((spot) => ({ ...spot, key: `${round}:${spot.place.id}`, ...sphere(camera, spot.place.at, spot.place.radius) })));
  // Orbits: planets around the star, moons around their planet, while they fit the view.
  let orbits = $derived(
    spots
      .filter((place) => place.kind === 'planet' || place.kind === 'moon')
      .map((place) => ({ place, center: map.byId.get(place.parent)?.at ?? [0, 0, 0], radius: Math.hypot(place.pos[0], place.pos[1]) }))
      .filter(({ radius }) => radius * camera.scale > 20 && radius * camera.scale < 4000)
      .map(({ place, center, radius }) => ({ key: `${round}:${place.id}`, path: orbit(camera, add(center, [0, 0, place.pos[2]]), radius) })),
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
    const { x, y, depth } = project(camera, place.at);
    return { x, y: place.radius ? y - Math.max(6, place.radius * camera.scale) : y, behind: shadowed(place, { x, y, depth }) };
  }
  let pin = $derived(pinAt(you));
  let goal = $derived(pinAt(bound));
  // You and your wing (everyone in ORG VIEW): at the last place their own app named, or on the line of their jump.
  let pilots = $derived.by(() => {
    if (!map) return [];
    const members = (app.view.wing?.members ?? []).filter((member) => member.memberId !== app.view.ownId);
    return [{ memberId: 'you', displayName: 'YOU', hud, presence, own: true }, ...members].map((one) => {
      const id = one.memberId;
      const place = one.own ? found : stand(map, one.hud, one.presence);
      const ship = one.hud?.type === 'Ship' ? one.hud : null;
      const pilot = { id, name: one.displayName, own: Boolean(one.own), hud: one.hud, ship, place, away: Boolean(presence.shard && one.presence?.shard && one.presence.shard !== presence.shard) };
      const jump = ship?.jump;
      const before = locate(map, origins.get(id)) ?? (place?.kind === 'star' ? null : place);
      const to = jump && resolve(map, jump.to ?? one.presence?.qtCode, { system: before?.system });
      if (!to) {
        if (!jump && place && place.kind !== 'star') origins.set(id, place.id);
        return pilot;
      }
      const known = heard.get(id)?.jump;
      if (known?.eta !== jump.eta || known?.left !== jump.left) heard.set(id, { jump, at: Date.now() });
      // Seen only once they were under way: no line, just the ship at its destination.
      return { ...pilot, to, from: before && before.system === to.system && before.id !== to.id ? before : null, ...heard.get(id) };
    });
  });
  let flyers = $derived(
    pilots
      .filter(({ to }) => to?.system === system)
      .map((pilot) => {
        const now = running(pilot.jump, time.now - pilot.at);
        const [from, to] = [pilot.from?.at, pilot.to.at];
        const spot = project(camera, from ? along(from, to, now.left) : to);
        return { ...pilot, ...now, x: spot.x, y: spot.y, start: from && project(camera, from), end: project(camera, to), axes: heading(from ? to.map((value, axis) => value - from[axis]) : [0, 1, 0]) };
      }),
  );
  let flying = $derived(flyers.find((pilot) => pilot.own));
  // Everyone else, one mark per place, their ships under it.
  let mates = $derived.by(() => {
    const at = new Map();
    for (const pilot of pilots) {
      const spot = !pilot.to && pilot.place && pinAt(pilot.place);
      if (!spot) continue;
      const { place } = pilot;
      // Below the spot: your own pin stands on top.
      const mark = at.get(place.id) ?? { id: place.id, x: spot.x, y: project(camera, (place.loose ? map.byId.get(place.parent) : place).at).y, people: [], ships: [] };
      if (!pilot.own) mark.people.push(pilot);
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
  const CARD = 210;
  const MOST = 4; // people on one card
  let cards = $derived.by(() => {
    const high = (rows) => 8 + rows * 16;
    const all = [
      ...flyers.map((pilot) => ({ id: `jump:${pilot.id}`, x: pilot.x, y: pilot.y, w: CARD, h: high(2), gap: SIZE / 2, people: [pilot], jump: pilot })),
      ...mates.filter(({ people }) => people.length).map(({ id, x, y, people, ships }) => ({
        id: `at:${id}`, x, y: ships.length ? y + 12 + SIZE / 2 : y + 8, w: CARD, h: high(Math.min(people.length, MOST) + (people.length > MOST)), gap: ships.length ? SIZE / 2 + 2 : 14, people,
      })),
    ];
    const poles = flags.map(({ x, y, lines }) => [x - 4, y - 36 - Math.min(lines.length, 3) * 13, 24 + 6.5 * Math.max(...lines.slice(0, 3).map((line) => line.length)), 40 + Math.min(lines.length, 3) * 13]);
    const seats = seat(all, width, height, poles);
    return all.filter(({ id }) => seats.has(id)).map((card) => ({ ...card, left: seats.get(card.id)[0], top: seats.get(card.id)[1] }));
  });
  let carded = $derived(new Set(cards.map(({ id }) => id)));
  // Marks the org put on places (rally, hostile, loot), gone after two hours. Read again when one changes.
  board.refresh();
  let flags = $derived.by(() => {
    const at = new Map();
    for (const entry of map ? board.of('marker') : []) {
      const spot = pinAt(locate(map, entry.item));
      if (!spot) continue;
      const { kind, text, color } = mark(entry);
      const flag = at.get(entry.item) ?? { id: entry.item, ...spot, color, lines: [] };
      flag.lines.push(text ? `${kind}: ${text}` : kind);
      at.set(entry.item, flag);
    }
    return [...at.values()];
  });
  let markText = $state('');
  const putMark = async (kind) => (await board.post({ kind: 'marker', item: chosen.id, note: `${kind} ${markText.trim()}`.trim() })) && (markText = '');
  const crowd = (people) => people.slice(0, 3).map(({ name }) => name).join(', ') + (people.length > 3 ? ` +${people.length - 3}` : '');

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
    return body.size < GROUND || body.place.kind === 'star' ? body.place : locate(map, groundCode(body.place, touch(camera, body.place, spot)));
  }
  function ask(event) {
    event.preventDefault();
    drag = null;
    const box = event.currentTarget.getBoundingClientRect();
    const [x, y] = [event.clientX - box.left, event.clientY - box.top];
    const place = aimed(event.target, { x: x - width / 2, y: y - height / 2 });
    if (!place) {
      const items = [{ text: 'WHOLE SYSTEM', run: () => overview() }, ...(you ? [{ text: 'LOCATE ME', run: () => visit(you) }] : [])];
      return void (menu = { x, y, title: SYSTEMS.find(([id]) => id === system)[1], items });
    }
    const items = [{ text: 'FOCUS', run: () => visit(place) }];
    if (place.site) items.push({ text: 'SURVEY AREA', run: () => enter(place) });
    if (app.view.session && app.view.activeOrg) {
      items.push({ text: `MARK FOR ${app.view.activeOrg.name.toUpperCase()}, 2 HOURS` });
      for (const [kind, color] of Object.entries(MARKS)) items.push({ text: kind, color, run: () => ((picked = place.id), board.post({ kind: 'marker', item: place.id, note: kind })) });
      items.push({ text: 'WITH A NOTE…', run: () => ((picked = place.id), tick().then(() => noteField?.focus())) });
      const own = board.of('marker').filter((entry) => entry.item === place.id && (entry.authorId === board.data.you || board.data.manage));
      if (own.length) items.push({ text: 'TAKE DOWN' });
      for (const entry of own) items.push({ text: `${mark(entry).kind} by ${entry.author}`, run: () => board.remove(entry.id) });
    }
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
  // `?survey` opens the focused place's close-up (previews).
  let previewed = !preset.has('survey');
  $effect(() => {
    if (previewed || !chosen?.site) return;
    previewed = true;
    openSurvey(chosen);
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
          ...flyers.filter(({ id }) => !carded.has(`jump:${id}`)).map(({ name, x, y }) => ({ x: x - (name.length + 5) * 3, y: y + 24, text: `${name} 00:00` })),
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
  let spotOn = $derived(chosen?.ground ? pinAt(chosen) : null);
  $effect(() => {
    if (chosen?.text.name === EXEC) askHangar();
  });
  const path = (place) => chain(map, place).slice(1).map((spot) => plain(spot.text.name)).join(' · ');
  // Ores are in the search too; several records can share a name.
  let ores = $derived([...new Map((mining?.elements ?? []).filter((ore) => ore.text).map(({ text }) => [text.name, { id: `ore:${text.name}`, name: text.name, kind: 'ORE', ore: true }])).values()]);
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
  <div class="bar">
    <Tabs tabs={SYSTEMS} tab={system} size={13} onselect={(id) => overview(id)} />
    <Search {items} onpick={(item) => (item.ore ? (seek = item.name) : visit(map.byId.get(item.id)))} placeholder="Find a place or an ore" />
    <button onclick={() => overview()}>SYSTEM</button>
    <button disabled={!you} onclick={() => visit(you)}>LOCATE ME</button>
    <span class="layers">
      {#each LAYERS as [kind, label] (kind)}
        <button class="layer" aria-pressed={layers.includes(kind)} style:--c={COLORS[kind]} onclick={() => toggle(kind)}>{label}</button>
      {/each}
      <button class="layer" aria-pressed={hidden} style:--c={LIGHT} title="Places the game hides from its own star map" onclick={() => (hidden = !hidden)}>GAME-HIDDEN</button>
    </span>
  </div>
  <Section title="STAR MAP">
    <div class="view" bind:clientWidth={width} bind:clientHeight={height}>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <svg
        {@attach zooms}
        viewBox="{-width / 2} {-height / 2} {width || 1} {height || 1}"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={up}
        oncontextmenu={ask}
      >
        {#each orbits as ring (ring.key)}<path class="orbit" d={ring.path} in:plot|global={{ on: plotting }} />{/each}
        {#each stalks as { place, x, y, foot } (place.id)}
          <line class="stalk" x1={x} y1={y} x2={foot.x} y2={foot.y} />
        {/each}
        {#each wires as { key, place, front, back, x, y, size } (key)}
          <path class="wire back" d={back} stroke={COLORS[place.kind]} in:plot|global={{ on: plotting, length: size * 6.3 }} />
          <path class="wire" d={front} stroke={COLORS[place.kind]} in:plot|global={{ on: plotting, length: size * 6.3 }} />
          <circle class="rim" cx={x} cy={y} r={size} stroke={COLORS[place.kind]} in:plot|global={{ on: plotting, length: size * 6.3 }} />
        {/each}
        {#if phase !== 'wires' && pin && goal && !flying}<line class="route" x1={pin.x} y1={pin.y} x2={goal.x} y2={goal.y} />{/if}
        {#if phase !== 'wires'}
          {#each flyers.filter(({ start }) => start) as pilot (pilot.id)}
            <line class="route flown" x1={pilot.start.x} y1={pilot.start.y} x2={pilot.x} y2={pilot.y} />
            <line class="route" x1={pilot.x} y1={pilot.y} x2={pilot.end.x} y2={pilot.end.y} />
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
            ondblclick={() => enter(place)}
            onkeydown={(event) => event.key === 'Enter' && enter(place)}
            onpointerenter={() => (hovered = place.id)}
            onpointerleave={() => (hovered = null)}
          >
            <circle class="hit" r="9" />
            {#if place.id === picked}<rect class="picked" x="-8" y="-8" width="16" height="16" />{/if}
            {#if spot.size >= WIRE}
              <!-- The wireframe is the mark. -->
            {:else if spot.place.radius}
              <circle class="mark" r={spot.dot} />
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
            <path d="M-11 -5V-11H-5M5 -11H11V-5M11 5V11H5M-5 11H-11V5" />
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
            <g class="flag" class:behind={flag.behind} style:--c={flag.color} in:blink|global={{ on: phase === 'points' }} transform="translate({flag.x.toFixed(1)} {flag.y.toFixed(1)})">
              <path d="M0 -4V-46H16L12 -41L16 -36H0" />
              {#each flag.lines.slice(0, 3) as text, index (index)}<text x="20" y={-37 - index * 13}>{text}</text>{/each}
            </g>
          {/each}
        {/if}
        {#if phase !== 'wires' && spotOn}<rect class="picked" class:behind={spotOn.behind} x={spotOn.x - 5} y={spotOn.y - 5} width="10" height="10" />{/if}
        {#if phase !== 'wires' && pin && !flying}
          <g class="you" in:blink|global={{ on: phase === 'points' }} transform="translate({pin.x.toFixed(1)} {pin.y.toFixed(1)})">
            <path d="M0 -5L7 -17H-7Z" />
            <text y="-21">{pinText}</text>
          </g>
        {/if}
      </svg>
      {#if phase !== 'wires'}
        <div class="crew">
          {#each mates as { id, x, y, ships } (id)}
            {#each ships as ship, index (ship.id)}
              <div class="ship" style:translate="{(x + (index - ships.length / 2) * SIZE).toFixed(1)}px {(y + 12).toFixed(1)}px"><ShipIcon vehicle={ship.vehicle} axes={ship.axes} yaw={camera.yaw} pitch={camera.pitch} /></div>
            {/each}
          {/each}
          {#each flyers as pilot (pilot.id)}
            {@const vehicle = vehicleOf(pilot.ship.model)}
            <div class="ship" style:translate="{(pilot.x - SIZE / 2).toFixed(1)}px {(pilot.y - SIZE / 2).toFixed(1)}px">
              {#if vehicle?.model}<ShipIcon {vehicle} axes={pilot.axes} yaw={camera.yaw} pitch={camera.pitch} />{:else}<i></i>{/if}
              {#if !carded.has(`jump:${pilot.id}`)}<b class:own={pilot.own}>{pilot.name}{pilot.eta == null ? '' : ` ${countdown(pilot.eta)}`}</b>{/if}
            </div>
          {/each}
          {#each cards as card (card.id)}
            <div class="card" style:width="{CARD}px" style:height="{card.h}px" style:translate="{card.left.toFixed(1)}px {card.top.toFixed(1)}px">
              {#each card.people.slice(0, MOST) as pilot (pilot.id)}
                <span class:away={pilot.away} title={pilot.away ? 'On another server' : null}>
                  <b class:own={pilot.own}>{pilot.name}</b>
                  <em>{pilot.away ? 'OTHER SERVER' : pilot.ship ? plain(pilot.ship.model ?? '') : ''}</em>
                  {#each pilot.ship ? [['HULL', pilot.ship.hull], ['SHD', pilot.ship.shields]] : [['HP', pilot.hud?.health]] as [label, value] (label)}
                    {#if value != null}<i>{label}</i><u style:color={gauge(value)}>{Math.round(value)}</u>{/if}
                  {/each}
                </span>
              {/each}
              {#if card.people.length > MOST}<span class="dim">+{card.people.length - MOST} more</span>{/if}
              {#if card.jump}
                <span class="cyan"><em class="to">→ {plain(card.jump.to.text.name)}</em>{#if card.jump.eta != null}<b class="cyan">{countdown(card.jump.eta)}</b>{/if}{#if card.jump.left != null}<u>{length(card.jump.left)}</u>{/if}</span>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
      {#if menu}<Menu {...menu} {width} {height} onclose={() => (menu = null)} />{/if}
      <div class="info you-info">
        <Tag text={found || !you ? 'YOU' : 'LAST KNOWN'} color={found ? 'var(--green)' : 'var(--amber)'} />
        {#if you}
          <b>{plain(you.text.name)}</b>
          <span class="dim">{path(you)}</span>
        {:else}
          <span class="dim">{presence.place ?? 'No place in Game.log yet'}</span>
        {/if}
        {#if !found && you && presence.place}<span class="dim">Log says: {presence.place}</span>{/if}
        {#if altitude != null}<span><i>ALT</i> {length(altitude)}</span>{/if}
        {#if hud?.heading != null}<span><i>HDG</i> {Math.round(hud.heading)}°</span>{/if}
        {#if presence.qt}
          <span class="cyan"><i>QT</i> {plain(presence.qt)}{bound && you && bound.system === you.system ? ` · ${length(distance(you.at, bound.at))}` : ''}</span>
        {/if}
        <button class="exact" class:on={app.view.settings.exactSpot} aria-pressed={app.view.settings.exactSpot} onclick={() => setExactSpot(!app.view.settings.exactSpot)}
          title="Reads the position the game copies when you type /showlocation, nothing else you copy. Your wing sees it on the map.">EXACT POSITION {app.view.settings.exactSpot ? 'ON' : 'OFF'}</button>
        {#if app.view.settings.exactSpot}<span class="dim hint-spot">{spotSays() || `${app.view.settings.hotkeys.locate ? `Press ${app.view.settings.hotkeys.locate} in game, or type` : 'Type'} /showlocation in the game chat, to pin your exact spot`}</span>{/if}
      </div>
      <div class="side">
      {#if chosen && chosen.system === system}
        <div class="info chosen">
          <Tag text={chosen.kind.toUpperCase()} color={COLORS[chosen.kind]} />
          <b>{plain(chosen.text.name)}</b>
          <span class="dim">{path(chosen)}</span>
          {#if chosen.radius}<span><i>RADIUS</i> {length(chosen.radius)}</span>{/if}
          {#if you && you.id !== chosen.id && you.system === chosen.system}
            <span><i>FROM YOU</i> {length(distance(you.at, chosen.at))}</span>
            {#if distance(you.at, chosen.at) > 1e6}<Jump metres={distance(you.at, chosen.at)} />{/if}
          {/if}
          {#if chosen.text.name === EXEC}<HangarClock size={22} />{/if}
          <button onclick={() => visit(chosen)}>FOCUS</button>
          {#if chosen.site}<button onclick={() => enter(chosen)}>SURVEY AREA</button>{/if}
          {#if app.view.session && app.view.activeOrg}
            <div class="marks">
              {#each board.of('marker').filter((entry) => entry.item === chosen.id) as entry (entry.id)}
                {@const { kind, text, color } = mark(entry)}
                <span><b style:color>{kind}</b> {text} <span class="dim">{entry.author} {hhmm(entry.at)}</span>
                  {#if entry.authorId === board.data.you || board.data.manage}<button aria-label="Remove mark" onclick={() => board.remove(entry.id)}>×</button>{/if}</span>
              {/each}
              <input maxlength="120" placeholder="Mark for the org: a note" aria-label="Note for the mark" bind:value={markText} bind:this={noteField} />
              <span class="kinds">{#each Object.entries(MARKS) as [kind, color] (kind)}<button style:color title="Everyone in {app.view.activeOrg.name} sees it here for two hours" onclick={() => putMark(kind)}>{kind}</button>{/each}</span>
              {#if board.error}<span class="dim">{board.error}</span>{/if}
            </div>
          {/if}
        </div>
      {/if}
      {#if mining && (seek || (fields.length && chosen.system === system))}
        <Deposits
          {mining}
          {fields}
          places={bearing}
          bind:seek
          onvisit={(id) => visit(map.byId.get(id))}
          onbreak={(name) => openBreak(mining.elements.findLast((ore) => ore.text?.name === name)?.id ?? '')}
        />
      {/if}
      </div>
      <span class="hint">DRAG turn · WHEEL zoom · DOUBLE-CLICK focus or survey · RIGHT-CLICK mark{unsurveyed ? ` · Survey of ${plain(unsurveyed)} could not be loaded` : ''}</span>
      {#if surveyed && !survey}
        <div class="loading"><Scanning text="SURVEYING" small="測量中" /></div>
      {:else if surveyed && survey.id === surveyed && map.byId.has(surveyed)}
        {#key surveyed}
          <Survey
            place={map.byId.get(surveyed)}
            rows={survey.parts}
            space={survey.space}
            shapes={survey.shapes}
            terrain={survey.terrain}
            sea={survey.sea}
            marks={survey.marks?.map(([id, ...at]) => ({ id, at, text: plain(map.byId.get(id)?.text.name ?? id).toUpperCase() }))}
            here={found?.id === surveyed}
            doors={survey.interiors?.map(([file, hash, text]) => ({ text, open: () => openInterior([file, hash], survey.interiors.length > 1 ? text : map.byId.get(surveyed).text.name) }))}
            shut={opening?.failed && opening.id === surveyed}
            onback={leave}
          />
        {/key}
      {/if}
      {#if opening && !opening.failed && opening.id === surveyed}
        <div class="loading"><Scanning text="GOING INSIDE" small="内部" /></div>
      {:else if interior && interior.id === surveyed}
        {#key interior}<Interior name={interior.name} shapes={interior.shapes} wings={interior.wings} onback={() => (interior = null)} />{/key}
      {/if}
    </div>
  </Section>
{/if}

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    margin: 2px 0 4px;
  }
  .layers {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 6px;
  }
  .layer {
    padding: 0 6px;
    border: none;
    border-left: 3px solid var(--off);
    background: transparent;
    color: var(--grey);
    font-size: 12px;
  }
  .layer[aria-pressed='true'] {
    border-left-color: var(--c);
    color: var(--c);
  }
  .view {
    position: relative;
    height: calc(100vh - 140px);
    min-height: 260px;
    overflow: hidden;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
    touch-action: none;
  }
  svg:active {
    cursor: grabbing;
  }
  .orbit,
  .wire,
  .rim,
  .stalk,
  .route {
    fill: none;
    pointer-events: none;
  }
  .orbit {
    stroke: var(--orange);
    stroke-opacity: 0.22;
  }
  .stalk {
    stroke: var(--cyan);
    stroke-opacity: 0.35;
    stroke-dasharray: 2 4;
  }
  .wire {
    stroke-opacity: 0.45;
  }
  .wire.back {
    stroke-opacity: 0.12;
  }
  .rim {
    stroke-opacity: 0.8;
  }
  .route {
    stroke: var(--cyan);
    stroke-width: 1.5;
    stroke-dasharray: 8 5;
  }
  /* How far off an estimated spot may be. */
  .drift {
    fill: none;
    stroke: var(--cyan);
    stroke-opacity: 0.4;
    stroke-dasharray: 3 5;
    pointer-events: none;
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
  /* No model: a plain square where the ship would be. The name stands under it when its card has no room. */
  .ship > i {
    display: block;
    width: 8px;
    height: 8px;
    margin: 26px;
    background: var(--cyan);
  }
  .ship > b {
    position: absolute;
    top: 46px;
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
    padding: 4px 7px;
    background: var(--panel);
    border-left: 3px solid var(--cyan);
    font-size: 13px;
    line-height: 16px;
  }
  .card span {
    display: flex;
    gap: 5px;
    white-space: nowrap;
  }
  .card b {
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
  }
  .card em {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--amber);
    font-style: normal;
  }
  .card em.to {
    color: var(--cyan);
  }
  .card u {
    text-decoration: none;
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
  .picked {
    fill: none;
    stroke: var(--white);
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
  .marks button {
    padding: 0 8px;
  }
  .kinds {
    display: flex;
    gap: 4px;
  }
  .mate path {
    fill: var(--cyan);
  }
  .mate text {
    fill: var(--cyan);
  }
  .loading {
    position: absolute;
    inset: 0;
    padding-top: 20vh;
    background: var(--background);
  }
  .info {
    position: absolute;
    top: 4px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    max-width: 240px;
    padding: 5px 8px;
    background: var(--panel);
    border-left: 3px solid var(--orange);
    font-size: 14px;
  }
  .you-info {
    left: 0;
    border-left-color: var(--green);
    pointer-events: none;
  }
  .exact {
    align-self: flex-start;
    margin-top: 4px;
    padding: 0 6px;
    font-size: 12px;
    pointer-events: auto;
  }
  .exact.on {
    border-color: var(--green);
    color: var(--green);
  }
  .hint-spot {
    max-width: 220px;
    white-space: normal;
  }
  /* The picked place, then its rocks; the map stays draggable between and around them. */
  .side {
    position: absolute;
    top: 4px;
    right: 0;
    bottom: 4px;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    pointer-events: none;
  }
  .side > :global(*) {
    pointer-events: auto;
  }
  .chosen {
    background: var(--background);
    position: static;
    flex: none;
    width: 270px;
    max-width: none;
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
</style>
