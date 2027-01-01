// node ui/src/lib/voicemenu.check.js
import assert from 'node:assert/strict';
import { menu, sample, switched } from './voicemenu.js';
import { phrases } from './commands.js';

const actions = ['v_lights', 'v_eject', 'v_power_toggle_shields', 'v_weapon_countermeasure_decoy_launch'].map((name) => ({ name }));
const groups = menu({ actions, names: null });
const title = (key) => groups.find(({ items }) => items.some(([one]) => one === key))?.title;
assert.equal(title('press.v_lights'), 'DOORS AND LIGHTS');
assert.equal(title('press.v_power_toggle_shields'), 'POWER AND SHIELDS');
assert.equal(title('press.v_eject'), undefined);
assert.deepEqual(switched(['b'], ['a', 'b'], false), ['a', 'b']);
assert.deepEqual(switched(['a', 'b'], ['a'], true), ['b']);
const all = phrases({ actions, off: new Set(['press.v_lights', 'cmd.tab', 'report.damage']) });
for (const gone of ['lights off', 'open map', 'damage report']) assert.equal(all.has(gone), false, gone);
assert.ok(all.has('status report') && all.has('shields on'));
for (const { items } of groups) for (const [key] of items) assert.ok(key === 'cmd.tab' ? sample(key) === null : sample(key), key);
assert.equal(sample('say.oxygen'), 'Oxygen low.');
console.log('voicemenu ok');
