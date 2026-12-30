// The org's fleet as a hall you move through (pages/Lineup.svelte): three.js, in perspective, everything in it an object
// of the world, names too. Metres; x right, y away from where you start, z up. Drawn only when something changed.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { drop, legible, meshOf, objectOf, outline } from './scene.js';
import { drawable } from './site.js';
import { colorOf } from './garage.js';
import { BROAD, PARKED, PITCH, moves } from './lineup.js';

const FLAT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const LINED = 6; // px: smaller ships have no lines; without them a small one is a dark blot, and its class can't be told
const LEAN = 0.95; // how far a plate leans back from upright
const FONT = '600 {}px "Barlow Condensed"';
/** A block one metre a side, standing on the ground, middle of its foot at 0. */
const BLOCK = {
  points: Float32Array.from([0, 1, 2, 3, 4, 5, 6, 7].flatMap((at) => [(at & 1) - 0.5, ((at >> 1) & 1) - 0.5, at >> 2])),
  faces: Uint32Array.from([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]),
};

/** `onpoint(hit)`: what the pointer is on, `{ ship, lane }` (a ship or its plate), `{ lane }` (a name) or null; `onpress(hit)`: clicked. Null without WebGL. */
export function showroom(canvas, { onpoint, onpress }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
  } catch (error) {
    console.error('showroom', error);
    return null;
  }
  renderer.setClearColor(0x040404);
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.5, 30000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { screenSpacePanning: false, zoomToCursor: true, maxPolarAngle: Math.PI / 2 - 0.02, minDistance: 5, maxDistance: 8000 });

  const probe = { value: 0 };
  const block = drawable(BLOCK);
  const [floor, bay] = ['#7a4a00', '#a86e00'].map((color) => meshOf({ ...block, color }, probe));
  const boxes = new Map(); // class colour → the box ships without any model stand as
  const boxOf = (color) => boxes.get(color) ?? boxes.set(color, meshOf({ ...block, color }, probe)).get(color);
  const models = new Map(); // vehicle id → { mesh, low, size, rough }
  const dark = new THREE.MeshBasicMaterial({ color: 0x1d1200 });
  const slate = new THREE.BoxGeometry(1, 1, 1);
  const sheet = new THREE.PlaneGeometry(1, 1);
  let texts = []; // textures and their materials, of this layout
  let hall = null;
  let size = [1, 1];
  let moved = false; // the camera is yours once you touched it
  let frame = 0;
  let flight = null; // ships on their way: { began, ms, list: [{ objects, by: [x, y, z], gone }] }

  const dirty = () => (frame ||= requestAnimationFrame(render));
  function render() {
    frame = 0;
    if (flight) fly();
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

  /** A mesh in its place, its own axes along `axes`, stretched by `size`. */
  function stand(mesh, [x, y, z], axes, size = [1, 1, 1], hit = null, across = Math.max(...size)) {
    const object = objectOf(mesh);
    object.matrix.makeBasis(...axes.map((axis, at) => new THREE.Vector3(...axis).multiplyScalar(size[at]))).setPosition(x, y, z);
    Object.assign(object.userData, { across, middle: new THREE.Vector3(x, y, z), hit, home: [x, y, z] });
    world.add(object);
    return object;
  }

  /** `paint(pen, wide, tall)` on a picture `wide` × `tall` px. */
  function written(wide, tall, paint, transparent) {
    const picture = Object.assign(document.createElement('canvas'), { width: wide, height: tall });
    paint(picture.getContext('2d'), wide, tall);
    const map = new THREE.CanvasTexture(picture);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const material = new THREE.MeshBasicMaterial({ map, transparent, depthWrite: !transparent });
    texts.push(map, material);
    return material;
  }
  /** A ship's plate: its name, framed in its class's colour, and under it a smaller line (whose it is, or that it's the flagship). */
  const plateText = (name, below, color) => (pen, wide, tall) => {
    pen.fillStyle = '#0b0b0b';
    pen.fillRect(0, 0, wide, tall);
    pen.fillStyle = color;
    pen.fillRect(0, 0, wide, 10);
    pen.strokeStyle = color;
    pen.lineWidth = 6;
    pen.strokeRect(3, 3, wide - 6, tall - 6);
    Object.assign(pen, { fillStyle: '#ffffff', textAlign: 'center', textBaseline: 'middle' });
    const fits = (lines, most) => {
      pen.font = FONT.replace('{}', most);
      return Math.min(most, (most * (wide - 36)) / Math.max(...lines.map((line) => pen.measureText(line).width)));
    };
    if (below) {
      const high = fits([below], tall * 0.26);
      Object.assign(pen, { font: FONT.replace('{}', high), fillStyle: color });
      pen.fillText(below, wide / 2, tall * 0.8);
      pen.fillStyle = '#ffffff';
      tall *= 0.7;
    }
    // On one line, or cut in two where that lets it be bigger.
    const words = name.split(' ');
    const ways = [[[name], fits([name], tall * 0.72)], ...words.slice(1).map((_, at) => [words.slice(0, at + 1).join(' '), words.slice(at + 1).join(' ')]).map((lines) => [lines, fits(lines, tall * 0.42)])];
    const [lines, high] = ways.reduce((a, b) => (b[1] > a[1] ? b : a));
    pen.font = FONT.replace('{}', high);
    lines.forEach((line, at) => pen.fillText(line, wide / 2, tall / 2 + 6 + (at - (lines.length - 1) / 2) * high));
  };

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
  const down = (event) => (pressed = [event.clientX, event.clientY]);
  const move = (event) => !event.buttons && aim(under(event));
  const up = (event) => {
    if (pressed && event.button === 0 && Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) < 4) {
      const hit = under(event);
      if (hit) onpress(hit);
    }
    pressed = null;
  };
  const leave = () => aim(null);
  const listeners = { pointerdown: down, pointermove: move, pointerup: up, pointerleave: leave, dblclick: home };
  for (const [name, does] of Object.entries(listeners)) canvas.addEventListener(name, does);
  controls.addEventListener('start', () => (moved = true));
  controls.addEventListener('change', dirty);

  return {
    /**
     * Everything in its place: `floor` from `lineup`, `notes`: member id → the line after their name, `short`: a ship's plate.
     * `live`: the same view, somebody's hangar changed: over `ms` ships land, leave and make room, and it answers who
     * did what (`news` of `moves`). `stay`: the camera stays where the player put it.
     */
    async park(floorplan, notes, short, { live = false, stay = false, ms = 0 } = {}) {
      await document.fonts.load(FONT.replace('{}', 60)).catch(() => {});
      const { was, gone, news } = moves(live ? hall : null, floorplan);
      const list = [];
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
        const material = written(all, 128, (pen) => {
          Object.assign(pen, { textBaseline: 'alphabetic', fillStyle: '#ff9900', font: FONT.replace('{}', 110) });
          pen.fillText(words[0], 0, 102);
          Object.assign(pen, { fillStyle: '#a0a0a0', font: FONT.replace('{}', 60) });
          pen.fillText(words[1], first + 40, 102);
        }, true);
        const tall = Math.min(lane.strip * 0.8, ((lane.wide - 4) * 128) / all);
        const name = new THREE.Mesh(sheet, material);
        name.scale.set((tall * all) / 128, tall, 1);
        name.position.set(lane.left + 2 + name.scale.x / 2, lane.front + lane.strip / 2, 0.12);
        Object.assign(name.userData, { hit: { lane }, lit: material });
        world.add(name);
        for (const one of lane.ships) {
          stand(bay, [one.x, one.y, -0.05], one.broad ? BROAD : PARKED, [one.vehicle.size[0], one.vehicle.size[1], 0.1]);
          const parked = ship(one);
          const { hit } = parked.userData;
          // Its plate: a slab leaning back, the name on its face.
          const below = [one.broad && 'FLAGSHIP', one.owner.shown && one.owner.name].filter(Boolean).join(' · ');
          const text = written(512, Math.round((512 * one.plate.high) / one.plate.wide), plateText(short(one.vehicle), below, colorOf(one.vehicle)), false);
          const plate = new THREE.Mesh(slate, [dark, dark, dark, dark, text, dark]);
          const { high } = one.plate;
          plate.scale.set(one.plate.wide, high, high * 0.1);
          plate.rotation.x = Math.PI / 2 - LEAN;
          plate.position.set(one.plate.x, one.plate.y + (Math.sin(LEAN) * high) / 2, (Math.cos(LEAN) * high) / 2 + 0.1);
          Object.assign(plate.userData, { hit, lit: text });
          world.add(plate);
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
      controls.dispose();
      clear();
      [floor, bay, ...boxes.values(), ...[...models.values()].map(({ mesh }) => mesh)].forEach(drop);
      [dark, slate, sheet].forEach((thing) => thing.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
