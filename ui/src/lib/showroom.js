// The org's fleet as a hall you move through (pages/Lineup.svelte): three.js, in perspective, everything in it an object
// of the world, names too. Metres; x right, y away from where you start, z up. Drawn only when something changed. Made for
// a thousand ships and more: all of a kind are drawn at once as rough copies, only the few that are big on screen in full,
// all pads are one mesh, and signs are painted once they can be read.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { crowdOf, drop, legible, meshOf, objectOf, outline } from './scene.js';
import { drawable } from './site.js';
import { colorOf } from './garage.js';
import { AMBER, ORANGE, WHITE, padShapes, paintSign } from './sign.js';
import { PARKED, PITCH, SIGN, asideOf, moves } from './lineup.js';
import { calm, lasting } from './calm.svelte.js';

const LINED = 6; // px: smaller ships have no lines; without them a small one is a dark blot, and its class can't be told
const [FULL, MOST] = [170, 14]; // px: ships bigger than this are drawn in full, so many at most
const [READ, SIGNS] = [36, 240]; // px: smaller signs aren't painted; how many at most are kept
const [FINE, SHARP] = [420, 6]; // px: bigger signs are painted finely, so many at most (11 MB each on the graphics card)
// The floor is painted from below up before any ship, without depth: nothing on it can show through what stands there.
const [GRID, SLAB, PAD, GLOW, WORDS] = [-5, -4, -3, -2, -1];
const PAINTED = { depthTest: false, depthWrite: false };
const FOV = 35; // from above; on foot it's `EYES`' own
const EYES = { z: 1.7, fov: 60 }; // someone standing on the floor
const LANDS = EYES.z + 2; // zooming in lower than this sets you on your feet
const [WALK, RUN] = [5, 12]; // m/s
const STEPS = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const share = (value, from, to) => Math.min(1, Math.max(0, (value - from) / (to - from)));
const FONT = '600 {}px "Barlow Condensed"';
/** A block one metre a side, standing on the ground, middle of its foot at 0. */
const BLOCK = {
  points: Float32Array.from([0, 1, 2, 3, 4, 5, 6, 7].flatMap((at) => [(at & 1) - 0.5, ((at >> 1) & 1) - 0.5, at >> 2])),
  faces: Uint32Array.from([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]),
};

/** `onpoint(hit)`: what the pointer is on, `{ ship, lane }` (a ship or its sign), `{ lane }` (a name) or null; `onpress(hit)`: clicked; `onwalk(on)`: on foot, or flying again. Null without WebGL. */
export function showroom(canvas, { onpoint, onpress, onwalk }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
  } catch (error) {
    console.error('showroom', error);
    return null;
  }
  renderer.setClearColor(0x040404);
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 30000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { screenSpacePanning: false, zoomToCursor: true, maxPolarAngle: Math.PI / 2 - 0.02, minDistance: 4, maxDistance: 8000, zoomSpeed: 2.9 });

  const probe = { value: 0 };
  const block = drawable(BLOCK);
  const models = new Map(); // vehicle id → { rough, full }: { mesh, low, size } each, once there; a box until then
  let kinds = new Map(); // vehicle id → { ships, crowd: `crowdOf`, across }
  let berths = []; // every ship: { one, hit, spot: its middle, across, by: how far from its place, full: its object while drawn in full }
  let glow = null; // the pad under the pointer once more, lit
  let wanted = []; // vehicles big on screen whose model isn't here
  const sheet = new THREE.PlaneGeometry(1, 1);
  let texts = []; // textures and their materials, of this layout
  let hall = null;
  let size = [1, 1];
  let moved = false; // the camera is yours once you touched it
  let frame = 0;
  let signs = []; // { key, matrix, wide, spot, hit, paint, fine, sign: its mesh once painted, sharp: a fine texture while you're near }
  const rough = new Map(); // key → texture: the same words on the same ship are one picture
  let walk = null; // on foot: { yaw, pitch, held: keys, speed: [x, y], phase: of the steps, at: last frame }
  let glide = null; // the camera between the two: { began, ms, from, to, done }
  let flight = null; // ships on their way: { began, ms, list: [{ berth, by: [x, y, z], gone }] }

  const dirty = () => (frame ||= requestAnimationFrame(render));
  function render() {
    frame = 0;
    if (flight) fly();
    if (glide) travel();
    else if (walk) stroll();
    camera.updateMatrixWorld();
    seen.setFromProjectionMatrix(through.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const focal = size[1] / 2 / Math.tan((camera.fov * Math.PI) / 360);
    write(focal);
    detail(focal);
    for (const { crowd, across } of kinds.values()) crowd[1].material.uniforms.upto.value = (focal * across) / LINED;
    renderer.render(world, camera);
  }
  const [seen, through, ball] = [new THREE.Frustum(), new THREE.Matrix4(), new THREE.Sphere()];
  /** How big, in px, something `across` metres at `spot` is on screen; 0 out of view. */
  const sized = (spot, across, focal) => (seen.intersectsSphere(ball.set(spot, across / 2)) ? (across * focal) / Math.max(1, camera.position.distanceTo(spot) - across / 2) : 0);

  /** The ships that are big on screen are drawn in full; one that already is stays so a little longer. */
  function detail(focal) {
    const big = berths
      .map((berth) => [berth, sized(berth.spot, berth.across, focal)])
      .filter(([berth, px]) => px > (berth.full ? FULL * 0.8 : FULL))
      .sort((a, b) => b[1] - a[1])
      .slice(0, MOST);
    wanted = [...new Set(big.map(([{ one }]) => one.vehicle).filter(({ id }) => !models.get(id)?.full))];
    const now = new Map(big.filter(([{ one }]) => models.get(one.vehicle.id)?.full));
    for (const berth of berths) {
      if (!berth.full === !now.has(berth)) continue;
      if (berth.full) world.remove(berth.full);
      berth.full = now.has(berth) ? objectOf(models.get(berth.one.vehicle.id).full.mesh) : null;
      if (berth.full) world.add(berth.full);
      put(berth);
    }
    let slow = false; // working out a model's lines takes a while: one a frame
    for (const [{ full, across }, px] of now) {
      const { mesh } = full.userData;
      full.userData.count = legible(mesh, px / across);
      if (!mesh.edges && slow) dirty();
      else (slow ||= !mesh.edges), outline(full, true);
    }
  }

  /** Ships on their way: `by` is how far from their place they start (or, `gone`, end up). */
  function fly() {
    const share = Math.min(1, (performance.now() - flight.began) / flight.ms);
    for (const { berth, by, gone } of flight.list) {
      const left = gone ? share ** 3 : (1 - share) ** 3;
      berth.by = by.map((value) => value * left);
      berth.away = gone && share === 1;
      put(berth);
    }
    if (share === 1) flight = null;
    else dirty();
  }

  /** The camera at `x`, `y`, `z`, looking `yaw` (0 = away from the start, clockwise) and `pitch` (up). */
  function look({ x, y, z, yaw, pitch, fov }, roll = 0) {
    camera.position.set(x, y, z);
    camera.lookAt(x + Math.sin(yaw) * Math.cos(pitch), y + Math.cos(yaw) * Math.cos(pitch), z + Math.sin(pitch));
    if (roll) camera.rotateZ(roll);
    if (camera.fov !== fov) Object.assign(camera, { fov }).updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function posed() {
    const to = camera.getWorldDirection(new THREE.Vector3());
    const { x, y, z } = camera.position;
    return { x, y, z, yaw: Math.atan2(to.x, to.y), pitch: Math.asin(Math.max(-1, Math.min(1, to.z))), fov: camera.fov };
  }
  function travel() {
    const done = glide.ms ? share(performance.now() - glide.began, 0, glide.ms) : 1;
    const eased = done * done * (3 - 2 * done);
    const { from, to } = glide;
    look(Object.fromEntries(Object.keys(to).map((key) => [key, from[key] + (to[key] - from[key]) * eased])));
    if (done === 1) {
      const { done: then } = glide;
      glide = null;
      then?.();
    }
    dirty();
  }
  const aside = (x, y) => asideOf(hall.lanes.flatMap(({ ships }) => ships), x, y);
  /** Down on your feet, beside whatever ship is there. */
  function land() {
    const from = posed();
    const [x, y] = aside(from.x, from.y);
    controls.enabled = false;
    moved = true;
    walk = { yaw: from.yaw, pitch: 0, held: new Set(), speed: [0, 0], phase: 0, at: 0 };
    glide = { began: performance.now(), ms: lasting(700), from, to: { ...from, ...EYES, x, y, pitch: 0 } };
    document.activeElement?.blur(); // or the keys would go to the filter
    onwalk(true);
    dirty();
  }
  function rise() {
    const from = posed();
    const [x, y] = aside(from.x - Math.sin(from.yaw) * 6, from.y - Math.cos(from.yaw) * 6);
    const to = { ...from, x, y, z: 8, pitch: -PITCH, fov: FOV };
    walk = null;
    onwalk(false);
    const done = () => {
      const far = to.z / Math.tan(PITCH);
      controls.target.set(to.x + Math.sin(to.yaw) * far, to.y + Math.cos(to.yaw) * far, 0);
      controls.enabled = true;
      controls.update();
    };
    glide = { began: performance.now(), ms: lasting(500), from, to, done };
    dirty();
  }
  /** A frame on foot; asks for the next only while you move. */
  function stroll() {
    const now = performance.now();
    const time = Math.min(0.05, (now - walk.at) / 1000);
    walk.at = now;
    const { held, speed, yaw, pitch } = walk;
    const [side, ahead] = [...held].reduce((sum, key) => (STEPS[key] ? [sum[0] + STEPS[key][0], sum[1] + STEPS[key][1]] : sum), [0, 0]);
    const wanted = Math.hypot(side, ahead) && (held.has('ShiftLeft') || held.has('ShiftRight') ? RUN : WALK) / Math.hypot(side, ahead);
    const want = [(side * Math.cos(yaw) + ahead * Math.sin(yaw)) * wanted, (ahead * Math.cos(yaw) - side * Math.sin(yaw)) * wanted];
    const quick = 1 - Math.exp(-time * 9);
    want.forEach((value, axis) => (speed[axis] += (value - speed[axis]) * quick));
    let pace = Math.hypot(...speed);
    if (!wanted && pace < 0.05) pace = speed[0] = speed[1] = 0;
    const spot = (walk.spot ??= [camera.position.x, camera.position.y]);
    // Each way on its own, so you slide along a hull instead of sticking to it.
    speed.forEach((value, axis) => {
      const step = value * time;
      if (!step) return;
      if (blocked(spot, axis, step)) return void (speed[axis] = 0);
      const most = [hall.wide, hall.deep][axis];
      spot[axis] = Math.max(-80, Math.min(most + 80, spot[axis] + step));
    });
    walk.phase += time * Math.PI * (1.8 + pace * 0.1) * Math.min(1, pace);
    const bob = calm() ? 0 : Math.min(1, pace / WALK);
    const sway = Math.sin(walk.phase) * bob * 0.035;
    look({ x: spot[0] + Math.cos(yaw) * sway, y: spot[1] - Math.sin(yaw) * sway, z: EYES.z + Math.sin(walk.phase * 2) * bob * 0.05, yaw, pitch, fov: EYES.fov }, Math.sin(walk.phase) * bob * 0.004);
    if (pace || wanted) dirty();
  }
  const feeler = new THREE.Raycaster();
  /** A hull within an arm's length at chest or eye height. */
  function blocked([x, y], axis, step) {
    const way = new THREE.Vector3().setComponent(axis, Math.sign(step));
    feeler.far = Math.abs(step) + 0.6;
    const hulls = berths.filter(({ spot, across }) => Math.hypot(spot.x - x, spot.y - y) < across);
    return [1, EYES.z].some((z) => (feeler.set(new THREE.Vector3(x, y, z), way), hulls.some((berth) => touched(feeler, berth))));
  }
  const solid = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  solid.matrixAutoUpdate = false;
  /** How far along the ray it meets this ship, null when it doesn't: the full model's shape only where that is what's drawn. */
  function touched(ray, berth) {
    const model = berth.full ? models.get(berth.one.vehicle.id).full : roughOf(berth.one.vehicle);
    solid.geometry = model.mesh.geometry;
    if (berth.full) solid.geometry.setDrawRange(0, Infinity); // the last drawing may have left bits out
    posted(berth, model, solid.matrixWorld);
    return ray.intersectObject(solid, false)[0]?.distance ?? null;
  }

  /** `paint(pen, wide, tall)` on a picture `wide` × `tall` px. */
  function written(wide, tall, paint) {
    const picture = Object.assign(document.createElement('canvas'), { width: wide, height: tall });
    paint(picture.getContext('2d'), wide, tall);
    const map = new THREE.CanvasTexture(picture);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return map;
  }
  const signed = (px, share, paint) => written(px, Math.round(px * share), paint);
  /** Signs you could read are painted, a few a frame; the biggest get a fine picture, one a frame, until you leave. */
  function write(focal) {
    const near = signs
      .map((one) => [one, sized(one.spot, one.wide, focal)])
      .filter(([, px]) => px > READ)
      .sort((a, b) => b[1] - a[1])
      .slice(0, SIGNS);
    const fine = new Set(near.filter(([one, px]) => one.fine && px > FINE).slice(0, SHARP).map(([one]) => one));
    const shown = new Set(near.map(([one]) => one));
    for (const one of signs) {
      if (one.sign) one.sign.visible = shown.has(one);
      if (!one.sharp || fine.has(one)) continue;
      one.sharp.dispose();
      one.sharp = null;
      one.sign.material.map = rough.get(one.key);
    }
    if (rough.size > SIGNS * 1.5) {
      const kept = new Set([...shown].map(({ key }) => key));
      for (const [key, map] of rough) if (!kept.has(key)) (map.dispose(), rough.delete(key));
      for (const one of signs) if (one.sign && !rough.has(one.key)) (world.remove(one.sign), one.sign.material.dispose(), (one.sign = null));
    }
    const began = performance.now();
    for (const one of shown) {
      if (one.sign) continue;
      if (performance.now() - began > 8) return dirty();
      if (!rough.has(one.key)) rough.set(one.key, one.paint(512));
      one.sign = new THREE.Mesh(sheet, new THREE.MeshBasicMaterial({ map: rough.get(one.key), transparent: true, depthWrite: false, color: one.hit === point ? LIT : 0xffffff }));
      Object.assign(one.sign, { matrixAutoUpdate: false, renderOrder: WORDS });
      one.sign.matrix.copy(one.matrix);
      world.add(one.sign);
    }
    const next = [...fine].find((one) => !one.sharp);
    if (!next) return;
    next.sign.material.map = next.sharp = next.paint(3072);
    dirty();
  }
  const LIT = 0x66f0ff;
  /** The floor under it all: the lanes, and every ship's pad on them, black, framed in its class's colour. The outlines are lines too, so they're still there from far off. */
  function lay(lanes) {
    const paint = new THREE.Color();
    const layer = (Kind, order, material) => {
      const [points, colors] = [[], []];
      return {
        add(x, y, color, strength = 1) {
          points.push(x, y, 0);
          colors.push(...paint.set(color).multiplyScalar(strength));
        },
        get length() {
          return points.length / 3;
        },
        done() {
          const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)).setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
          const object = Object.assign(new Kind(shape, new material({ vertexColors: true, ...PAINTED, side: THREE.DoubleSide })), { renderOrder: order, frustumCulled: false });
          texts.push(shape, object.material);
          world.add(object);
          return object;
        },
      };
    };
    const [slabs, plates] = [SLAB, PAD].map((order) => [layer(THREE.Mesh, order, THREE.MeshBasicMaterial), layer(THREE.LineSegments, order + 0.5, THREE.LineBasicMaterial)]);
    const shape = ([solids, lines], corners, fill, edge) => {
      for (let last = 2; last < corners.length; last++) for (const [x, y] of [corners[0], corners[last - 1], corners[last]]) solids.add(x, y, ...fill);
      if (edge) corners.forEach((from, at) => [from, corners[(at + 1) % corners.length]].forEach(([x, y]) => lines.add(x, y, ...edge)));
    };
    for (const { left, front, wide, deep } of lanes) shape(slabs, [[left, front], [left + wide, front], [left + wide, front + deep], [left, front + deep]], ['#261700'], ['#4b2e00']);
    for (const berth of berths) {
      const { pad, vehicle } = berth.one;
      const { x, y, long, across } = pad;
      const [[ax, ay], [nx, ny]] = PARKED;
      const color = colorOf(vehicle);
      const scale = long / 1000;
      const on = ([px, py]) => [x + (nx * long - ax * across) / 2 + (ax * py - nx * px) * scale, y + (ny * long - ay * across) / 2 + (ay * py - ny * px) * scale];
      const from = plates[0].length;
      padShapes((1000 * across) / long, SIGN, long, color).pieces.forEach(([corners, ...fill], at) => shape(plates, corners.map(on), fill, !at && [color]));
      berth.drawn = [from, plates[0].length - from];
    }
    slabs.forEach((one) => one.done());
    const [{ geometry }] = plates.map((one) => one.done());
    const again = new THREE.BufferGeometry().setAttribute('position', geometry.attributes.position).setAttribute('color', geometry.attributes.color);
    glow = Object.assign(new THREE.Mesh(again, new THREE.MeshBasicMaterial({ vertexColors: true, color: LIT, ...PAINTED, side: THREE.DoubleSide })), { renderOrder: GLOW, frustumCulled: false, visible: false });
    texts.push(again, glow.material);
    world.add(glow);
  }

  /** What a vehicle is drawn as from afar: its rough copy, or a box its size. */
  function roughOf(vehicle) {
    if (!models.has(vehicle.id)) models.set(vehicle.id, {});
    const own = models.get(vehicle.id);
    const [wide, long, high] = vehicle.size;
    const boxed = () => ({ ...block, points: block.points.map((value, at) => value * vehicle.size[at % 3]) });
    return own.rough ?? (own.box ??= { mesh: meshOf({ ...boxed(), color: colorOf(vehicle) }, probe), low: [-wide / 2, -long / 2, 0], size: [wide, long, high] });
  }
  /** Where a ship stands, for a model with its own middle. */
  function posted({ one: { x, y }, by }, { low, size }, matrix) {
    const middle = [0, 1].map((axis) => low[axis] + size[axis] / 2);
    const [dx, dy] = [0, 1].map((axis) => middle[0] * PARKED[0][axis] + middle[1] * PARKED[1][axis]);
    return matrix.makeBasis(...PARKED.map((axis) => new THREE.Vector3(...axis))).setPosition(x - dx + by[0], y - dy + by[1], 0.1 - low[2] + by[2]);
  }
  const [stood, NOWHERE] = [new THREE.Matrix4(), new THREE.Matrix4().makeScale(0, 0, 0)];
  /** A ship where it is now, either in its kind's crowd or on its own. */
  function put(berth) {
    const { vehicle } = berth.one;
    const [, , place] = kinds.get(vehicle.id).crowd;
    (berth.full || berth.away ? NOWHERE : posted(berth, roughOf(vehicle), stood)).toArray(place.array, berth.slot * 16);
    place.needsUpdate = true;
    if (!berth.full) return;
    posted(berth, models.get(vehicle.id).full, berth.full.matrix);
    berth.full.matrixWorldNeedsUpdate = true;
    berth.full.visible = !berth.away;
  }
  /** All of a kind as they stand, with the best rough copy there is. */
  function crowd(kind) {
    const { vehicle } = kind.ships[0].one;
    disband(kind);
    kind.crowd = crowdOf(roughOf(vehicle).mesh, kind.ships.length);
    world.add(kind.crowd[0], kind.crowd[1]);
    kind.ships.forEach(put);
  }
  function disband({ crowd }) {
    for (const object of crowd?.slice(0, 2) ?? []) (world.remove(object), object.geometry.dispose(), object.material.dispose());
  }
  function berth(one) {
    const { vehicle, x, y } = one;
    const across = Math.max(...vehicle.size);
    if (!kinds.has(vehicle.id)) kinds.set(vehicle.id, { ships: [], crowd: null, across });
    const { ships } = kinds.get(vehicle.id);
    const made = { one, hit: { ship: vehicle, lane: one.owner }, spot: new THREE.Vector3(x, y, vehicle.size[2] / 2), across, by: [0, 0, 0], slot: ships.length, full: null };
    ships.push(made);
    berths.push(made);
    return made;
  }

  /** How high ships come from and leave to. */
  const above = ({ vehicle }) => 40 + vehicle.size[2] * 3;

  /** The start: the nearest lanes from the front, as near as they fit. */
  function home() {
    if (!hall?.lanes.length) return;
    moved = false;
    if (walk) onwalk(false);
    walk = glide = null;
    controls.enabled = true;
    // A hall of capitals is kilometres wide: as far out as it takes.
    controls.maxDistance = Math.max(8000, hall.wide * 4, hall.deep * 4);
    Object.assign(camera, { fov: FOV, far: Math.max(30000, controls.maxDistance * 2) }).updateProjectionMatrix();
    const shown = hall.lanes.filter((lane) => !lane.front || lane.front + lane.deep < hall.wide * 0.9);
    const back = Math.max(...shown.map((lane) => lane.front + lane.deep));
    const wide = Math.max(...shown.map((lane) => lane.left + lane.wide));
    const corners = shown.flatMap((lane) => [lane.left, lane.left + lane.wide].flatMap((x) => [[x, lane.front, 0], [x, lane.front + lane.deep, 0], [x, lane.front + lane.deep - lane.high, lane.high]]));
    const target = new THREE.Vector3(wide / 2, back / 2, 0);
    const spot = new THREE.Vector3();
    for (let far = 20; far < controls.maxDistance; far *= 1.04) {
      camera.position.set(target.x, target.y - Math.cos(PITCH) * far, Math.sin(PITCH) * far);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      if (corners.every((corner) => (spot.set(...corner).project(camera), spot.z < 1 && Math.abs(spot.x) < 0.97 && Math.abs(spot.y) < 0.95))) break;
    }
    controls.target.copy(target);
    controls.update();
    dirty();
  }

  function clear() {
    flight = null;
    signs.forEach(({ sharp, sign }) => (sharp?.dispose(), sign?.material.dispose()));
    signs = [];
    rough.forEach((map) => map.dispose());
    rough.clear();
    kinds.forEach(disband);
    kinds = new Map();
    berths = [];
    glow = null;
    world.clear();
    texts.forEach((thing) => thing.dispose());
    texts = [];
    hall?.grid?.geometry.dispose();
    hall?.grid?.material.dispose();
  }

  let point = null; // what the pointer is on
  const ray = new THREE.Raycaster();
  const flat = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  function under(event) {
    if (!hall) return null;
    const { left, top, width, height } = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2), camera);
    // Nearest first, so few ships are looked at closely.
    const met = berths
      .filter((berth) => !berth.away && ray.ray.intersectsSphere(ball.set(berth.spot, Math.hypot(...berth.one.vehicle.size))))
      .map((berth) => [berth, camera.position.distanceTo(berth.spot) - Math.hypot(...berth.one.vehicle.size)])
      .sort((a, b) => a[1] - b[1]);
    let [best, far] = [null, Infinity];
    for (const [berth, least] of met) {
      if (least > far) break;
      const at = touched(ray, berth);
      if (at !== null && at < far) [best, far] = [berth.hit, at];
    }
    if (best) return best;
    // The floor: a ship's pad, or a name.
    const on = ray.ray.intersectPlane(flat, new THREE.Vector3());
    if (!on) return null;
    const pad = berths.find(({ one: { pad } }) => {
      const [[ax, ay], [nx, ny]] = PARKED;
      const [dx, dy] = [on.x - pad.x, on.y - pad.y];
      return Math.abs(dx * ax + dy * ay) < pad.across / 2 && Math.abs(dx * nx + dy * ny) < pad.long / 2;
    });
    return pad?.hit ?? signs.find(({ hit, spot, wide }) => !hit.ship && Math.abs(on.x - spot.x) < wide / 2 && Math.abs(on.y - spot.y) < hit.lane.strip / 2)?.hit ?? null;
  }
  function aim(hit) {
    if (hit === point) return;
    point = hit;
    for (const one of signs) one.sign?.material.color.set(one.hit === hit ? LIT : 0xffffff);
    const lit = hit && berths.find((berth) => berth.hit === hit)?.drawn;
    if (glow) glow.visible = Boolean(lit);
    if (lit) glow.geometry.setDrawRange(...lit);
    onpoint(hit);
    dirty();
  }
  let pressed = null;
  const down = (event) => {
    pressed = [event.clientX, event.clientY, event.clientX, event.clientY];
    if (walk) canvas.setPointerCapture(event.pointerId);
  };
  const move = (event) => {
    if (!event.buttons) return aim(under(event));
    if (!walk || glide || !pressed) return;
    // On foot a drag turns your head, the spot under the pointer staying there.
    const turn = (camera.fov * Math.PI) / 180 / size[1];
    walk.yaw -= (event.clientX - pressed[2]) * turn;
    walk.pitch = Math.max(-1.4, Math.min(1.4, walk.pitch + (event.clientY - pressed[3]) * turn));
    pressed.splice(2, 2, event.clientX, event.clientY);
    dirty();
  };
  // Comes after the controls' own: they have moved the camera already.
  const wheel = ({ deltaY }) => {
    if (glide || !hall?.lanes.length) return;
    if (walk) deltaY > 0 && rise();
    else if (deltaY < 0 && camera.position.z < LANDS) land();
  };
  const key = (event) => {
    if (!walk || (!STEPS[event.code] && !event.code.startsWith('Shift'))) return;
    if (event.type === 'keyup') return void walk.held.delete(event.code);
    if (event.ctrlKey || event.altKey || event.metaKey || event.target.closest?.('input, select, textarea')) return;
    event.preventDefault();
    walk.held.add(event.code);
    dirty();
  };
  const still = () => walk?.held.clear();
  const typed = { keydown: key, keyup: key, blur: still };
  for (const [name, does] of Object.entries(typed)) window.addEventListener(name, does);
  const up = (event) => {
    if (pressed && event.button === 0 && Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) < 4) {
      const hit = under(event);
      if (hit) onpress(hit);
    }
    pressed = null;
  };
  const leave = () => aim(null);
  const listeners = { pointerdown: down, pointermove: move, pointerup: up, pointerleave: leave, dblclick: home, wheel, contextmenu: (event) => event.preventDefault() };
  for (const [name, does] of Object.entries(listeners)) canvas.addEventListener(name, does);
  controls.addEventListener('start', () => (moved = true));
  controls.addEventListener('change', () => {
    // Never lower than someone standing there.
    controls.maxPolarAngle = Math.min(Math.PI / 2 - 0.02, Math.acos(share((EYES.z - controls.target.z) / controls.getDistance(), 0, 1)));
    dirty();
  });

  return {
    /**
     * Everything in its place: `floor` from `lineup`, `notes`: member id → the line after their name, `facts`: what a ship's sign says (lib/sign.js).
     * `live`: the same view, somebody's hangar changed: over `ms` ships land, leave and make room, and it answers who
     * did what (`news` of `moves`). `stay`: the camera stays where the player put it.
     */
    async park(floorplan, notes, facts, { live = false, stay = false, ms = 0 } = {}) {
      await document.fonts.load(FONT.replace('{}', 60)).catch(() => {});
      const { was, gone, news } = moves(live ? hall : null, floorplan);
      const list = [];
      clear();
      const { lanes, wide, deep, grid } = (hall = { ...floorplan });
      if (!lanes.length) return void dirty();
      const squares = Math.ceil((Math.max(wide, deep) * 1.6) / grid / 2) * 2;
      hall.grid = Object.assign(new THREE.GridHelper(squares * grid, squares, 0x2a1a00, 0x2a1a00), { renderOrder: GRID });
      Object.assign(hall.grid.material, PAINTED);
      hall.grid.rotation.x = Math.PI / 2;
      hall.grid.position.set(wide / 2, deep / 2, -0.6);
      world.add(hall.grid);
      for (const lane of lanes) {
        // The member's name, painted on the floor inside the border.
        const words = [lane.name, notes.get(lane.id) ?? ''];
        const pen = document.createElement('canvas').getContext('2d');
        pen.font = FONT.replace('{}', 110);
        const first = pen.measureText(words[0]).width;
        pen.font = FONT.replace('{}', 60);
        const all = Math.min(4096, Math.ceil(first + pen.measureText(words[1]).width + 60));
        const paint = () => written(all, 128, (pen) => {
          Object.assign(pen, { textBaseline: 'alphabetic', fillStyle: '#ff9900', font: FONT.replace('{}', 110) });
          pen.fillText(words[0], 0, 102);
          Object.assign(pen, { fillStyle: '#a0a0a0', font: FONT.replace('{}', 60) });
          pen.fillText(words[1], first + 40, 102);
        });
        const tall = Math.min(lane.strip * 0.8, ((lane.wide - 4) * 128) / all);
        const long = (tall * all) / 128;
        const spot = new THREE.Vector3(lane.left + 2 + long / 2, lane.front + lane.strip / 2, 0);
        signs.push({ key: `lane|${lane.id}`, matrix: new THREE.Matrix4().makeScale(long, tall, 1).setPosition(spot), wide: long, spot, hit: { lane }, paint, fine: false, sign: null, sharp: null });
        for (const one of lane.ships) {
          const parked = berth(one);
          const { hit } = parked;
          // Its sign, painted on the pad before it.
          const tags = [one.vehicle.unreleased && ['UNRELEASED', ORANGE], one.flagship && ['FLAGSHIP', AMBER], one.owner.shown && [one.owner.name.toUpperCase(), WHITE]].filter(Boolean);
          const { long, across } = one.pad;
          const [[ax, ay], [nx, ny]] = PARKED;
          const [wide, high] = [long, long * SIGN];
          const down = (across - long * SIGN) / 2;
          const matrix = new THREE.Matrix4().makeBasis(new THREE.Vector3(-nx, -ny, 0).multiplyScalar(wide), new THREE.Vector3(ax, ay, 0).multiplyScalar(high), new THREE.Vector3(0, 0, 1));
          matrix.setPosition(one.pad.x - ax * down, one.pad.y - ay * down, 0);
          const key = `${one.vehicle.id}|${tags}`;
          const paint = (px) => signed(px, high / wide, (pen) => paintSign(pen, px, high / wide, facts(one.vehicle), tags, colorOf(one.vehicle)));
          signs.push({ key, matrix, wide, spot: new THREE.Vector3().setFromMatrixPosition(matrix), hit, paint, fine: true, sign: null, sharp: null });
          if (!ms) continue;
          const old = was.get(one);
          if (!old) list.push({ berth: parked, by: [0, 0, above(one)] });
          else if (old.x !== one.x || old.y !== one.y) list.push({ berth: parked, by: [old.x - one.x, old.y - one.y, 0] });
        }
      }
      lay(lanes); // before those on their way out are added: they have no pad any more
      if (ms) for (const { one } of gone) list.push({ berth: berth(one), by: [0, 0, above(one)], gone: true });
      kinds.forEach(crowd);
      if (live && ms && list.length) flight = { began: performance.now(), ms, list };
      point = null;
      onpoint(null);
      if (stay && moved) dirty();
      else home();
      return live ? news : [];
    },
    /** A ship's model has come, or a `rough` copy of it, for all of its kind far off. */
    model(vehicle, mesh, { low, size }, rough = false) {
      const own = models.get(vehicle.id) ?? models.set(vehicle.id, {}).get(vehicle.id);
      own[rough ? 'rough' : 'full'] ??= { mesh: meshOf({ ...drawable(mesh), color: colorOf(vehicle) }, probe), low, size };
      if (rough && kinds.has(vehicle.id)) crowd(kinds.get(vehicle.id));
      dirty();
    },
    /** The vehicles worth fetching the model of: big on screen without, the biggest first. */
    wanted: () => wanted,
    fit(width, tall) {
      size = [width, tall];
      renderer.setPixelRatio(window.devicePixelRatio || 1);
      renderer.setSize(width, tall, false);
      camera.aspect = width / tall;
      camera.updateProjectionMatrix();
      if (moved) dirty();
      else home();
    },
    end() {
      cancelAnimationFrame(frame);
      for (const [name, does] of Object.entries(listeners)) canvas.removeEventListener(name, does);
      for (const [name, does] of Object.entries(typed)) window.removeEventListener(name, does);
      controls.dispose();
      clear();
      for (const { box, rough, full } of models.values()) [box, rough, full].forEach((model) => drop(model?.mesh));
      solid.material.dispose();
      sheet.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
