// The org's fleet as a hall you move through (pages/Lineup.svelte): three.js, in perspective, everything in it an object
// of the world, names too. Metres; x right, y away from where you start, z up. Drawn only when something changed.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { drop, legible, meshOf, objectOf, outline } from './scene.js';
import { drawable } from './site.js';
import { colorOf } from './garage.js';
import { AMBER, WHITE, padShapes, paintSign } from './sign.js';
import { BROAD, PARKED, PITCH, SIGN, asideOf, moves } from './lineup.js';
import { calm, lasting } from './calm.svelte.js';

const FLAT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const LINED = 6; // px: smaller ships have no lines; without them a small one is a dark blot, and its class can't be told
const SHARP = 6; // how many signs at most are painted finely at a time (11 MB each on the graphics card)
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
  const floor = meshOf({ ...block, color: '#7a4a00' }, probe);
  const boxes = new Map(); // class colour → the box ships without any model stand as
  const boxOf = (color) => boxes.get(color) ?? boxes.set(color, meshOf({ ...block, color }, probe)).get(color);
  const models = new Map(); // vehicle id → { mesh, low, size, rough }
  const sheet = new THREE.PlaneGeometry(1, 1);
  let texts = []; // textures and their materials, of this layout
  let hall = null;
  let size = [1, 1];
  let moved = false; // the camera is yours once you touched it
  let frame = 0;
  let signs = []; // { sign, wide, spot, rough, paint, sharp }: painted roughly, and `sharp` (a texture) while you're near
  let walk = null; // on foot: { yaw, pitch, held: keys, speed: [x, y], phase: of the steps, at: last frame }
  let glide = null; // the camera between the two: { began, ms, from, to, done }
  let flight = null; // ships on their way: { began, ms, list: [{ objects, by: [x, y, z], gone }] }

  const dirty = () => (frame ||= requestAnimationFrame(render));
  function render() {
    frame = 0;
    if (flight) fly();
    if (glide) travel();
    else if (walk) stroll();
    sharpen();
    const focal = size[1] / 2 / Math.tan((camera.fov * Math.PI) / 360);
    for (const object of world.children) {
      const { mesh, across } = object.userData;
      if (!mesh) continue;
      const scale = focal / Math.max(1, camera.position.distanceTo(object.userData.middle) - across / 2);
      object.userData.count = legible(mesh, scale);
      outline(object, across * scale > LINED);
    }
    renderer.render(world, camera);
  }

  /** Ships on their way: `by` is how far from their place they start (or, `gone`, end up). */
  function fly() {
    const share = Math.min(1, (performance.now() - flight.began) / flight.ms);
    for (const { objects, by, gone } of flight.list) {
      const left = gone ? share ** 3 : (1 - share) ** 3;
      for (const object of objects) {
        const { home } = object.userData;
        const at = home.map((value, axis) => value + by[axis] * left);
        if (object.matrixAutoUpdate) object.position.set(...at);
        else {
          object.matrix.setPosition(...at);
          object.matrixWorldNeedsUpdate = true;
        }
        if (gone && share === 1) world.remove(object);
      }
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
    const hulls = world.children.filter(({ userData }) => userData.mesh && userData.hit?.ship && Math.hypot(userData.middle.x - x, userData.middle.y - y) < userData.across);
    return [1, EYES.z].some((z) => (feeler.set(new THREE.Vector3(x, y, z), way), feeler.intersectObjects(hulls, false).length));
  }

  /** A mesh in its place, its own axes along `axes`, stretched by `size`. */
  function stand(mesh, [x, y, z], axes, size = [1, 1, 1], hit = null, across = Math.max(...size)) {
    const object = objectOf(mesh);
    object.matrix.makeBasis(...axes.map((axis, at) => new THREE.Vector3(...axis).multiplyScalar(size[at]))).setPosition(x, y, z);
    Object.assign(object.userData, { across, middle: new THREE.Vector3(x, y, z), hit, home: [x, y, z] });
    world.add(object);
    return object;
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
  /** The signs that are big on screen get a fine picture, one a frame; it goes again once you leave. */
  function sharpen() {
    const focal = size[1] / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const near = signs
      .map((one) => [one, (one.wide * focal) / Math.max(1, camera.position.distanceTo(one.spot) - one.wide / 2)])
      .filter(([, px]) => px > 420)
      .sort((a, b) => b[1] - a[1])
      .slice(0, SHARP)
      .map(([one]) => one);
    for (const one of signs) {
      if (!one.sharp || near.includes(one)) continue;
      one.sharp.dispose();
      one.sharp = null;
      one.sign.material.map = one.rough;
    }
    const next = near.find((one) => !one.sharp);
    if (!next) return;
    next.sign.material.map = next.sharp = next.paint(3072);
    dirty();
  }
  /** A ship's pad: black, framed in its class's colour. The outline is a line too, so it's still there from far off. */
  function lay({ pad: { x, y, long, across }, vehicle, broad }, hit) {
    const [[ax, ay], [nx, ny]] = broad ? BROAD : PARKED;
    const { pieces, outer } = padShapes((1000 * across) / long, SIGN, long, colorOf(vehicle));
    const [points, colors] = [[], []];
    const paint = new THREE.Color();
    pieces.forEach(([corners, color, strength], at) => {
      paint.set(color).multiplyScalar(strength);
      for (let last = 2; last < corners.length; last++) for (const [px, py] of [corners[0], corners[last - 1], corners[last]]) (points.push(px, py, at && 0.02), colors.push(...paint));
    });
    const of = (list) => new THREE.Float32BufferAttribute(list, 3);
    const shape = new THREE.BufferGeometry().setAttribute('position', of(points)).setAttribute('color', of(colors));
    const edge = new THREE.BufferGeometry().setAttribute('position', of(outer.flatMap(([px, py]) => [px, py, 0.02])));
    const plate = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const line = new THREE.LineLoop(edge, new THREE.LineBasicMaterial({ color: colorOf(vehicle) }));
    const scale = long / 1000;
    for (const object of [plate, line]) {
      object.matrixAutoUpdate = false;
      object.matrix.makeBasis(new THREE.Vector3(-nx, -ny, 0).multiplyScalar(scale), new THREE.Vector3(ax, ay, 0).multiplyScalar(scale), new THREE.Vector3(0, 0, 1));
      object.matrix.setPosition(x + (nx * long - ax * across) / 2, y + (ny * long - ay * across) / 2, 0.04);
      texts.push(object.geometry, object.material);
      world.add(object);
    }
    Object.assign(plate.userData, { hit, lit: plate.material });
  }
  function ship(one) {
    const { vehicle, x, y } = one;
    const hit = { ship: vehicle, lane: one.owner };
    const axes = one.broad ? BROAD : PARKED;
    const across = Math.max(...vehicle.size);
    const model = models.get(vehicle.id);
    if (!model) {
      const object = stand(boxOf(colorOf(vehicle)), [x, y, 0.1], axes, vehicle.size, hit);
      object.userData.rough = true;
      return object;
    }
    const middle = [0, 1].map((axis) => model.low[axis] + model.size[axis] / 2);
    const [dx, dy] = [0, 1].map((axis) => middle[0] * axes[0][axis] + middle[1] * axes[1][axis]);
    const object = stand(model.mesh, [x - dx, y - dy, 0.1 - model.low[2]], axes, undefined, hit, across);
    object.userData.middle.set(x, y, vehicle.size[2] / 2);
    object.userData.rough = model.rough;
    return object;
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
    Object.assign(camera, { fov: FOV }).updateProjectionMatrix();
    const shown = hall.lanes.filter((lane) => !lane.front || lane.front + lane.deep < hall.wide * 0.9);
    const back = Math.max(...shown.map((lane) => lane.front + lane.deep));
    const wide = Math.max(...shown.map((lane) => lane.left + lane.wide));
    const corners = shown.flatMap((lane) => [lane.left, lane.left + lane.wide].flatMap((x) => [[x, lane.front, 0], [x, lane.front + lane.deep, 0], [x, lane.front + lane.deep - lane.high, lane.high]]));
    const target = new THREE.Vector3(wide / 2, back / 2, 0);
    const spot = new THREE.Vector3();
    for (let far = 20; far < 8000; far *= 1.04) {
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
    signs.forEach(({ sharp }) => sharp?.dispose());
    signs = [];
    world.clear();
    texts.forEach((thing) => thing.dispose());
    texts = [];
    hall?.grid?.geometry.dispose();
    hall?.grid?.material.dispose();
  }

  let point = null; // what the pointer is on
  const ray = new THREE.Raycaster();
  function under(event) {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2), camera);
    return ray.intersectObjects(world.children.filter((object) => object.userData.hit), false)[0]?.object.userData.hit ?? null;
  }
  function aim(hit) {
    if (hit === point) return;
    point = hit;
    for (const object of world.children) if (object.userData.lit) object.userData.lit.color.set(object.userData.hit === hit ? 0x66f0ff : 0xffffff);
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
      const rough = new Map(); // the same words on the same ship: one picture
      clear();
      const { lanes, wide, deep, grid } = (hall = { ...floorplan });
      if (!lanes.length) return void dirty();
      const squares = Math.ceil((Math.max(wide, deep) * 1.6) / grid / 2) * 2;
      hall.grid = new THREE.GridHelper(squares * grid, squares, 0x2a1a00, 0x2a1a00);
      hall.grid.rotation.x = Math.PI / 2;
      hall.grid.position.set(wide / 2, deep / 2, -0.6);
      world.add(hall.grid);
      for (const lane of lanes) {
        stand(floor, [lane.left + lane.wide / 2, lane.front + lane.deep / 2, -0.4], FLAT, [lane.wide, lane.deep, 0.4]);
        // The member's name, painted on the floor inside the border.
        const words = [lane.name, notes.get(lane.id) ?? ''];
        const pen = document.createElement('canvas').getContext('2d');
        pen.font = FONT.replace('{}', 110);
        const first = pen.measureText(words[0]).width;
        pen.font = FONT.replace('{}', 60);
        const all = Math.min(4096, Math.ceil(first + pen.measureText(words[1]).width + 60));
        const map = written(all, 128, (pen) => {
          Object.assign(pen, { textBaseline: 'alphabetic', fillStyle: '#ff9900', font: FONT.replace('{}', 110) });
          pen.fillText(words[0], 0, 102);
          Object.assign(pen, { fillStyle: '#a0a0a0', font: FONT.replace('{}', 60) });
          pen.fillText(words[1], first + 40, 102);
        });
        const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
        texts.push(map, material);
        const tall = Math.min(lane.strip * 0.8, ((lane.wide - 4) * 128) / all);
        const name = new THREE.Mesh(sheet, material);
        name.scale.set((tall * all) / 128, tall, 1);
        name.position.set(lane.left + 2 + name.scale.x / 2, lane.front + lane.strip / 2, 0.12);
        Object.assign(name.userData, { hit: { lane }, lit: material });
        world.add(name);
        for (const one of lane.ships) {
          const parked = ship(one);
          const { hit } = parked.userData;
          lay(one, hit);
          // Its sign, painted on the pad before it.
          const tags = [one.broad && ['FLAGSHIP', AMBER], one.owner.shown && [one.owner.name.toUpperCase(), WHITE]].filter(Boolean);
          const sign = new THREE.Mesh(sheet, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
          const { long, across } = one.pad;
          const [[ax, ay], [nx, ny]] = one.broad ? BROAD : PARKED;
          const [wide, high] = [long, long * SIGN];
          const down = (across - long * SIGN) / 2;
          sign.matrixAutoUpdate = false;
          sign.matrix.makeBasis(new THREE.Vector3(-nx, -ny, 0).multiplyScalar(wide), new THREE.Vector3(ax, ay, 0).multiplyScalar(high), new THREE.Vector3(0, 0, 1));
          sign.matrix.setPosition(one.pad.x - ax * down, one.pad.y - ay * down, 0.08);
          Object.assign(sign.userData, { hit, lit: sign.material });
          texts.push(sign.material);
          world.add(sign);
          const key = `${one.vehicle.id}|${tags}`;
          const paint = (px) => signed(px, high / wide, (pen) => paintSign(pen, px, high / wide, facts(one.vehicle), tags, colorOf(one.vehicle)));
          if (!rough.has(key)) rough.set(key, paint(512));
          texts.push(rough.get(key));
          sign.material.map = rough.get(key);
          signs.push({ sign, wide, spot: new THREE.Vector3().setFromMatrixPosition(sign.matrix), rough: rough.get(key), paint, sharp: null });
          if (!ms) continue;
          const old = was.get(one);
          if (!old) list.push({ objects: [parked], by: [0, 0, above(one)] });
          else if (old.x !== one.x || old.y !== one.y) list.push({ objects: [parked], by: [old.x - one.x, old.y - one.y, 0] });
        }
      }
      if (ms) for (const { one } of gone) list.push({ objects: [ship(one)], by: [0, 0, above(one)], gone: true });
      if (live && ms && list.length) flight = { began: performance.now(), ms, list };
      point = null;
      onpoint(null);
      if (stay && moved) dirty();
      else home();
      return live ? news : [];
    },
    /** A ship's model has come, or a `rough` copy of it: it takes the place of what stood in for it. */
    model(vehicle, mesh, { low, size }, rough = false) {
      const { id } = vehicle;
      const before = models.get(id);
      if (before && rough) return;
      models.set(id, { mesh: meshOf({ ...drawable(mesh), color: colorOf(vehicle) }, probe), low, size, rough });
      for (const object of world.children.filter(({ userData }) => userData.rough && userData.hit.ship.id === id)) {
        const { hit } = object.userData;
        const place = hall.lanes.flatMap(({ ships }) => ships).find((one) => one.x === object.userData.middle.x && one.y === object.userData.middle.y);
        if (!place) continue; // just leaving
        world.remove(object);
        ship(place).userData.hit = hit;
      }
      drop(before?.mesh);
      dirty();
    },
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
      [floor, ...boxes.values(), ...[...models.values()].map(({ mesh }) => mesh)].forEach(drop);
      sheet.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
