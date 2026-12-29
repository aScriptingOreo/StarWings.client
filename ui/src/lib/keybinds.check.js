// `node ui/src/lib/keybinds.check.js`
import assert from 'node:assert/strict';
import { bindable, bound, buttonOf, changes, find, keyName, keyOf, profile, rebind, rebinds } from './keybinds.js';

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

// Writing: only the keyboard and mouse lines asked for change, in the game's own layout.
const file = `<ActionMaps>
 <ActionProfiles version="1" optionsVersion="2" rebindVersion="2" profileName="default">
  <options type="keyboard" instance="1" Product="K"/>
  <options type="joystick" instance="2"/>
  <modifiers />
  <actionmap name="ship">
   <action name="doors">
    <rebind input="kb1_lalt+pgdn"/>
    <rebind input="js2_button3"/>
   </action>
   <action name="gear">
    <rebind input="kb1_ "/>
   </action>
  </actionmap>
 </ActionProfiles>
</ActionMaps>
`.replaceAll('\n', '\r\n');
assert.equal(rebind(file, {}), file);
assert.equal(rebind(file, { 'ship/doors': 'lalt+pgdn' }).length, file.length);
assert.equal(rebind(file, { 'ship/none': null, 'other/none': null }), file);
assert.equal(rebind(rebind(file, { 'foot/use': 'f' }), { 'foot/use': null }), file);
const edited = rebind(file, { 'ship/doors': 'mouse5', 'ship/gear': null, 'foot/use': 'lctrl+f', 'foot/jump': '', 'foot/bad': 'x"/>' });
assert.ok(!/[^\r]\n/.test(edited));
assert.deepEqual([...rebinds(edited)], [['ship/doors', { stick: ['js2:button3'], keys: ['mouse5'] }], ['foot/use', { keys: ['lctrl+f'] }], ['foot/jump', { keys: [] }]]);
assert.deepEqual(changes(file, edited), [
  { id: 'ship/doors', kind: 'keys', from: ['lalt+pgdn'], to: ['mouse5'] },
  { id: 'ship/gear', kind: 'keys', from: [], to: null },
  { id: 'foot/use', kind: 'keys', from: null, to: ['lctrl+f'] },
  { id: 'foot/jump', kind: 'keys', from: null, to: [] },
]);
assert.deepEqual(rebinds(profile(edited)), rebinds(edited));
assert.match(profile(edited), /^<ActionMaps [^>]*profileName="StarWing">[^]*<joystick instance="2"\/>[^]*<modifiers \/>[^]*<\/actionmap>\n<\/ActionMaps>\n$/);
assert.deepEqual(['lalt+f12', 'capslock', 'metaleft', 'maxis_x', ''].map(bindable), [true, true, false, false, false]);
console.log('ok');
