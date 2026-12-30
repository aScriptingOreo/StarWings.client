// The way to a spot, for the overlay's compass and the MAP: which quantum jump to take, then which way to fly.
// Checked by `node ui/src/lib/route.check.js`.
import { bearing, distance, length, level } from './map.js';
import { plain } from './markup.js';
import { over } from './spot.js';

const KM = 1000;
const NEAR = 50 * KM; // closer than this the way is the straight line, with how far up or down it goes
const HOP = 100 * KM; // on one body, a jump is worth it from here on
const THERE = 100;

/** The same system pair either way round: `jumppoint_stanton_pyro` is in Stanton's file, `jumppoint_pyro_stanton` in Pyro's. */
export const gate = (map, from, to) => map.byId.get(`jumppoint_${from}_${to}`) ?? map.byId.get(`rr_jp_${from}${to}`);

/** The systems crossed from `start` to `end`, both included, by the jump points the map has; null without a way. */
export function crossing(map, start, end) {
  let paths = [[start]];
  const seen = new Set([start]);
  while (paths.length && !paths.some((path) => path.at(-1) === end)) {
    paths = paths.flatMap((path) => ['stanton', 'pyro', 'nyx'].filter((next) => !seen.has(next) && gate(map, path.at(-1), next) && gate(map, next, path.at(-1))).map((next) => (seen.add(next), [...path, next])));
  }
  return paths.find((path) => path.at(-1) === end) ?? null;
}

/** Whether the game lets you jump there: what its own star map shows, and jump points. Nyx I's settlements aren't on it, and no star takes a jump. */
export const jumps = (place) => place.kind !== 'star' && !place.loose && (!place.hidden || place.kind === 'jump') && !/[@~]|^nyx1_|^starchitect_/.test(place.id);

/** The jump that ends closest to `goal`: `{ place, left }`, metres still to go from there. */
export function closest(map, goal) {
  let best = null;
  for (const place of map.places) {
    if (place.system !== goal.system || !jumps(place)) continue;
    // A planet or moon counts from its middle: which side of it you arrive on depends on where you come from.
    const left = place.id === goal.id ? 0 : distance(place.at, goal.at);
    if (!best || left < best.left) best = { place, left };
  }
  return best;
}

/** What to steer by in open space, where telemetry says nothing of which way you face: the marker nearest to the way, and how many degrees off it is. */
function beside(map, from, goal) {
  const way = (place) => place.at.map((value, axis) => value - from.at[axis]);
  const to = way(goal);
  let best = null;
  for (const place of map.places) {
    if (place.system !== goal.system || !jumps(place) || distance(place.at, from.at) < 100 * KM) continue;
    const there = way(place);
    const cos = to.reduce((sum, value, axis) => sum + value * there[axis], 0) / Math.hypot(...to) / Math.hypot(...there);
    const off = (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
    if (!best || off < best.off) best = { place, off };
  }
  return best;
}

/** Over `body`: compass `angle`, metres `far`, and close by `lift`, the degrees above (or below) the horizon, when both heights are known. */
function heading(body, me, goal, altitude) {
  const to = bearing(body, me, goal);
  const offset = (place) => place.at.map((value, axis) => value - body.at[axis]);
  // Marked open ground without a height lies at sea level on the map.
  const high = (place) => !place.ground || place.high != null;
  if (to.far > NEAR || !high(goal) || (altitude == null && !high(me))) return { ...to, lift: null };
  const { up } = level(offset(me));
  const from = altitude == null ? offset(me) : up.map((value) => value * (body.radius + altitude));
  const way = offset(goal).map((value, axis) => value - from[axis]);
  const far = Math.hypot(...way);
  return { angle: to.angle, far, lift: far > 1 ? (Math.asin(way.reduce((sum, value, axis) => sum + value * up[axis], 0) / far) * 180) / Math.PI : 0 };
}

/**
 * What to do next to get from `me` to `goal` (places, `locate` and `stand` in lib/map.js; `altitude` in metres over
 * sea level, when known). `step`:
 * - 'lost': where you are isn't known
 * - 'load': the goal's own spot isn't read yet
 * - 'jump': take the jump `to` a place, `left` metres before the goal; `then` = the system behind that jump point
 * - 'fly': over the same planet or moon: `angle`, `far`, `lift`, and `hop` when a jump saves most of the way
 * - 'space': open space, `far` metres, `by` the marker nearest to the way
 * - 'there'
 * `ask`: only a new `/showlocation` makes it better.
 */
export function guide(map, me, goal, altitude = null) {
  if (!me) return { step: 'lost', ask: true };
  if (me.system !== goal.system) {
    const path = crossing(map, me.system, goal.system);
    return path ? { step: 'jump', to: gate(map, path[0], path[1]), left: 0, then: path[1] } : { step: 'lost' };
  }
  if (goal.loose) return { step: 'load' };
  const jump = closest(map, goal);
  const body = goal.radius ? null : over(map, goal.system, goal.at);
  // Named only by their body: somewhere over it, or on it.
  const vague = me.loose || Boolean(me.radius);
  if (body && !vague && over(map, me.system, me.at) === body) {
    const way = heading(body, me, goal, altitude);
    if (way.far < Math.max(THERE, me.drift ?? 0)) return { step: 'there', far: way.far, ask: me.drift > THERE };
    const hop = way.far > HOP && jump && jump.place.id !== me.id && jump.left < way.far / 3 ? jump : null;
    return { step: 'fly', ...way, hop, ask: !hop && me.drift > Math.max(500, way.far / 3) };
  }
  if (!jump) return { step: 'lost' };
  const far = distance(me.at, goal.at);
  if (me.id === goal.id || (!vague && far < THERE)) return { step: 'there', far };
  // Over the right body but nobody knows where: a jump tells, and so does the command.
  if (vague || body || (me.id !== jump.place.id && jump.left < far * 0.7)) return { step: 'jump', to: jump.place, left: jump.left, then: null, ask: Boolean(body) && (me.id === body.id || me.parent === body.id) };
  return { step: 'space', far, by: beside(map, me, goal), ask: true };
}

/** Along the ground from `from` to `to`, a point every few degrees. */
function arc(body, from, to) {
  const [a, b] = [from, to].map((place) => place.at.map((value, axis) => value - body.at[axis]));
  const [high, low] = [Math.hypot(...a), Math.hypot(...b)];
  const turn = Math.acos(Math.min(1, Math.max(-1, a.reduce((sum, value, axis) => sum + value * b[axis], 0) / high / low)));
  const count = Math.ceil(turn / 0.05);
  // Next to each other, or exactly opposite: no arc to speak of.
  if (count < 2 || Math.sin(turn) < 1e-6) return [from.at, to.at];
  return Array.from({ length: count + 1 }, (_, step) => {
    const part = step / count;
    const [p, q] = [Math.sin((1 - part) * turn) / Math.sin(turn) / high, Math.sin(part * turn) / Math.sin(turn) / low];
    const reach = high + (low - high) * part;
    return a.map((value, axis) => body.at[axis] + (value * p + b[axis] * q) * reach);
  });
}

/**
 * The whole way from `me` to `goal` as the MAP draws it: `guide` step after step. Each leg is `{ id, system, from, to,
 * hand, line }`, `hand` = flown by hand, not a quantum jump, `line` = its points. What lies between two systems' jump
 * points is no leg.
 */
export function plotted(map, me, goal) {
  const legs = [];
  let from = me;
  const go = (to, hand = false) => {
    const body = hand && over(map, to.system, from.at);
    if (to.id !== from.id) legs.push({ id: `${from.id}>${to.id}`, system: to.system, from, to, hand, line: body && body === over(map, to.system, to.at) ? arc(body, from, to) : [from.at, to.at] });
    from = to;
  };
  const path = me && crossing(map, me.system, goal.system);
  if (!path) return legs;
  for (let i = 1; i < path.length; i++) {
    go(gate(map, path[i - 1], path[i]));
    from = gate(map, path[i], path[i - 1]);
  }
  const next = guide(map, from, goal);
  if (next.step === 'load') go(goal);
  if (next.step === 'load' || next.step === 'there' || next.step === 'lost') return legs;
  const jump = next.step === 'jump' ? next.to : next.hop?.place;
  if (jump) go(jump);
  go(goal, true);
  return legs;
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const named = (place) => plain(place.text.name);

/** A `guide` in words: `[what to do, the rest]`. */
export function told({ step, to, left, then, angle, far, lift, hop, by }) {
  const system = (id) => id[0].toUpperCase() + id.slice(1);
  if (step === 'load') return ['Reading the map', ''];
  if (step === 'lost') return ["Your position isn't known", ''];
  if (step === 'there') return ["You're there", `within ${length(Math.max(far, 1))}`];
  if (step === 'jump') return [`Quantum to ${named(to)}`, then ? `then through to ${system(then)}` : left > 1 ? `then ${length(left)} to go` : ''];
  if (step === 'space') return [`${length(far)} through open space`, by ? `${by.off < 1 ? 'straight at' : `${Math.round(by.off)}° off`} the marker of ${named(by.place)}` : ''];
  const degrees = Math.round(angle) % 360;
  const way = `${POINTS[Math.round(degrees / 45) % 8]} ${String(degrees).padStart(3, '0')}° · ${length(far)}`;
  const slope = lift == null || Math.abs(lift) < 1 ? '' : `${Math.abs(Math.round(lift))}° ${lift > 0 ? 'above' : 'below'} the horizon`;
  return [way, hop ? `quicker: quantum to ${named(hop.place)}, ${hop.left > 1 ? `then ${length(hop.left)}` : 'straight there'}` : slope];
}
