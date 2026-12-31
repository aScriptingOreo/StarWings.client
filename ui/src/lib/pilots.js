// Pilots on the MAP: how far along a jump is, which way its ship points, where the cards go.
// Checked by `node ui/src/lib/pilots.check.js`.
import { distance } from './map.js';

/** A jump `{ eta (s), left (m) }` as it stands `elapsed` ms after it was heard: readings come every ten seconds or so. */
export function running({ eta, left }, elapsed) {
  if (eta == null) return { eta, left };
  const now = Math.max(0, eta - Math.max(0, elapsed) / 1000);
  return { eta: now, left: left != null && eta ? (left * now) / eta : left };
}

/** The spot with `left` metres to go on the straight line `from` → `to`; `to` itself when the game didn't say how far. */
export function along(from, to, left) {
  const whole = distance(from, to);
  const share = whole && left != null ? Math.min(1, Math.max(0, 1 - left / whole)) : 1;
  return from.map((value, axis) => value + (to[axis] - value) * share);
}

/**
 * The system from above, laid so that the way `from` → `to` (places) runs from 0,0 along x for `long` metres: `{ long, bodies }`,
 * its star, planets and moons as `[{ id, kind, x, y, r, orbit: { x, y, r } }]`. Null when the way runs mostly up or down, where
 * that would mislead.
 */
export function chart(map, from, to) {
  const [dx, dy] = [to.at[0] - from.at[0], to.at[1] - from.at[1]];
  const flat = Math.hypot(dx, dy);
  if (!flat || flat < distance(from.at, to.at) * 0.3) return null;
  const [cos, sin] = [dx / flat, dy / flat];
  const spot = ([px, py]) => {
    const [x, y] = [px - from.at[0], py - from.at[1]];
    return { x: x * cos + y * sin, y: x * sin - y * cos };
  };
  const bodies = [...map.byId.values()].filter(({ system, kind, radius }) => system === from.system && radius && ['star', 'planet', 'moon'].includes(kind)).map((body) => {
    const middle = map.byId.get(body.parent);
    return { id: body.id, kind: body.kind, ...spot(body.at), r: body.radius, orbit: middle?.at ? { ...spot(middle.at), r: distance(body.at, middle.at) } : null };
  });
  return { long: flat, bodies };
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((value) => value / (Math.hypot(...a) || 1));
/** A model's axes (right, nose, up) with its nose along `way`, level under `up` (the system's plane) as far as that goes. */
export function heading(way, up = [0, 0, 1]) {
  const nose = unit(way);
  const right = unit(cross(nose, Math.abs(nose.reduce((sum, value, axis) => sum + value * up[axis], 0)) > 0.99 ? [0, 1, 0] : up));
  return [right, nose, cross(right, nose)];
}

/** Who is linked, by wing in the org's order: `{ id, name, color, people }`, no empty ones, people without a wing last. */
export function online(pilots, wings) {
  const linked = pilots.filter((pilot) => pilot.online);
  const known = new Set(wings.map((wing) => wing.id));
  return [
    ...wings.map((wing) => ({ ...wing, people: linked.filter((pilot) => pilot.wingId === wing.id) })),
    { id: null, name: 'Unassigned', color: null, people: linked.filter((pilot) => !known.has(pilot.wingId)) },
  ].filter(({ people }) => people.length);
}

/**
 * The pilots as what the MAP draws: one entry per ship with everyone seated in it as `people` (whoever flies it first),
 * one per person for the rest. Two pilots at once are two ships of a kind with one owner, which the game can't tell apart.
 */
export function vessels(pilots) {
  const crews = Map.groupBy(pilots, (pilot) => (pilot.ship && pilot.crew ? `${pilot.shard} ${pilot.crew}` : pilot.id));
  return [...crews.values()].flatMap((crew) => {
    if (crew.length < 2 || crew.filter(({ ship }) => ship.role === 'Pilot').length > 1) return crew.map((pilot) => ({ ...pilot, people: [pilot] }));
    const people = crew.toSorted((a, b) => (b.ship.role === 'Pilot') - (a.ship.role === 'Pilot')).map((pilot, index) => ({ ...pilot, aboard: index > 0 }));
    // Not everyone's game says where the ship is, or that it jumps.
    const lead = people.find(({ from }) => from) ?? people.find(({ to }) => to) ?? people.find(({ place }) => place && !place.radius && !place.loose) ?? people[0];
    return [{ ...lead, own: people.some(({ own }) => own), people }];
  });
}

export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds) % 60).padStart(2, '0')}`;

const overlap = (a, b) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];
/**
 * Puts each card (`{ id, x, y, w, h, gap }`: its spot from the middle of a `width` x `height` view, its size, how far
 * it keeps off) above its spot, else under, right or left of it, on no other card or spot and none of the `blocked`
 * boxes (`[left, top, width, height]`). id → `[left, top]`; those with no room are missing.
 */
export function seat(cards, width, height, blocked = []) {
  const spots = cards.map(({ id, x, y, gap }) => ({ id, box: [x - gap, y - gap, gap * 2, gap * 2] }));
  const taken = [...blocked];
  const out = new Map();
  for (const { id, x, y, w, h, gap } of cards) {
    const free = [[x - w / 2, y - gap - h], [x - w / 2, y + gap], [x + gap, y - h / 2], [x - gap - w, y - h / 2]].find(([left, top]) => {
      if (left < -width / 2 || top < -height / 2 || left + w > width / 2 || top + h > height / 2) return false;
      const box = [left, top, w, h];
      return !taken.some((other) => overlap(box, other)) && !spots.some((other) => other.id !== id && overlap(box, other.box));
    });
    if (!free) continue;
    taken.push([...free, w, h]);
    out.set(id, free);
  }
  return out;
}

/** The part of the line `from` → `to` (px from the middle) inside a `width` × `height` view, as shares of it; null when none is. */
function inside(from, to, width, height) {
  let [first, last] = [0, 1];
  for (const [start, move, half] of [[from.x, to.x - from.x, width / 2], [from.y, to.y - from.y, height / 2]]) {
    if (!move) {
      if (Math.abs(start) > half) return null;
      continue;
    }
    const [a, b] = [(-half - start) / move, (half - start) / move];
    [first, last] = [Math.max(first, Math.min(a, b)), Math.min(last, Math.max(a, b))];
  }
  return first < last ? [first, last] : null;
}

/** A chevron pointing along x: px along the way, px beside it. */
const CHEVRON = [[-7, -7], [-2, -7], [4, 0], [-2, 7], [-7, 7], [-1, 0]];
/**
 * A way (`[from, to]` parts, `{ x, y }` px from the middle of a `width` × `height` view) as a row of thick chevrons
 * pointing along it, like the game's own, as an SVG path to fill. Only what's in view gets them: the ends may be far off.
 */
export function chevrons(parts, width, height, every = 18) {
  let path = '';
  let next = every * 1.5; // px along this part to the next one, clear of the ship
  for (const [index, [from, to]] of parts.entries()) {
    const long = Math.hypot(to.x - from.x, to.y - from.y);
    const [first, last] = inside(from, to, width, height) ?? [1, 0];
    const [ux, uy] = [(to.x - from.x) / long, (to.y - from.y) / long];
    const end = Math.min(last * long, index === parts.length - 1 ? long - every : long); // clear of where it leads
    for (let far = next + Math.max(0, Math.ceil((first * long - next) / every)) * every; far <= end; far += every)
      path += `${CHEVRON.map(([along, beside], corner) => `${corner ? 'L' : 'M'}${(from.x + ux * (far + along) - uy * beside).toFixed(1)} ${(from.y + uy * (far + along) + ux * beside).toFixed(1)}`).join('')}Z`;
    next += Math.max(0, Math.floor((long - next) / every) + 1) * every - long;
  }
  return path;
}

/**
 * What a camera that follows a jump shows: `[middle, half its width]` in metres along a way `long`, `flown` of it done. The nearer
 * end stays in view, so the view opens up to half way and closes in on the target; never closer than `least`. Not off yet
 * (`flown` null): all of it.
 */
export const follow = (long, flown, least) => (flown == null ? [long / 2, long * 0.62] : [flown, Math.max(Math.min(least, long / 2), Math.min(flown, long - flown) * 1.3)]);

/** Those flying as one: same way, no further apart on screen than their pictures are wide. One of each such group, yours if it's in there. */
export function convoys(flyers, near) {
  const leads = [];
  for (const one of flyers.toSorted((a, b) => b.own - a.own))
    if (!leads.some((lead) => lead.to.id === one.to.id && Math.hypot(lead.x - one.x, lead.y - one.y) < near)) leads.push(one);
  return leads;
}
