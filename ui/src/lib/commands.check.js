// node ui/src/lib/commands.check.js
import assert from 'node:assert/strict';
import { held, phrases, report } from './commands.js';

const actions = ['v_lights', 'v_toggle_landing_system', 'v_eject', 'v_toggle_mining_laser_fire', 'v_self_destruct', 'v_engineering_assignment_weapons_increase'].map((name) => ({ name }));
const all = phrases({ actions, places: [['stanton1_lorville', 'Lorville']] });
assert.equal(all.get('lights off').want, false);
assert.equal(all.get('landing gear down').want, true);
assert.equal(all.get('weapons up').want, null);
assert.equal(all.get('route to lorville').id, 'stanton1_lorville');
assert.equal(all.get('open map').tab, 'map');
for (const { action } of all.values()) assert.ok(!/eject|destruct|fire/.test(action ?? ''), action);

const off = { vehicle: { state: {} } };
assert.match(held(off, all.get('lights off')), /can't see/);
assert.equal(held(off, all.get('lights')), null);
const open = { vehicle: { state: { doors: { open: 1 } } } };
assert.match(held(open, { action: 'v_toggle_all_doors', name: 'doors', want: true }), /already/);
assert.equal(held(open, { action: 'v_toggle_all_doors', name: 'doors', want: false }), null);
assert.equal(report(null, 'status'), 'No data from the game');
assert.equal(report({ type: 'Ship', hull: 87.4, annunciators: [['HIT', 2]] }, 'damage'), 'Hull 87 percent, no warnings');
console.log('commands ok');
