// Small pictures of ships for the MAP, from the models VEHICLES shows. One hidden WebGL canvas draws them all, one
// after another, and each is copied to its own: a page may only have a few WebGL canvases.
import { scene } from './scene.js';
import { shipModel } from './models.js';
import { drawable } from './site.js';

export const SIZE = 48; // px
let canvas;
let stage;
const parts = new Map(); // vehicle id → promise of the part to draw, or null

/** The vehicle's model, fetched and put on the graphics card once. */
export function modelOf(vehicle) {
  if (!parts.has(vehicle.id)) parts.set(vehicle.id, load(vehicle).catch((error) => (console.error('ship icon', error), parts.delete(vehicle.id), null)));
  return parts.get(vehicle.id);
}
async function load(vehicle) {
  const model = await shipModel(vehicle);
  if (!model) return parts.delete(vehicle.id), null; // the next one to ask tries again
  canvas ??= document.createElement('canvas');
  stage ??= scene(canvas, { drawn: [], shapes: [] });
  if (!stage) return null;
  const { mesh, low, size } = model;
  const shape = stage.add({ ...drawable(mesh), color: '#e8fcff' });
  return { shape, base: 0, width: Math.max(...size), middle: low.map((value, axis) => value + size[axis] / 2) };
}

/** Draws `part` on `target`, turned by `axes` (`heading` in lib/pilots.js), as a camera with this `yaw` and `pitch` sees it, `size` px a side, tinted with `color`. */
export function paint(target, part, axes, { yaw, pitch }, size = SIZE, color = null) {
  const [x, y, z] = [0, 1, 2].map((axis) => -part.middle.reduce((sum, value, own) => sum + value * axes[own][axis], 0));
  const placed = { ...part, x, y, z, axes: axes.flat() };
  stage.draw({
    view: { yaw, pitch, target: [0, 0, 0], scale: (size * 0.92) / part.width }, width: size, tall: size, half: part.width, lines: false, // so small they'd cover the ship
    bands: [{ low: -1e6, high: 1e6, lift: 0, part: placed }],
  });
  [target.width, target.height] = [canvas.width, canvas.height];
  const flat = target.getContext('2d');
  flat.filter = 'brightness(2.4)'; // without lines it's dark
  flat.drawImage(canvas, 0, 0);
  flat.filter = 'none';
  // Takes the scene's near-black ground (0.016, brightened) off, or it shows as a square over the map's black.
  flat.globalCompositeOperation = 'difference';
  flat.fillStyle = '#0a0a0a';
  flat.fillRect(0, 0, target.width, target.height);
  if (!color) return;
  flat.globalCompositeOperation = 'multiply';
  flat.fillStyle = color;
  flat.fillRect(0, 0, target.width, target.height);
}
