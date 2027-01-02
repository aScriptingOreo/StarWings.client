// GILLY HELPER (pages/Gilly.svelte): gunners fetch contracts, share them with the pilot and abandon their own copy, so
// their cooldown starts sooner; the pilot finishes them, is paid, and splits it. This keeps the run's book, out of what
// wingmates' apps send anyway (contracts held, contracts ended). Checked by `node ui/src/lib/gilly.check.js`.
// A run: `{ pilot, crew: { id: { name, on, paid, part } }, started, stopped, missions: { id: mission }, last, spare }`
// (`paid` = aUEC handed over so far, `part` = their weight in the split, 1 unless the pilot changed it). A mission:
// `{ id, title, by, at, held: { memberId: { at, gone } }, done, failed, crew, pay }`, times in ms.
import { normal } from './markup.js';

const DROPPED = 20_000; // ms a contract may be gone before it counts as dropped: its ending, or a game that reloads, comes later
const PAID = 30_000; // ms between a contract's end and its money, either way round
/** The game's service fee on sending money, paid by the sender on top. */
export const FEE = 0.006;
const FULL = 8; // contracts a wingmate's app sends; past that the oldest goes unsaid

export const begun = (pilot, names, now) => ({
  pilot, crew: Object.fromEntries(Object.entries(names).map(([id, name]) => [id, { name, on: true, paid: 0, part: 1 }])),
  started: now, stopped: null, missions: {}, last: null, spare: null,
});

/** Going on after a stop: the break counts neither as time flown nor as money earned. */
export const resumed = (run, now) => ({ ...run, started: run.started + now - run.stopped, stopped: null, last: null, spare: null });

/** Someone counted in, or out, of completed missions after the fact: `ids`, all of them without. Nobody left in one leaves it to the pilot. */
export function counted(run, id, on, ids = Object.keys(run.missions)) {
  const missions = { ...run.missions };
  for (const key of ids) {
    const mission = missions[key];
    if (!mission.done || mission.failed || mission.crew.includes(id) === on) continue;
    const crew = on ? [...mission.crew, id] : mission.crew.filter((one) => one !== id);
    missions[key] = { ...mission, crew: crew.length ? crew : [run.pilot] };
  }
  return { ...run, missions };
}

/** The run as if `id` had never been added: out of every split, and what only they held is gone. Not for the pilot. */
export function without(run, id) {
  if (id === run.pilot) return run;
  const { [id]: _, ...crew } = run.crew;
  const missions = {};
  for (const [key, mission] of Object.entries(counted(run, id, false).missions)) {
    const { [id]: own, ...held } = mission.held;
    const left = Object.entries(held).sort(([, a], [, b]) => a.at - b.at);
    // One with an amount was paid, whoever held it.
    if (left.length || mission.pay != null) missions[key] = { ...mission, held, by: mission.by === id ? (left[0]?.[0] ?? run.pilot) : mission.by };
  }
  return { ...run, crew, missions };
}

/** Who is flying: the pilot always, and every gunner switched on. */
export const flying = (run) => Object.keys(run.crew).filter((id) => id === run.pilot || run.crew[id].on);

/**
 * The run after a look at the wing: `members` and `feed` as in `view.wing`, `endings` the `[id, failed]` your own
 * log has (the server never sends your own news back to you). The same object when nothing changed.
 */
export function seen(run, { members, feed, endings = [] }, now) {
  if (run.stopped) return run;
  const missions = structuredClone(run.missions);
  for (const id of flying(run)) {
    const member = members.find((one) => one.memberId === id);
    // Out of the game or off the link: that says nothing about their contracts.
    if (!member?.connected || !member.hud || !member.missions) continue;
    for (const { id: key, title, acceptedAt } of member.missions) {
      // Without a time it isn't from their log but only what the game tracks, under another id.
      if (!missions[key] && !acceptedAt) continue;
      const mission = (missions[key] ??= { id: key, title, by: id, at: now, held: {}, done: null, failed: false, crew: [], pay: null });
      const at = Date.parse(acceptedAt ?? '') || now;
      mission.held[id] = { at: mission.held[id]?.at ?? at, gone: null };
      // Whoever took it first brought it.
      mission.by = Object.entries(mission.held).sort(([, a], [, b]) => a.at - b.at)[0][0];
    }
    if (member.missions.length >= FULL) continue;
    for (const mission of Object.values(missions)) {
      const held = mission.held[id];
      if (held && !held.gone && !member.missions.some((one) => one.id === mission.id)) held.gone = now;
    }
  }
  for (const mission of Object.values(missions)) {
    if (mission.done) continue;
    const key = `ended:${mission.id}`;
    const ended = feed.find(({ event, keys = [] }) => event.key === key || keys.includes(key));
    const own = endings.find(([id]) => id === mission.id);
    if (!ended && !own) continue;
    const failed = own ? own[1] : ended.event.text.startsWith('Failed');
    Object.assign(mission, { done: now, failed, crew: failed ? [] : flying(run) });
  }
  const next = { ...run, missions };
  return JSON.stringify(next) === JSON.stringify(run) ? run : next;
}

const unpaid = (run, now) => Object.values(run.missions).filter((one) => one.done && !one.failed && one.pay == null && one.held[run.pilot] && now - one.done <= PAID);
/** The run after a look at the pilot's own `balance`: what came in as a contract ended is its pay; of several at once, an even part each. */
export function earned(run, balance, now) {
  if (run.stopped || !(balance > 0)) return run;
  const gain = run.last == null ? 0 : Math.max(0, balance - run.last);
  const kept = run.spare && now - run.spare.at <= PAID ? run.spare : null;
  const spare = gain ? { sum: gain + (kept?.sum ?? 0), at: now } : kept;
  const due = spare ? unpaid(run, now) : [];
  if (!due.length) return balance === run.last && spare === run.spare ? run : { ...run, last: balance, spare };
  const part = Math.floor(spare.sum / due.length);
  const pays = due.map((one, index) => [one.id, { ...one, pay: index ? part : spare.sum - part * (due.length - 1) }]);
  return { ...run, last: balance, spare: null, missions: { ...run.missions, ...Object.fromEntries(pays) } };
}

/** What became of a mission: `[word, kind]`, `kind` one of done, failed, pilot, gunner, dropped. */
export function stateOf(run, mission, now) {
  if (mission.done) return mission.failed ? ['FAILED', 'failed'] : ['COMPLETED', 'done'];
  const holds = ({ gone } = { gone: 1 }) => !gone || now - gone < DROPPED;
  if (holds(mission.held[run.pilot])) return ['ACCEPTED', 'pilot'];
  return Object.values(mission.held).some(holds) ? ['ACQUIRED', 'gunner'] : ['DROPPED', 'dropped'];
}

/** Gunners who still hold a contract the pilot has too: they can abandon theirs. */
export const spareCopies = (run, mission, now) =>
  stateOf(run, mission, now)[1] === 'pilot' ? flying(run).filter((id) => id !== run.pilot && mission.held[id] && !mission.held[id].gone) : [];

/**
 * Whose turn it is to fetch each mission again, so cooldowns run in parallel: `[{ title, line: [[id, since]] }]`, the newest
 * mission first. Whoever never had it leads (of several, who fetched least), then whose copy went longest ago (`since`, ms).
 * It follows what really happened, in whatever order; who still holds a copy can't take another and isn't in line.
 */
export function turns(run) {
  const titles = new Map();
  const fetched = {};
  for (const mission of Object.values(run.missions).sort((a, b) => b.at - a.at)) {
    const key = normal(mission.title);
    if (!titles.has(key)) titles.set(key, { title: mission.title, had: {} });
    const { had } = titles.get(key);
    fetched[mission.by] = (fetched[mission.by] ?? 0) + 1;
    for (const [id, { gone }] of Object.entries(mission.held)) had[id] = Math.max(had[id] ?? 0, gone ?? mission.done ?? Infinity);
  }
  const gunners = flying(run).filter((id) => id !== run.pilot);
  return [...titles.values()].map(({ title, had }) => ({
    title,
    line: gunners.filter((id) => had[id] !== Infinity).map((id) => [id, had[id] ?? null])
      .sort(([a, one], [b, two]) => (one ?? 0) - (two ?? 0) || (fetched[a] ?? 0) - (fetched[b] ?? 0)),
  }));
}

const partOf = (run, id) => run.crew[id].part ?? 1;
/** Whether everyone has the same part. */
export const even = (run) => new Set(Object.keys(run.crew).map((id) => partOf(run, id))).size < 2;
/** What one person gets of each mission from now on, 0 to 1. */
export const weight = (run, id) => weights(run, flying(run)).find(([one]) => one === id)?.[1] ?? 0;
function weights(run, crew) {
  const all = crew.reduce((sum, id) => sum + partOf(run, id), 0);
  return crew.map((id) => [id, all ? partOf(run, id) / all : 1 / crew.length]);
}
/**
 * Who gets what of one mission, `[[id, sum]]`: by parts, between whoever flew when it was completed. The fee for sending the
 * gunners theirs comes off the top, so the pilot doesn't carry it alone.
 */
export function divided(run, { crew, pay }) {
  const each = weights(run, crew);
  const cost = each.reduce((sum, [id, weight]) => sum + weight * (id === run.pilot ? 1 : 1 + FEE), 0);
  return each.map(([id, weight]) => [id, ((pay ?? 0) * weight) / cost]);
}

/** `{ total, fee (for sending the shares), done, open (completed without an amount), shares: [[id, sum, missions]] }` over the whole run. */
export function split(run) {
  const done = Object.values(run.missions).filter((one) => one.done && !one.failed);
  const shares = new Map(Object.keys(run.crew).map((id) => [id, [0, 0]]));
  for (const mission of done) for (const [id, sum] of divided(run, mission)) {
    const share = shares.get(id);
    share[0] += sum;
    share[1]++;
  }
  return {
    total: done.reduce((sum, one) => sum + (one.pay ?? 0), 0),
    fee: Math.round([...shares].reduce((sum, [id, [one]]) => sum + (id === run.pilot ? 0 : one * FEE), 0)),
    done: done.length,
    open: done.filter((one) => one.pay == null).length,
    shares: [...shares].filter(([id, [, count]]) => count || id === run.pilot || run.crew[id].on).map(([id, [sum, count]]) => [id, Math.floor(sum + 1e-6), count]),
  };
}

const MOST = 200; // letters in a chat line
/** The split as chat lines for the wing, saying how it was made. */
export function told(run) {
  const { total, fee, done, shares } = split(run);
  const money = (sum) => sum.toLocaleString('en-US');
  const lines = [`Gilly run: ${done} ${done === 1 ? 'mission' : 'missions'}, ${money(total)} aUEC, ${even(run) ? 'split equally' : 'split by parts'}${fee ? ` after ${money(fee)} in fees` : ''}.`];
  for (const [id, sum, count] of shares) {
    const why = [!even(run) && `${partOf(run, id)}x`, count < done && `${count} of ${done}`].filter(Boolean).join(', ');
    const part = `${run.crew[id].name.slice(0, 60)} ${money(sum)}${why && ` (${why})`}`;
    const last = lines.at(-1);
    if (last.length + part.length + 2 > MOST) lines.push(part);
    else lines[lines.length - 1] = `${last}${last.endsWith('.') ? ' ' : ', '}${part}`;
  }
  return lines;
}
