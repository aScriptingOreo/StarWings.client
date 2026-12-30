// The org's fleet in one hall (lib/showroom.js): a lane per member, or one for the whole org, ships from small to big, all to one scale. Checked by `node ui/src/lib/lineup.check.js`. Metres; x right, y away from the viewer, z up.

/** The camera's tilt to start with; lanes are spaced so that at this tilt no ship hides the lane behind. */
export const PITCH = 0.6;
const GAP = 8; // between two ships
/** How deep the painted strip before a ship is (lib/sign.js), as a share of how long. */
export const SIGN = 0.29;

/** Where a ship's own axes point once parked: its side to the viewer, its nose left. */
export const PARKED = [[0, 1, 0], [-1, 0, 0], [0, 0, 1]];

/** The nearest spot to `x`, `y` that is `room` m beside whatever ship in `places` it is in or under (they stand further apart than that). */
export function asideOf(places, x, y, room = 2) {
  for (const { vehicle, x: left, y: front } of places) {
    const own = [0, 1].map((axis) => (x - left) * PARKED[axis][0] + (y - front) * PARKED[axis][1]);
    const short = own.map((value, axis) => vehicle.size[axis] / 2 + room - Math.abs(value));
    if (short.some((value) => value <= 0)) continue;
    const axis = short[0] < short[1] ? 0 : 1;
    const by = (own[axis] < 0 ? -1 : 1) * short[axis];
    return [x + PARKED[axis][0] * by, y + PARKED[axis][1] * by];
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
/** The tilt the far end of a hall is seen at, less than `PITCH` because it is further away. */
const FAR = 0.5;
/** Room behind a parked ship, so that at the start it hides nothing: a hull is highest along its middle, half its width before the end of its pad. */
const shade = ([width, , high]) => Math.max(GAP, high / Math.tan(FAR) - width / 2);

/**
 * `ships`, biggest first, in rows at most `most` wide, the biggest on the right. A row is as deep as its deepest ship; before one that is less deep, smaller ones
 * stand on shelves of their own, as many as fit in its width and the row's depth. Always the biggest that still fits, so gaps fill up.
 * Gives the rows, back to front: `{ wide, spots: [{ one, right, y }] }`, `right` = from the row's right end to the ship's, `y` = its front edge.
 */
function packed(ships, most) {
  const left = [...ships];
  const next = (fits) => {
    const at = left.findIndex(fits);
    return at < 0 ? null : left.splice(at, 1)[0];
  };
  const rows = [];
  while (left.length) {
    const row = { wide: GAP, spots: [] };
    let deep = 0;
    for (let first; (first = next((one) => !row.spots.length || row.wide + one.wide + GAP <= most)); ) {
      deep = Math.max(deep, first.deep);
      const shelves = [];
      let room = deep - first.deep;
      for (let head; (head = next((one) => one.wide <= first.wide && one.deep + one.behind <= room)); ) {
        const shelf = { ships: [head], wide: head.wide, deep: head.deep + head.behind };
        for (let more; (more = next((one) => shelf.wide + GAP + one.wide <= first.wide && one.deep + one.behind <= shelf.deep)); ) {
          shelf.ships.push(more);
          shelf.wide += GAP + more.wide;
        }
        shelves.push(shelf);
        room -= shelf.deep;
      }
      // The shelves' own front edges, the smallest one's first.
      let y = 0;
      for (const shelf of shelves.toReversed()) {
        // Spread over the width there is, but never far apart.
        const gap = GAP + Math.min(GAP, (first.wide - shelf.wide) / Math.max(1, shelf.ships.length - 1));
        let right = row.wide + (first.wide - shelf.wide - (gap - GAP) * (shelf.ships.length - 1)) / 2;
        for (const one of shelf.ships) {
          row.spots.push({ one, right, y });
          right += one.wide + gap;
        }
        y += shelf.deep;
      }
      row.spots.push({ one: first, right: row.wide, y });
      row.wide += first.wide + GAP;
    }
    rows.push(row);
  }
  return rows;
}

/**
 * A group of ships as they stand: small in the front, big in the back on the right, small ones filling up what the big ones leave (`packed`), and behind them all the
 * flagship (in front, when others are bigger). `ships`: `[{ vehicle, owner }]`, `flag`: the flagship's vehicle id, or null. Gives `{ wide, deep, high, behind, places }`,
 * from its own front left corner, small to big.
 */
function formation(ships, flag) {
  const bigger = (a, b) => long(b.vehicle) - long(a.vehicle) || b.vehicle.id.localeCompare(a.vehicle.id) || b.owner.name.localeCompare(a.owner.name);
  // The ship's pad: the ship, and before it (on the side toward the viewer) its sign, as long but for tiny ones.
  const rest = [...ships].sort(bigger).map((one) => {
    const [width, length, high] = one.vehicle.size;
    const long = Math.max(length, width * 0.7, 9);
    const across = width + long * SIGN;
    return { ...one, flagship: false, high, behind: shade(one.vehicle.size), wide: long, deep: across, pad: { long, across } };
  });
  const at = flag ? rest.findIndex(({ vehicle }) => vehicle.id === flag) : -1;
  const [own] = at < 0 ? [] : rest.splice(at, 1);
  if (own) own.flagship = true;
  const alone = own && { wide: own.wide + GAP * 2, spots: [{ one: own, right: GAP, y: 0 }] };
  // A small flagship would be lost behind bigger ships: it stands before them.
  const ahead = own && rest.some((one) => long(one.vehicle) > long(own.vehicle));
  const stand = (most) => {
    const rows = packed(rest, most).toReversed();
    const others = rows.length;
    if (own) ahead ? rows.unshift(alone) : rows.push(alone);
    const wide = Math.max(...rows.map((row) => row.wide));
    let [front, deep] = [3, 0];
    const spots = [];
    rows.forEach((row, index) => {
      // What isn't full leans left in front and right in the back.
      const share = row === alone || others === 1 ? 0.5 : (index - (ahead ? 1 : 0)) / (others - 1);
      const end = (wide - row.wide) * share + row.wide;
      for (const { one, right, y } of row.spots) spots.push([one, end - right - one.wide / 2, front + y + one.deep / 2]);
      deep = front + Math.max(...row.spots.map(({ one, y }) => y + one.deep)) + GAP;
      front += Math.max(...row.spots.map(({ one, y }) => y + one.deep + one.behind));
    });
    return { wide, deep, behind: Math.max(GAP, front - deep), high: Math.max(...rows.at(-1).spots.map(({ one }) => one.high)), spots };
  };
  // Of a few widths, the one that wastes the least floor without getting long either way.
  const least = Math.max(own ? own.wide : 0, ...rest.map((one) => one.wide)) + GAP * 2;
  const usual = Math.sqrt(rest.reduce((sum, one) => sum + (one.wide + GAP) * (one.deep + one.behind), 0) * 1.6);
  const waste = ({ wide, deep }) => wide * deep * Math.max(1, wide / deep / 1.8, (1.4 * deep) / wide);
  const [{ spots, ...block }] = [0.75, 0.85, 0.95, 1.05, 1.15, 1.3].map((share) => stand(Math.max(least, usual * share))).sort((a, b) => waste(a) - waste(b));
  for (const [one, x, y] of spots) {
    Object.assign(one.pad, { x, y });
    Object.assign(one, { x, y: y + (one.pad.long * SIGN) / 2 });
  }
  return { ...block, places: spots.map(([one]) => one).sort((a, b) => bigger(b, a)) };
}

/**
 * `people`: `[{ id, name, flag, ships: [vehicle or { vehicle, owner }, …] }]`, the first one's lane nearest; `owner` =
 * `{ id, name }` when it isn't the lane's own, shown on its sign. `beside`: small lanes share a row. Gives `{ wide, deep, grid, lanes: [{ id,
 * name, left, front, deep, high, behind, wide, strip, ships: [{ vehicle, owner, flagship, x, y, wide, deep, high, behind, pad: { x, y, long, across } }] }] }`:
 * `x`, `y` = the middle of the ship, `pad` = the floor it has, its sign included; `wide`, `deep` = its size. In front of the lane a `strip` for its name. `grid`: how big
 * the floor's squares are.
 */
export function lineup(people, beside = false) {
  const lanes = people.filter(({ ships }) => ships.length).map(({ id, name, flag = null, ships }) => {
    const { places, ...block } = formation(ships.map((one) => (one.vehicle ? { vehicle: one.vehicle, owner: { ...one.owner, shown: true } } : { vehicle: one, owner: { id, name } })), flag);
    return { id, name, ships: places, ...block };
  });
  const LANE = 12; // between two lanes side by side
  const area = lanes.reduce((sum, lane) => sum + lane.wide * (lane.deep + lane.behind), 0);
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
    behind = Math.max(behind, front + lane.deep + lane.behind);
  }
  const wide = Math.max(0, ...lanes.map((lane) => lane.left + lane.wide));
  const size = Math.max(wide, behind);
  return { lanes, wide, deep: behind, grid: size < 800 ? 20 : size < 2000 ? 50 : 100 };
}
