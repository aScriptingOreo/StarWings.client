// `node ui/src/lib/keybinds.check.js`
import assert from 'node:assert/strict';
import { bound, buttonOf, find, keyName, keyOf, rebinds } from './keybinds.js';

const own = rebinds(`<ActionMaps><ActionProfiles version="1"><modifiers />
  <actionmap name="ship"><action name="doors"><rebind input="kb1_lalt+pgdn"/><rebind input="js2_button3"/></action>
  <action name="gear"><rebind input="kb1_ "/></action></actionmap>
  <actionmap name="foot"><action name="doors"><rebind defaultInput="1" input="gp1_a"/></action></actionmap></ActionProfiles></ActionMaps>`);
assert.deepEqual(own.get('ship/doors'), { keys: ['lalt+pgdn'], stick: ['js2:button3'] });
assert.deepEqual(own.get('ship/gear'), { keys: [] });
assert.deepEqual(own.get('foot/doors'), { pad: ['a'] });
assert.equal(rebinds(null).size, 0);

const name = (text) => ({ key: '', name: text });
const sections = [
  { text: name('Vehicles - Cockpit'), actions: [{ id: 'ship/doors', text: name('Open Doors'), keyboard: 'k' }, { id: 'ship/gear', text: name('Landing Gear'), about: name('Wheels out'), keyboard: 'n' }] },
  { text: name('On Foot'), actions: [{ id: 'foot/doors', text: name('Use'), keyboard: 'f', mouse: 'mouse1', gamepad: 'x' }] },
];
assert.deepEqual(bound(sections[0].actions[1], own, 'keys'), { inputs: [], own: true, usual: ['n'] });
assert.deepEqual(bound(sections[1].actions[0], own, 'keys'), { inputs: ['f', 'mouse1'], own: false, usual: ['f', 'mouse1'] });
const ids = (query) => find(sections, own, query.kind ?? 'keys', query).flatMap((section) => section.actions.map(({ action }) => action.id));
assert.deepEqual(ids({}), ['ship/doors', 'ship/gear', 'foot/doors']);
assert.deepEqual(ids({ words: 'cockpit wheels' }), ['ship/gear']);
assert.deepEqual(ids({ key: 'pgdn' }), ['ship/doors']);
assert.deepEqual(ids({ key: 'k' }), []); // rebound away from its default
assert.deepEqual(ids({ changed: true }), ['ship/doors', 'ship/gear']);
assert.deepEqual(ids({ kind: 'pad', key: 'a' }), ['foot/doors']);

assert.equal(keyName('lalt+pgdn'), 'L ALT + PG DN');
assert.equal(keyName('js2:button3'), 'STICK 2 BUTTON 3');
assert.equal(keyName('np_7'), 'NUM 7');
assert.deepEqual(['KeyB', 'Digit4', 'Numpad5', 'ArrowUp', 'F4', 'Space', 'AltLeft', 'Minus'].map(keyOf), ['b', '4', 'np_5', 'up', 'f4', 'space', 'lalt', 'minus']);
assert.deepEqual([0, 1, 2, 3, 4].map(buttonOf), ['mouse1', 'mouse3', 'mouse2', 'mouse4', 'mouse5']);
console.log('ok');
