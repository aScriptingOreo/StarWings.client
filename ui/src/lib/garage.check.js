// node ui/src/lib/garage.check.js
import assert from 'node:assert/strict';
import { JOBS, base, colorOf, copies, counts, flagOf, fleetYards, hangarShips, jobsOf, merged, nextHow, pooled, strengths, summed, valued, withCopies, withFlag } from './garage.js';
import { owners } from './marks.js';

const game = [
  ['anvl-arrow', 'Anvil Arrow'], ['cnou-nomad', 'C.O. Nomad'], ['c4', 'RSI Constellation Mk IV Andromeda'], ['h1', 'Anvil F7C Hornet Mk I'], ['h2', 'Anvil F7C Hornet Mk II'],
  ['drak-cutter', 'Drake Cutter'], ['crus-starlifter-c2', 'Crusader C2 Hercules Starlifter'], ['anvl-carrack', 'Anvil Carrack'], ['ursa', 'RSI Ursa'], ['drak-caterpillar', 'Drake Caterpillar'],
].map(([id, name]) => ({ id, text: { name } }));
const ids = (data) => hangarShips(typeof data === 'string' ? data : JSON.stringify(data), game).ships.map(({ id }) => id);

// Any JSON that names ships, loaners aside; an old Hornet without a generation is the first.
const json = [{ name: 'Arrow', manufacturer: 'Anvil Aerospace' }, { name: 'Consolidated Outland Nomad' }, { name: 'Constellation Andromeda' }, { name: 'Upgrade - Arrow to Cutter' }, { name: 'Cutter', loaner: true }, { name: 'F7C Hornet' }];
assert.deepEqual(ids(json), ['anvl-arrow', 'cnou-nomad', 'c4', 'h1']);
assert.deepEqual(hangarShips(JSON.stringify(json), game).unknown, ['Upgrade - Arrow to Cutter']);
// FleetYards: the game's code, two of a kind, how it was bought, no wishlist; a fleet's export names its owners.
const yard = [
  { name: 'Arrow', slug: 'arrow', shipCode: 'anvl_arrow', wanted: false, boughtVia: 'pledge_store', username: 'a' },
  { name: 'Arrow', slug: 'arrow', shipCode: 'anvl_arrow', wanted: false, boughtVia: 'ingame', username: 'b' },
  { name: 'Cutter', slug: 'cutter', shipCode: 'drak_cutter', wanted: true },
];
assert.deepEqual(hangarShips(JSON.stringify(yard), game), { ships: [{ id: 'anvl-arrow', how: 'pledge' }, { id: 'anvl-arrow', how: 'auec' }], unknown: [], owners: ['a', 'b'] });
// Hangar XPLORer's JSON and CSV, the Hangar Extension's nested maker; paints and store names are the ship.
assert.deepEqual(ids([{ ship_code: 'CRUS_C2_Hercules', ship_name: 'C2 Hercules', name: 'C2 Hercules Starlifter', lti: true, pledge_name: 'Standalone Ship' }]), ['crus-starlifter-c2']);
assert.deepEqual(ids('Manufacturer, Ship, Lti\n"Drake","Cutter",true\n"Drake","Cutter",false\n"Anvil","F7C Hornet Mk II",true'), ['drak-cutter', 'drak-cutter', 'h2']);
assert.deepEqual(ids([{ manufacturer: { code: 'ANVL', name: 'Anvil' }, code: 'ANVL_Carrack', matrix: 'Carrack w/C8X', name: 'Carrack', includedShips: ['Ursa'] }, { matrix: 'Ursa', name: 'Ursa', includedWith: 'Carrack w/C8X' }]), ['anvl-carrack', 'ursa']);
assert.deepEqual(ids([{ name: 'Caterpillar 2949 Best in Show' }, { name: 'Caterpillar Best In Show Edition 2949' }]), ['drak-caterpillar', 'drak-caterpillar']);
assert.deepEqual(ids(''), []);
assert.deepEqual(ids({ ships: [{ name: 'Arrow' }] }), ['anvl-arrow']);

// Two of a kind, and importing twice adds nothing.
const two = withCopies({ x: 'pledge' }, 'a', ['pledge', 'auec']);
assert.deepEqual(two, { x: 'pledge', a: 'pledge', 'a--2': 'auec' });
assert.deepEqual(copies(two, 'a'), ['pledge', 'auec']);
assert.deepEqual(withCopies(two, 'a', ['auec']), { x: 'pledge', a: 'auec' });
assert.equal(base('a--12'), 'a');
assert.deepEqual([...counts(two)], [['x', 1], ['a', 2]]);
const file = hangarShips(JSON.stringify(yard), game).ships;
const once = merged({ 'anvl-arrow': 'auec' }, file);
assert.deepEqual(once, { fleet: { 'anvl-arrow': 'auec', 'anvl-arrow--2': 'pledge' }, added: 1 });
assert.equal(merged(once.fleet, file).added, 0);
assert.deepEqual(owners({ you: '1', members: [{ discordId: '2', name: 'Rook', vehicles: two }] }, 'vehicles').a, [{ id: '2', name: 'Rook', how: 'pledge', count: 2, you: false }]);

// What goes out comes back in.
const mine = { 'anvl-arrow': 'pledge', 'anvl-arrow--2': 'auec', 'crus-starlifter-c2': 'pledge' };
const out = fleetYards(mine, game);
assert.equal(JSON.parse(out)[2].name, 'C2 Hercules');
assert.deepEqual(merged({}, hangarShips(out, game).ships).fleet, mine);

// Strength: a stock Gladius is one, ships without numbers are told apart, a role can mean several jobs.
const gun = { type: 'WeaponGun', stats: { rate: 60, dmg: { phys: 100 } } };
const ship = (id, hull, guns, role) => ({ id, hull, crew: 2, role: { name: role }, text: { name: id }, ports: Array.from({ length: guns }, (_, at) => ({ n: `g${at}`, d: 'gun' })) });
const list = [ship('aegs-gladius', 100, 1, 'Light Fighter'), ship('big', 200, 2, 'Medium Freight / Gun Ship'), { id: 'paper', text: { name: 'Paper' }, role: { name: 'Light Mining' } }];
const power = strengths(list, { gun });
assert.equal(power('aegs-gladius').power, 1);
assert.equal(power('big').power, 2);
assert.equal(power('paper'), null);
assert.deepEqual(jobsOf(list[1]), ['GUNSHIPS', 'CARGO']);
const sum = summed({ big: 'pledge', 'big--2': 'auec', paper: 'pledge', gone: 'pledge' }, new Map(list.map((one) => [one.id, one])), power);
assert.deepEqual([sum.ships, sum.unknown, sum.power, sum.dps, sum.crew, sum.jobs], [3, 1, 4, 400, 4, { GUNSHIPS: 2, CARGO: 2, MINING: 1 }]);
// The flagship: one, kept through other changes, gone with its last ship, never counted.
const flagged = withFlag(withFlag(two, 'x'), 'a');
assert.deepEqual([flagOf(flagged), flagOf(two), flagOf(withFlag(flagged, null)), flagOf(withCopies(flagged, 'x', [])), flagOf(withCopies(flagged, 'a', []))], ['a', null, null, 'a', null]);
assert.deepEqual([[...counts(flagged)], copies(flagged, 'a')], [[...counts(two)], copies(two, 'a')]);
assert.deepEqual([colorOf(list[1]), colorOf({}), new Set(JOBS.map(([, , color]) => color)).size], [JOBS[2][2], '#a39a8c', JOBS.length]);
assert.deepEqual([{}, { a: 'pledge' }, { a: 'auec' }, { a: 'pledge', 'a--2': 'auec' }].map((fleet) => nextHow(fleet, 'a')), ['pledge', 'auec', 'pledge', 'pledge']);
// Pledges count in dollars, ships bought in game in aUEC, never both; pooling keeps how each was got.
const owned = { a: 'pledge', 'a--2': 'auec', b: 'auec', c: 'pledge', 'a--flag': 'pledge', gone: 'pledge' };
const [known, price] = [new Set(['a', 'b', 'c']), (id) => ({ a: 10, b: 5 })[id]];
assert.deepEqual([valued(owned, 'pledge', price, known), valued(owned, 'auec', price, known)], [{ total: 10, unsold: 1 }, { total: 15, unsold: 0 }]);
const pool = pooled([owned, { a: 'auec' }]);
assert.deepEqual([copies(pool, 'a'), valued(pool, 'auec', price, known).total], [['pledge', 'auec', 'auec'], 25]);
console.log('garage ok');
