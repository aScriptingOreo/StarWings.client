// node ui/src/lib/radio.check.js
import assert from 'node:assert/strict';
import { BEHIND, DELAY, hotkeyText, newCode, playAt, loudness, readCode, rebound, retryMs, spoken } from './radio.js';

for (let round = 0; round < 200; round++) {
  const code = newCode();
  assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(readCode(` ${code.toLowerCase()} `), code.replace('-', ''));
}
assert.equal(readCode('short'), null);
assert.equal(readCode('not/a/code'), null);

// A steady talker: 40 ms packets line up end to end.
let next = 0;
for (let packet = 0; packet < 50; packet++) {
  const at = playAt(10 + packet * 0.04, next);
  assert.ok(Math.abs(at - (10 + DELAY + packet * 0.04)) < 1e-9);
  next = at + 0.04;
}
// Ran dry: the delay is built up again.
assert.equal(playAt(20, 12), 20 + DELAY);
// Two seconds arriving at once: some are skipped, the rest never plays far behind.
next = 0;
let skipped = 0;
for (let packet = 0; packet < 50; packet++) {
  const at = playAt(30, next);
  if (at === null) skipped++;
  else {
    assert.ok(at <= 30 + BEHIND);
    next = at + 0.04;
  }
}
assert.ok(skipped > 20 && skipped < 45);

assert.deepEqual([0, 1, 2, 9].map(retryMs), [1000, 2000, 4000, 30_000]);
// One combination, one action, frequencies' own keys included.
assert.equal(hotkeyText('Alt+Joy:231D:0200:1:B5:VKB Gladiator EVO'), 'ALT+VKB GLADIATOR EVO BUTTON 5');
assert.equal(hotkeyText('Joy:044F:B10A:2:H1U:T.16000M'), 'T.16000M #2 HAT 1 UP');
assert.deepEqual(['Ctrl+Shift+Y', '', undefined].map(hotkeyText), ['CTRL+SHIFT+Y', '', '']);
const keys = { chat: 'Alt+C', radio: 'V', radioKeys: { a: 'Mouse4' } };
assert.deepEqual(rebound(keys, 'chat', 'mouse4'), { chat: 'mouse4', radio: 'V', radioKeys: {} });
assert.deepEqual(rebound(keys, 'radioKeys', 'V', 'b'), { chat: 'Alt+C', radio: '', radioKeys: { a: 'Mouse4', b: 'V' } });
assert.deepEqual(rebound(keys, 'radioKeys', '', 'a'), { chat: 'Alt+C', radio: 'V', radioKeys: {} });
assert.deepEqual(rebound({ chat: '', radio: 'V' }, 'chat', ''), { chat: '', radio: 'V', radioKeys: {} });
assert.equal(spoken('K7QM3XWP'), 'K7QM-3XWP');

assert.equal(loudness(new Float32Array(480)), 0);
assert.equal(loudness(new Float32Array(480).fill(1)), 1);
assert.ok(Math.abs(loudness(new Float32Array(480).fill(0.001))) < 1e-6);
assert.ok(loudness(new Float32Array(480).fill(0.1)) > 0.6);

console.log('radio ok');
