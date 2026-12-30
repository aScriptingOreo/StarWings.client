// The org's fleet in one hall (lib/showroom.js): a lane per member, ships from small to big, left to right, all to one scale. Checked by `node ui/src/lib/lineup.check.js`. Metres; x right, y away from the viewer, z up.

/** How every ship is parked: turned this far, its nose left and a little toward the viewer. */
export const TURN = (Math.PI * 2) / 3;
/** The camera's tilt to start with; lanes are spaced so that at this tilt no ship hides the lane behind. */
export const PITCH = 0.45;
const GAP = 8; // between two ships
export const RATIO = 0.27; // a name plate's height, as a share of its width

/** Where a ship's own axes point once parked. */
export const PARKED = [[Math.cos(TURN), Math.sin(TURN), 0], [-Math.sin(TURN), Math.cos(TURN), 0], [0, 0, 1]];

/**
 * `people`: `[{ id, name, ships: [vehicle, …] }]`, the first one's lane nearest. Gives `{ wide, deep, grid, lanes: [{ id,
 * name, front, deep, high, wide, strip, ships: [{ vehicle, x, y, wide, deep, high, plate: { x, y, wide } }] }] }`: `x`, `y` = the
 * middle of the ship's place, `wide`, `deep` = what it takes up as parked, the same gap between all, fronts in line. Before
 * them, inside the lane, the name plates, and before those a `strip` for the member's name. `grid`: how big the
 * floor's squares are.
 */
export function lineup(people) {
  const [cos, sin] = [Math.abs(Math.cos(TURN)), Math.abs(Math.sin(TURN))];
  const long = ({ size }) => Math.max(size[0], size[1]);
  const lanes = people.filter(({ ships }) => ships.length).map(({ id, name, ships }) => {
    let at = GAP;
    const parked = [...ships].sort((a, b) => long(a) - long(b) || a.id.localeCompare(b.id)).map((vehicle) => {
      const [w, l, high] = vehicle.size;
      const [wide, deep] = [w * cos + l * sin, w * sin + l * cos];
      const x = at + wide / 2;
      at += wide + GAP;
      return { vehicle, x, wide, deep, high };
    });
    return { id, name, ships: parked, wide: at, deep: Math.max(...parked.map((ship) => ship.deep)) + GAP, high: Math.max(...parked.map((ship) => ship.high)) };
  });
  const wide = Math.max(0, ...lanes.map((lane) => lane.wide));
  let front = 0;
  for (const lane of lanes) {
    lane.front = front;
    const strip = (lane.strip = Math.min(26, Math.max(5, lane.wide * 0.07)));
    for (const ship of lane.ships) ship.plate = { x: ship.x, y: front + strip + 1, wide: Math.min(ship.wide + GAP - 2, Math.max(9, ship.wide * 0.6), 60) };
    const plates = Math.max(...lane.ships.map((ship) => ship.plate.wide)) * RATIO + 2;
    for (const ship of lane.ships) ship.y = front + strip + plates + ship.deep / 2;
    lane.deep += strip + plates;
    front += lane.deep + lane.high / Math.tan(PITCH);
  }
  const most = Math.max(wide, front);
  return { lanes, wide, deep: front, grid: most < 800 ? 20 : most < 2000 ? 50 : 100 };
}
