// node ui/src/lib/gilly.check.js
import assert from 'node:assert/strict';
import { FEE, begun, counted, divided, earned, even, resumed, seen, spareCopies, split, stateOf, told, turns, weight, without } from './gilly.js';

const T = Date.UTC(2027, 0, 1);
const held = (id, title, at = T) => ({ id, title, acceptedAt: new Date(at).toISOString() });
const who = (memberId, ...missions) => ({ memberId, connected: true, hud: {}, missions });
const ended = (id, word = 'Complete') => ({ memberId: 'p', also: [], event: { key: `ended:${id}`, text: `${word} x` } });
const look = (run, now, members, feed = [], endings = []) => seen(run, { members, feed, endings }, now);
const word = (run, id, now) => stateOf(run, run.missions[id], now)[0];

let run = begun('p', { p: 'Pilot', a: 'Ann', b: 'Bo' }, T);
// Ann fetches one, the pilot takes it, she abandons hers, the pilot completes it.
run = look(run, T, [who('p'), who('a', held('m1', 'One')), who('b')]);
assert.equal(word(run, 'm1', T), 'ACQUIRED');
assert.equal(look(run, T + 500, [who('p'), who('a', held('m1', 'One')), who('b')]), run, 'nothing new');
run = look(run, T + 5000, [who('p', held('m1', 'One', T + 5000)), who('a', held('m1', 'One')), who('b')]);
assert.deepEqual([word(run, 'm1', T + 5000), run.missions.m1.by, spareCopies(run, run.missions.m1, T + 5000)], ['ACCEPTED', 'a', ['a']]);
run = look(run, T + 9000, [who('p', held('m1', 'One', T + 5000)), who('a'), who('b')]);
assert.deepEqual([word(run, 'm1', T + 90_000), spareCopies(run, run.missions.m1, T + 9000)], ['ACCEPTED', []]);
// Off the link or in a loading screen: not dropped.
run = look(run, T + 10_000, [{ ...who('p'), hud: null }, { ...who('a'), connected: false }, who('b')]);
assert.equal(word(run, 'm1', T + 90_000), 'ACCEPTED');
run = earned(run, 1000, T + 99_000);
run = look(run, T + 100_000, [who('p'), who('a'), who('b')], [ended('m1')]);
run = earned(run, 31_000, T + 102_000);
assert.deepEqual([word(run, 'm1', T + 100_000), run.missions.m1.pay, run.missions.m1.crew], ['COMPLETED', 30_000, ['p', 'a', 'b']]);

// Cy joins: no share of the first one. Money that comes before the ending counts; a purchase doesn't.
run = { ...run, crew: { ...run.crew, b: { ...run.crew.b, on: false }, c: { name: 'Cy', on: true, paid: 0, part: 1 } } };
run = look(run, T + 200_000, [who('p', held('m2', 'Two'), held('m3', 'Three')), who('a'), who('c')]);
run = earned(earned(run, 21_000, T + 210_000), 41_001, T + 220_000);
run = look(run, T + 221_000, [who('p'), who('a'), who('c')], [ended('m1'), ended('m2'), ended('m3')]);
run = earned(run, 41_001, T + 222_000);
assert.deepEqual([run.missions.m2.pay, run.missions.m3.pay], [10_001, 10_000], 'two at once: half each, nothing lost');
// The fee for sending gunners theirs comes off the top: same for everyone, and it adds up.
const sums = split(run);
const due = (pay) => pay / (1 + 2 * (1 + FEE));
assert.deepEqual(sums.shares, [['p', Math.floor(due(50_001)), 3], ['a', Math.floor(due(50_001)), 3], ['b', Math.floor(due(30_000)), 1], ['c', Math.floor(due(20_001)), 2]]);
assert.deepEqual([sums.total, sums.fee, sums.done, sums.open], [50_001, 199, 3, 0]);
assert.ok(Math.abs(sums.shares.reduce((sum, [, one]) => sum + one, sums.fee) - sums.total) <= 4);
// Money long after any contract is someone else's.
assert.equal(earned(run, 99_000, T + 400_000).missions, run.missions);

// Your own endings come from your own log; a failed one pays nobody; one that just vanishes was dropped.
run = look(run, T + 500_000, [who('p', held('m4', 'Four'), held('m5', 'Five'), held('m6', 'Six'))], [], [['old', false]]);
run = look(run, T + 510_000, [who('p')], [], [['old', false], ['m4', false], ['m5', true]]);
assert.deepEqual(['m4', 'm5', 'm6'].map((id) => word(run, id, T + 511_000)), ['COMPLETED', 'FAILED', 'ACCEPTED']);
assert.equal(word(run, 'm6', T + 540_000), 'DROPPED');
assert.equal(split(run).open, 1);
// Back in the list after a crash: not dropped after all.
assert.equal(word(look(run, T + 550_000, [who('p', held('m6', 'Six'))]), 'm6', T + 600_000), 'ACCEPTED');
// With eight the rest goes unsaid, so a missing one proves nothing.
const many = Array.from({ length: 9 }, (_, n) => held(`x${n}`, `X${n}`));
let full = look(begun('p', { p: 'Pilot' }, T), T, [who('p', ...many.slice(0, 8))]);
full = look(full, T + 1000, [who('p', ...many.slice(1))]);
assert.equal(word(full, 'x0', T + 90_000), 'ACCEPTED');

assert.equal(look({ ...run, stopped: T }, T, []).stopped, T);
const lines = told({ ...run, crew: Object.fromEntries(Object.entries(run.crew).map(([id, one]) => [id, { ...one, name: one.name.repeat(20) }])) });
assert.ok(lines.length > 1 && lines.every((line) => line.length <= 200), JSON.stringify(lines));
assert.equal(told(run)[0], 'Gilly run: 4 missions, 50,001 aUEC, split equally after 199 in fees. Pilot 16,600, Ann 16,600, Bo 9,960 (1 of 4), Cy 6,640 (3 of 4)');

// Parts: the pilot takes double, in every mission.
const parts = { ...run, crew: { ...run.crew, p: { ...run.crew.p, part: 2 } } };
assert.deepEqual([even(run), even(parts), weight(parts, 'p'), weight(parts, 'b')], [true, false, 0.5, 0]);
const [[, pilots], [, anns]] = divided(parts, run.missions.m1);
assert.ok(Math.abs(pilots - 2 * anns) < 1e-6 && Math.abs(pilots + 2 * anns * (1 + FEE) - 30_000) < 1e-6);
assert.ok(Math.abs(split(parts).shares.reduce((sum, [, one]) => sum + one, split(parts).fee) - 50_001) <= 4, 'nothing made up, nothing lost but fractions');
assert.match(told(parts)[0], /split by parts after 150 in fees\. Pilot 24,925 \(2x\), Ann 12,462 \(1x\)/);
const none = { ...run, crew: Object.fromEntries(Object.entries(run.crew).map(([id, one]) => [id, { ...one, part: 0 }])) };
assert.deepEqual(split(none).shares, split(run).shares, 'nobody has a part: equal');

// Same-titled ones: two endings in one feed line both count, and an abandoned one isn't taken for the one completed.
let twins = look(begun('p', { p: 'Pilot', a: 'Ann' }, T), T, [who('p', held('t1', 'Same'), held('t2', 'Same'), held('t3', 'Same')), who('a')]);
twins = look(twins, T + 1000, [who('p', held('t2', 'Same'), held('t3', 'Same')), who('a')]);
twins = look(twins, T + 60_000, [who('p'), who('a')], [{ ...ended('t2'), keys: ['ended:t3'] }]);
assert.deepEqual(['t1', 't2', 't3'].map((id) => word(twins, id, T + 90_000)), ['DROPPED', 'COMPLETED', 'COMPLETED']);
// What the game tracks without the log knowing it is no contract of its own.
assert.equal(look(twins, T + 91_000, [who('p', { id: 'x', title: 'Same', acceptedAt: null }), who('a')]).missions.x, undefined);

// A break: not flown, and what came in meanwhile is no pay.
const back = resumed({ ...run, started: T, stopped: T + 1000, last: 5 }, T + 9000);
assert.deepEqual([back.started, back.stopped, back.last, back.missions], [T + 8000, null, null, run.missions]);

// Turns: who never had it first, then whose copy went longest ago; a holder isn't in line; the pilot never is.
const crew = (...lists) => ['p', 'a', 'b', 'c'].map((id, n) => who(id, ...(lists[n] ?? [])));
const line = (run) => turns(run)[0].line.map(([id]) => id).join('');
let turn = look(begun('p', { p: 'Pilot', a: 'Ann', b: 'Bo', c: 'Cy' }, T), T, crew([], [held('r1', 'Run')]));
assert.equal(line(turn), 'bc');
turn = look(turn, T + 1000, crew([held('r1', 'Run')], []));
assert.equal(line(turn), 'bca');
// Cy goes before Bo: Bo is simply next.
turn = look(turn, T + 2000, crew([held('r1', 'Run')], [], [], [held('r2', 'Run <EM3>[BP]*</EM3>')]));
turn = look(turn, T + 3000, crew([held('r1', 'Run')]));
assert.deepEqual([turns(turn).length, line(turn)], [1, 'bac'], 'titles match without markup');
assert.equal(line({ ...turn, crew: { ...turn.crew, b: { ...turn.crew.b, on: false } } }), 'ac', 'whoever is out is skipped');
// Corrected afterwards: Cy, added late, counted in everything; then taken out of one again.
const all = counted(run, 'c', true);
assert.deepEqual(['m1', 'm2', 'm3', 'm4', 'm5'].map((id) => all.missions[id].crew.includes('c')), [true, true, true, true, false], 'a failed one pays nobody');
assert.ok(!counted(all, 'c', false, ['m1']).missions.m1.crew.includes('c') && counted(all, 'c', false, ['m1']).missions.m2.crew.includes('c'));
// Ann was a mistake: gone from every split, the money goes to the rest, what only she held is gone, the total stays.
let wrong = look(run, T + 600_000, [who('p'), who('a', held('hers', 'Hers')), who('c')]);
assert.ok(wrong.missions.hers);
const right = without(wrong, 'a');
assert.ok(!right.missions.hers && !JSON.stringify(right.missions).includes('"a"') && right.missions.m1.by === 'p');
assert.deepEqual([split(right).total, split(right).shares.map(([id]) => id)], [50_001, ['p', 'b', 'c']]);
assert.ok(Math.abs(split(right).shares.reduce((sum, [, one]) => sum + one, split(right).fee) - 50_001) <= 4);
assert.equal(look(right, T + 601_000, [who('p'), who('a', held('hers', 'Hers')), who('c')]).missions.hers, undefined, 'and stays out');
assert.equal(without(wrong, 'p'), wrong, 'never the pilot');
// The old pilot flew alone, then handed over and was removed: theirs falls to the new one.
const solo = { ...begun('b', { a: 'Ann', b: 'Bo' }, T), missions: { s: { ...run.missions.m1, held: { a: { at: T, gone: null } }, crew: ['a'] } } };
assert.deepEqual(without(solo, 'a').missions.s.crew, ['b']);
console.log('gilly ok');
