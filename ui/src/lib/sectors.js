// Sectors of a planet or moon, to say where something is: `D7`, then up to three keypad digits, each a third as wide
// (`D7-5-2-8`). Our own, the game has none. Never change the layout: notes and callouts people wrote down would point
// elsewhere. A plain grid of latitude and longitude, a line every 15 degrees: rows A in the north to M in the south (no I, it
// reads as 1), columns 1 to 24, 1 starting at longitude 0 and counting east. Digits lie as on a number pad, 7 8 9 in the
// north. lib/world.js draws the same. Checked by `node ui/src/lib/sectors.check.js`.
import { project } from './map.js';

const ROWS = 'ABCDEFGHJKLM';
const COLUMNS = 24;
const SIDE = 15; // degrees
const RADIAN = Math.PI / 180;
export const DIGITS = 3;

/** The sector `offset` (from a body's middle) lies in, with `digits` digits. */
export function sectorOf([x, y, z], digits = DIGITS) {
  let south = (90 - Math.asin(Math.max(-1, Math.min(1, z / Math.hypot(x, y, z)))) / RADIAN) / SIDE;
  const row = Math.min(11, Math.floor(south));
  let east = ((Math.atan2(y, x) / RADIAN + 360) % 360) / SIDE;
  let code = `${ROWS[row]}${Math.floor(east) + 1}`;
  south -= row;
  for (let i = 0; i < digits; i++) {
    [south, east] = [(south % 1) * 3, (east % 1) * 3];
    code += `-${(2 - Math.min(2, Math.floor(south))) * 3 + Math.min(2, Math.floor(east)) + 1}`;
  }
  return code;
}

/** What `text` names, as `{ code, lat, lon, side }`: its middle and its size, in degrees; null when it's no sector. */
export function sector(text) {
  const [, letter, number, digits] = /^([a-hj-m])\s?(\d{1,2})((?:[-\s](?:[1-9][-\s]?){1,3})?)$/i.exec(text.trim()) ?? [];
  const row = letter ? ROWS.indexOf(letter.toUpperCase()) : -1;
  if (row < 0 || number < 1 || number > COLUMNS) return null;
  let [south, east, size] = [row, number - 1, 1];
  const keys = [...digits.replace(/\D/g, '')].map(Number);
  for (const key of keys) {
    size /= 3;
    south += (2 - Math.floor((key - 1) / 3)) * size;
    east += ((key - 1) % 3) * size;
  }
  const lon = (east + size / 2) * SIDE;
  return { code: [`${ROWS[row]}${Number(number)}`, ...keys].join('-'), lat: 90 - (south + size / 2) * SIDE, lon: lon > 180 ? lon - 360 : lon, side: SIDE * size };
}

/** The names to write over `body` in `camera`'s view, `half` its width and height: `[{ code, x, y }]`, each at the corner that is its bottom left on screen, the finest sectors there's room for, with `most` digits. */
export function sectorsIn(camera, body, half, most = DIGITS) {
  const out = [];
  const eye = project({ ...camera, focal: 0 }, body.at);
  const ahead = camera.focal - eye.depth; // px from the eye to the body's middle, along the view
  const ground = (lat, lon) => {
    const across = Math.cos(lat * RADIAN);
    const way = [across * Math.cos(lon * RADIAN), across * Math.sin(lon * RADIAN), Math.sin(lat * RADIAN)];
    return body.at.map((value, axis) => value + way[axis] * body.radius);
  };
  /** 1 where the ground at `flat` (without perspective) faces the eye, 0 at the limb. */
  const facing = (flat, far) => {
    const [x, y, z] = [flat.x - eye.x, flat.y - eye.y, flat.depth - eye.depth];
    return (-flat.x * x - flat.y * y + far * z) / Math.hypot(flat.x, flat.y, far) / (body.radius * camera.scale);
  };
  const look = (code) => {
    const { lat, lon, side } = sector(code);
    const at = ground(lat, lon);
    const flat = project({ ...camera, focal: 0 }, at);
    const far = camera.focal - flat.depth;
    const wide = body.radius * side * RADIAN * camera.scale;
    const size = far > 0 ? (wide * Math.cos(lat * RADIAN) * camera.focal) / far : Infinity; // px across, the narrow way
    // In view, some of it at least; with the eye close by or beside it that can't be told from its middle alone.
    const reach = wide * 0.8;
    const open = Math.max(camera.focal, half.x, half.y) / camera.focal;
    if (far < -reach || Math.abs(flat.x) > (half.x / camera.focal) * Math.max(0, far) + reach * open || Math.abs(flat.y) > (half.y / camera.focal) * Math.max(0, far) + reach * open) return;
    if (size > 270 && code.split('-').length <= most) return void Array.from({ length: 9 }, (_, i) => look(`${code}-${i + 1}`));
    // Facing the eye, not at the limb where names would pile up.
    if (size < 46 || ahead <= 0 || far <= 0 || facing(flat, far) < 0.35) return;
    const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([up, aside]) => ground(lat + (up * side) / 2, lon + (aside * side) / 2));
    const { x, y, depth } = corners.map((corner) => project(camera, corner)).reduce((best, next) => (next.y - next.x > best.y - best.x ? next : best));
    if (depth < camera.focal && Math.abs(x) < half.x && Math.abs(y) < half.y) out.push({ code, x, y });
  };
  for (const row of ROWS) for (let i = 1; i <= COLUMNS; i++) look(`${row}${i}`);
  return out;
}
