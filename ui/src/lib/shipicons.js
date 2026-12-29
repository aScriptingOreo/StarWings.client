// Small pictures of ships for the MAP, from the models VEHICLES shows. One hidden WebGL canvas draws them all, one
// after another, and each is copied to its own: a page may only have a few WebGL canvases.
import { scene } from './scene.js';
import { drawable, unpack } from './site.js';
import { mapFile } from './store.svelte.js';

export const SIZE = 60; // px
let canvas;
let stage;
const parts = new Map(); // vehicle id → promise of the part to draw, or null

/** The vehicle's model, fetched and put on the graphics card once. */
export function modelOf(vehicle) {
  if (!parts.has(vehicle.id)) parts.set(vehicle.id, load(vehicle).catch((error) => (console.error('ship icon', error), parts.delete(vehicle.id), null)));
  return parts.get(vehicle.id);
}
async function load(vehicle) {
  const file = vehicle.model && (await mapFile(...vehicle.model));
  if (!file?.mesh) return null;
  canvas ??= document.createElement('canvas');
  stage ??= scene(canvas, { drawn: [], land: null, lines: [], grid: null, sea: null, shapes: [] });
  if (!stage) return null;
  const { low, size } = file.mesh;
  const shape = stage.add({ ...drawable(await unpack(file.mesh)), color: '#c8f4ff' });
  return { shape, base: 0, width: Math.max(...size), middle: low.map((value, axis) => value + size[axis] / 2) };
}

/** Draws `part` on `target`, turned by `axes` (`heading` in lib/pilots.js), as a camera with this `yaw` and `pitch` sees it. */
export function paint(target, part, axes, { yaw, pitch }) {
  const [x, y, z] = [0, 1, 2].map((axis) => -part.middle.reduce((sum, value, own) => sum + value * axes[own][axis], 0));
  const placed = { ...part, x, y, z, axes: axes.flat() };
  stage.draw({
    view: { yaw, pitch, target: [0, 0, 0], scale: (SIZE * 0.8) / part.width }, width: SIZE, tall: SIZE, half: part.width, ground: 0, contour: 0,
    grow: () => 1, hidden: () => false, hovered: null, edge: part.width * 0.012, bands: [{ low: -1e6, high: 1e6, lift: 0, part: placed }],
  });
  [target.width, target.height] = [canvas.width, canvas.height];
  const flat = target.getContext('2d');
  flat.drawImage(canvas, 0, 0);
  // Takes the scene's near-black ground (0.016) off, or it shows as a square over the map's black.
  flat.globalCompositeOperation = 'difference';
  flat.fillStyle = '#040404';
  flat.fillRect(0, 0, target.width, target.height);
}
