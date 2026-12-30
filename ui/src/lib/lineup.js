// The org's fleet in one hall (lib/showroom.js): a lane per member, or one for the whole org, ships from small to big, all to one scale. Checked by `node ui/src/lib/lineup.check.js`. Metres; x right, y away from the viewer, z up.

/** How every ship is parked: turned this far, its nose left and a little toward the viewer. */
export const TURN = (Math.PI * 2) / 3;
/** The camera's tilt to start with; lanes are spaced so that at this tilt no ship hides the lane behind. */
export const PITCH = 0.45;
const GAP = 8; // between two ships
/** How deep the painted strip before a ship is (lib/sign.js), as a share of how long. */
export const SIGN = 0.29;

/** Where a ship's own axes point once parked; `BROAD`: the flagship's, its side to the viewer. */
export const PARKED = [[Math.cos(TURN), Math.sin(TURN), 0], [-Math.sin(TURN), Math.cos(TURN), 0], [0, 0, 1]];
export const BROAD = [[0, 1, 0], [-1, 0, 0], [0, 0, 1]];

/** The nearest spot to `x`, `y` that is `room` m beside whatever ship in `places` it is in or under (they stand further apart than that). */
export function asideOf(places, x, y, room = 2) {
  for (const { vehicle, broad, x: left, y: front } of places) {
    const axes = broad ? BROAD : PARKED;
    const own = [0, 1].map((axis) => (x - left) * axes[axis][0] + (y - front) * axes[axis][1]);
    const short = own.map((value, axis) => vehicle.size[axis] / 2 + room - Math.abs(value));
    if (short.some((value) => value <= 0)) continue;
    const axis = short[0] < short[1] ? 0 : 1;
    const by = (own[axis] < 0 ? -1 : 1) * short[axis];
    return [x + axes[axis][0] * by, y + axes[axis][1] * by];
  }
  return [x, y];
}

/**
 * What changed from one floor to the next, ship by ship, each known by its owner (a second one of a kind is a ship of its own): `was` = each
 * place's old one (a Map, for ships that stayed), `gone` = `[{ one }]` no longer there, and `news` = `[{ name, vehicles,
 * came }]`, per member who gained or lost any.
 */
export function moves(before, after) {
  const keyed = (floor) => {
    const out = new Map();
    for (const lane of floor?.lanes ?? []) {
      const seen = new Map();
      for (const one of lane.ships) {
        const own = `${one.owner.id}|${one.vehicle.id}`;
        const count = (seen.get(own) ?? 0) + 1;
        seen.set(own, count);
        out.set(`${own}|${count}`, { one });
      }
    }
    return out;
  };
  const [old, now] = [keyed(before), keyed(after)];
  const was = new Map([...now].filter(([key]) => old.has(key)).map(([key, { one }]) => [one, old.get(key).one]));
  const gone = [...old].filter(([key]) => !now.has(key)).map(([, found]) => found);
  const came = [...now].filter(([key]) => !old.has(key)).map(([, found]) => found);
  const told = new Map();
  for (const [list, plus] of [[came, true], [gone, false]]) {
    for (const { one } of list) {
      const key = `${one.owner.id}|${plus}`;
      if (!told.has(key)) told.set(key, { name: one.owner.name, vehicles: [], came: plus });
      told.get(key).vehicles.push(one.vehicle);
    }
  }
  return { was, gone, news: [...told.values()] };
}

const long = ({ size }) => Math.max(size[0], size[1]);
/** Room behind what is `high`, so that at the starting tilt it hides nothing. */
const shade = (high) => high / Math.tan(PITCH);

/**
 * A group of ships as they stand: small in the front on the left, big in the back on the right, and behind them all the
 * flagship, broadside (in front, when others are bigger). `ships`: `[{ vehicle, owner }]`, `flag`: the flagship's vehicle id, or null. Gives `{ wide, deep, high, places }`,
 * from its own front left corner.
 */
function formation(ships, flag) {
  const sorted = [...ships].sort((a, b) => long(a.vehicle) - long(b.vehicle) || a.vehicle.id.localeCompare(b.vehicle.id) || a.owner.name.localeCompare(b.owner.name));
  const at = flag ? sorted.findLastIndex(({ vehicle }) => vehicle.id === flag) : -1;
  const [lead] = at < 0 ? [] : sorted.splice(at, 1);
  const [cos, sin] = [Math.abs(Math.cos(TURN)), Math.abs(Math.sin(TURN))];
  // The ship's pad: the ship, and before it (on the side toward the viewer) its sign, as long but for tiny ones.
  const placed = (one, broad) => {
    const [width, length, high] = one.vehicle.size;
    const long = Math.max(length, width * 0.7, 9);
    const across = width + long * SIGN;
    return { ...one, broad, high, wide: broad ? long : across * cos + long * sin, deep: broad ? across : across * sin + long * cos, pad: { long, across } };
  };
  const rest = sorted.map((one) => placed(one, false));
  const own = lead && placed(lead, true);
  // About twice as wide as deep, whatever there is.
  const area = rest.reduce((sum, one) => sum + (one.wide + GAP) * (one.deep + shade(one.high) + GAP), 0);
  const most = Math.max(own ? own.wide + GAP * 2 : 0, ...rest.map((one) => one.wide + GAP * 2), Math.sqrt(area * 2));
  // Filled from the biggest down, so it's the front row that isn't full.
  const rows = [];
  let left = 0;
  for (const one of rest.toReversed()) {
    if (!rows.length || left + one.wide + GAP > most) rows.unshift([]), (left = GAP);
    rows[0].unshift(one);
    left += one.wide + GAP;
  }
  const across = (row) => row.reduce((sum, one) => sum + one.wide + GAP, GAP);
  const wide = Math.max(own ? own.wide + GAP * 2 : 0, ...rows.map(across));
  // A small flagship would be lost behind bigger ships: it stands before them.
  const ahead = own && rest.some((one) => long(one.vehicle) > long(own.vehicle));
  if (own) ahead ? rows.unshift([own]) : rows.push([own]);
  const others = rows.length - (own ? 1 : 0);
  let front = 3;
  const places = [];
  rows.forEach((row, index) => {
    const lone = row[0] === own || others === 1;
    let x = GAP + (wide - across(row)) * (lone ? 0.5 : (index - (ahead ? 1 : 0)) / (others - 1));
    for (const one of row) {
      Object.assign(one.pad, { x: x + one.wide / 2, y: front + one.deep / 2 });
      const [[right, away]] = one.broad ? BROAD : PARKED;
      const back = (one.pad.long * SIGN) / 2;
      Object.assign(one, { x: one.pad.x + right * back, y: one.pad.y + away * back });
      x += one.wide + GAP;
    }
    places.push(...row);
    const high = Math.max(...row.map((one) => one.high));
    front += Math.max(...row.map((one) => one.deep)) + (index < rows.length - 1 ? shade(high) : 0);
  });
  return { wide, deep: front + GAP, high: Math.max(...rows.at(-1).map((one) => one.high)), places };
}

/**
 * `people`: `[{ id, name, flag, ships: [vehicle or { vehicle, owner }, …] }]`, the first one's lane nearest; `owner` =
 * `{ id, name }` when it isn't the lane's own, shown on its sign. `beside`: small lanes share a row. Gives `{ wide, deep, grid, lanes: [{ id,
 * name, left, front, deep, high, wide, strip, ships: [{ vehicle, owner, broad, x, y, wide, deep, high, pad: { x, y, long, across } }] }] }`:
 * `x`, `y` = the middle of the ship, `pad` = the floor it has, its sign included, turned like the ship; `wide`, `deep` = what that takes up as parked, the same gap between all in a
 * row, fronts in line. In front of the lane a `strip` for its name. `grid`: how big
 * the floor's squares are.
 */
export function lineup(people, beside = false) {
  const lanes = people.filter(({ ships }) => ships.length).map(({ id, name, flag = null, ships }) => {
    const { places, ...block } = formation(ships.map((one) => (one.vehicle ? { vehicle: one.vehicle, owner: { ...one.owner, shown: true } } : { vehicle: one, owner: { id, name } })), flag);
    return { id, name, ships: places, ...block };
  });
  const LANE = 12; // between two lanes side by side
  const area = lanes.reduce((sum, lane) => sum + lane.wide * (lane.deep + shade(lane.high)), 0);
  const most = beside ? Math.max(Math.sqrt(area * 2), ...lanes.map((lane) => lane.wide)) : 0;
  let [front, left, behind] = [0, 0, 0];
  for (const lane of lanes) {
    if (left && left + lane.wide > most) [front, left, behind] = [behind, 0, 0];
    const strip = (lane.strip = Math.min(26, Math.max(5, lane.wide * 0.07)));
    Object.assign(lane, { left, front, deep: lane.deep + strip });
    for (const one of lane.ships) {
      one.x += left;
      one.y += front + strip;
      one.pad.x += left;
      one.pad.y += front + strip;
    }
    left += lane.wide + LANE;
    behind = Math.max(behind, front + lane.deep + shade(lane.high));
  }
  const wide = Math.max(0, ...lanes.map((lane) => lane.left + lane.wide));
  const size = Math.max(wide, behind);
  return { lanes, wide, deep: behind, grid: size < 800 ? 20 : size < 2000 ? 50 : 100 };
}
