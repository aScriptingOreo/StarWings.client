// node ui/src/lib/commands.check.js
import assert from 'node:assert/strict';
import { held, phrases, report, spread, verdict } from './commands.js';

const actions = ['v_lights', 'v_toggle_landing_system', 'v_eject', 'v_toggle_mining_laser_fire', 'v_self_destruct', 'v_engineering_assignment_weapons_increase'].map((name) => ({ name }));
const all = phrases({ actions, places: [['stanton1_lorville', 'Lorville']] });
assert.equal(all.get('lights off').want, false);
assert.equal(all.get('landing gear down').want, true);
assert.equal(all.get('weapons up').want, null);
assert.equal(all.get('route to lorville').id, 'stanton1_lorville');
assert.equal(all.get('open map').tab, 'map');
for (const { action } of all.values()) assert.ok(!/eject|destruct|fire/.test(action ?? ''), action);

// Other ways to say it: only for what can be said anyway, and never in place of a command's own name.
assert.deepEqual(spread('[please] (open|unlock) the door'), ['open the door', 'unlock the door', 'please open the door', 'please unlock the door']);
{
  const aliases = { 'v_lights off': ['kill the lights', 'open map'], v_eject: ['get me out'], 'status report': ['how are we doing'], 'open map': 'no list', nothing: ['staggered', 'open map'] };
  const more = phrases({ actions, aliases });
  assert.deepEqual([more.get('kill the lights'), more.get('how are we doing'), more.get('open map').tab], [more.get('lights off'), more.get('status report'), 'map']);
  assert.equal(more.get('staggered').tool, 'nothing');
  assert.ok(!more.has('get me out') && !more.has('no list'));
  assert.ok(!phrases({ actions, aliases, off: new Set(['press.v_lights']) }).has('kill the lights'));
}

const off = { vehicle: { state: {} } };
assert.match(held(off, all.get('lights off')), /can't see/);
assert.equal(held(off, all.get('lights')), null);
const open = { vehicle: { state: { doors: { open: 1 } } } };
assert.match(held(open, { action: 'v_toggle_all_doors', name: 'doors', want: true }), /already/);
assert.equal(held(open, { action: 'v_toggle_all_doors', name: 'doors', want: false }), null);
assert.equal(report(null, 'status'), 'No data from the game');
assert.equal(report({ type: 'Ship', hull: 87.4, annunciators: [['HIT', 2]] }, 'damage'), 'Hull 87 percent, no warnings');

// Not heard clearly: only the same command again runs it, and soon.
const [lights, dark] = [all.get('lights'), all.get('lights off')];
assert.deepEqual([verdict(lights, true, null, 0), verdict(lights, false, null, 0)], ['run', 'again']);
assert.deepEqual([9000, 20_000].map((now) => verdict(lights, false, { command: lights, at: 0 }, now)), ['run', 'again']);
assert.equal(verdict(dark, false, { command: lights, at: 0 }, 9000), 'again');
assert.deepEqual([verdict(undefined, false, null, 0), verdict({ tool: 'nothing' }, true, null, 0), verdict({ tool: 'tab' }, false, null, 0)], ['none', 'none', 'run']);
console.log('commands ok');
