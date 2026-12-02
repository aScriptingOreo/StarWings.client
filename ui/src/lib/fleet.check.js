// node ui/src/lib/fleet.check.js
import assert from 'node:assert/strict';
import { count, enemies, chance, shipsOf, label, groupsOf } from './fleet.js';

const data = { fleets: { a: [['rec', 0.5], ['cut', 0.5]], b: [['cut', 1]] }, ships: { rec: { name: 'Reclaimer' } } };
const mission = {
  waves: [
    { role: 'enemy', slots: [[[0.5, 2, 'a'], [0.5, 1, 'b']], [[1, 3, 'b']]] },
    { role: 'ally', slots: [[[1, 1, 'a']]] },
  ],
};
assert.equal(count(mission.waves[0]), 1.5 + 3);
assert.equal(enemies(mission), 4.5);
assert.equal(enemies({}), null);
// Enemy slot: 0.5 × (1 - 0.5²) = 0.375; ally slot: 0.5. At least one: 1 - 0.625 × 0.5.
assert.equal(chance(data, mission, 'rec'), 1 - 0.625 * 0.5);
assert.equal(chance(data, mission, 'nope'), 0);
assert.deepEqual(shipsOf(data, mission.waves[1]), [['Reclaimer', 0.5], ['cut', 0.5]]);
assert.equal(label('EscortReinforcementsWave01_BP'), 'Escort Reinforcements Wave 1');
assert.equal(label('Wave 2'), 'Wave 2');
const twice = { waves: [{ name: 'Wave1', role: 'enemy', slots: [[[1, 2, 'b']]] }, { name: 'Wave 1', role: 'enemy', slots: [[[1, 1, 'b']]] }] };
assert.deepEqual(groupsOf(data, twice), [{ name: 'Wave 1', role: 'enemy', n: 3, ships: [['cut', 3]] }]);
console.log('fleet ok');
