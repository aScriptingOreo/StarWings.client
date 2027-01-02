// DATABASE > CARGO FIT: which ship or vehicle goes in which ship. The table is the server's `fits.json` (server/data/fits.py),
// never in this repo. Checked by `node ui/src/lib/fits.check.js`.

/** fits.json as rows: `{ build, vehicles: [{ name, kind, at }], ships: [{ name, fits, why, note }] }`, `fits[at]` Y, M (tight), N or ?. */
export const unpacked = (file) => ({
  build: file.build,
  vehicles: file.vehicles.map(([name, kind], at) => ({ name, kind, at })),
  ships: file.ships.map(([name, fits, why, note]) => ({ name, fits, why, note })),
});

const takes = (ship, vehicle) => 'YM'.includes(ship.fits[vehicle.at]);

// What players also call them.
const ALSO = { 'Mercury Star Runner': 'MSR', 'C2 and M2 Hercules': 'Starlifter', Merlin: 'P52', Archimedes: 'P72' };

/** The closest to what was typed, each with the words that hit it: "cutlass" is every one, "cutlass black" one, "cutlass nomad" both kinds. */
function closest(list, words) {
  const hits = list.map((one) => [one, words.filter((word) => `${one.name} ${ALSO[one.name] ?? ''}`.toLowerCase().split(/[^a-z0-9-]+/).some((part) => part.startsWith(word)))]).filter(([, hit]) => hit.length);
  const whole = ([one, hit]) => one.name.split(' ').length === hit.length; // "carrack" is the Carrack, not the Carrack Expedition too
  return hits.filter((mine) => !hits.some((other) => mine[1].every((word) => other[1].includes(word)) && (other[1].length > mine[1].length || (whole(other) && !whole(mine)))));
}

/**
 * The part of the chart that `query` names, in any order ("nova hercules"), and that takes every one of `picked` (vehicles' names, each on its own): `{ ships, vehicles, missed, named }`.
 * `missed` = words that are nobody's name; `named` = a ship was asked for, so its row shows whatever the answer.
 * Most ships can be carried too: beside another ship they are the cargo ("pisces carrack"), alone they are both, so their own rows and who takes them.
 */
export function search(chart, query, picked = []) {
  const words = [...new Set(query.toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean))];
  const ships = closest(chart.ships, words);
  const vehicles = closest(chart.vehicles, words);
  const hit = new Set([...ships, ...vehicles].flatMap(([, words]) => words));
  const cargo = new Set(vehicles.map(([, words]) => words.join()));
  const carriers = ships.filter(([, words]) => !cargo.has(words.join()));
  const alone = ships.length && !carriers.length && ships.every(([, words]) => words.length === hit.size);
  const rows = new Set((carriers.length ? carriers : ships).map(([ship]) => ship));
  const columns = vehicles.map(([vehicle]) => vehicle);
  const wanted = chart.vehicles.filter((vehicle) => picked.includes(vehicle.name));
  return {
    ships: chart.ships.filter((ship) => wanted.every((vehicle) => takes(ship, vehicle)) && (rows.has(ship) || ((!rows.size || alone) && (!columns.length || columns.some((vehicle) => takes(ship, vehicle)))))),
    vehicles: columns.length && !alone ? columns : chart.vehicles,
    missed: words.filter((word) => !hit.has(word)),
    named: rows.size > 0,
  };
}
