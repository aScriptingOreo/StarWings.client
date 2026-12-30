// Operations (OPS): what an org plans, as server/src/operations.ts keeps it. Checked by `node ui/src/lib/ops.check.js`.
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Kinds and their colors; the server takes any short text. */
export const KINDS = {
  COMBAT: 'var(--red)', MINING: 'var(--amber)', SALVAGE: 'var(--amber)', HAULING: 'var(--cyan)', EXPLORATION: 'var(--cyan)', MEDICAL: 'var(--green)', TRAINING: 'var(--green)', OTHER: 'var(--white)',
};
export const colorOf = (kind) => KINDS[kind] ?? 'var(--white)';
export const STATES = { planned: ['PLANNED', 'var(--orange)'], live: ['LIVE', 'var(--green)'], done: ['DONE', 'var(--grey)'], cancelled: ['CANCELLED', 'var(--red)'] };
export const ANSWERS = { going: ['GOING', 'var(--green)'], maybe: ['MAYBE', 'var(--amber)'], out: ['CAN\'T', 'var(--grey)'] };

const ends = (op) => op.starts + (op.minutes ?? 120) * 60_000;
/** Closed, or planned and long past (nobody pressed DONE). */
export const over = (op, now) => op.state === 'done' || op.state === 'cancelled' || (op.state === 'planned' && ends(op) + 6 * HOUR < now);

const midnight = (at) => new Date(at).setHours(0, 0, 0, 0);
/** `TODAY`, `TOMORROW`, else `Sat 3 Jan`, in this PC's time. */
export function day(at, now) {
  const days = Math.round((midnight(at) - midnight(now)) / DAY); // rounded: a day the clocks change is 23 or 25 hours
  return days === 0 ? 'TODAY' : days === 1 ? 'TOMORROW' : days === -1 ? 'YESTERDAY' : new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase();
}
/** Upcoming by day, soonest first, and what is behind, latest first: `{ days: [{ day, ops }], past }`. */
export function agenda(ops, now) {
  const days = [];
  const sorted = [...ops].sort((a, b) => a.starts - b.starts);
  for (const op of sorted.filter((one) => !over(one, now))) {
    const name = op.state === 'live' ? 'NOW' : day(op.starts, now);
    const group = days.find((one) => one.day === name) ?? (days.push({ day: name, ops: [] }), days.at(-1));
    group.ops.push(op);
  }
  days.sort((a, b) => (b.day === 'NOW') - (a.day === 'NOW'));
  return { days, past: sorted.filter((one) => over(one, now)).reverse() };
}
/** `in 2d 3h`, `in 45m`, `started 10m ago`. */
export function countdown(starts, now) {
  const minutes = Math.round(Math.abs(starts - now) / 60_000);
  const [d, h, m] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60];
  const text = d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  return starts > now ? `in ${text}` : `started ${text} ago`;
}

/** Who fills which role: `{ roles: [{ name, slots, people, left }], free, maybe, out, going }`; `free` comes without a role. */
export function seats(op) {
  const going = op.answers.filter((one) => one.answer === 'going');
  const holds = (name) => op.answers.filter((one) => one.role === name && one.answer !== 'out');
  return {
    roles: op.roles.map((role) => ({ ...role, people: holds(role.name), left: Math.max(0, role.slots - holds(role.name).length) })),
    free: going.filter((one) => !one.role), maybe: op.answers.filter((one) => one.answer === 'maybe'), out: op.answers.filter((one) => one.answer === 'out'), going,
  };
}

/** Operations you said you'd come to that start within `ahead` ms and weren't announced yet (`told`: ids with their time). */
export const due = (ops, you, now, told, ahead = 15 * 60_000) =>
  ops.filter((op) => op.state === 'planned' && op.starts > now && op.starts - now <= ahead && !told.includes(`${op.id}@${op.starts}`)
    && op.answers.some((one) => one.id === you && one.answer !== 'out'));

/** What the server is sent for an operation: its own fields, nothing it works out. */
export const plain = ({ title, kind, starts, minutes, place, brief, state, roles, steps }) => ({ title, kind, starts, minutes, place, brief, state, roles, steps });
/** The same again a week on (or as many weeks as it takes to be ahead): open, nothing ticked, nobody asked yet. */
export function again(op, now) {
  const date = new Date(op.starts);
  do date.setDate(date.getDate() + 7);
  while (date.getTime() <= now);
  return { ...plain(op), starts: date.getTime(), state: 'planned', steps: op.steps.map((step) => ({ ...step, done: false })) };
}

const two = (value) => String(value).padStart(2, '0');
/** For `<input type="datetime-local">`, in this PC's time, and back. */
export function toLocal(at) {
  const date = new Date(at);
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}
export const fromLocal = (text) => (text ? new Date(text).getTime() || null : null);

/** The list as it will be once the server took `change` (lib/synced.svelte.js). `me`: your name. */
export function applied(data, change, me) {
  const ops = data.ops;
  if (change.type === 'remove') return { ...data, ops: ops.filter((op) => op.id !== change.id) };
  if (change.type === 'save') {
    const before = ops.find((op) => op.id === change.id);
    const names = change.op.roles.map((role) => role.name);
    const answers = (before?.answers ?? []).map((one) => (one.role && !names.includes(one.role) ? { ...one, role: null } : one));
    const next = { authorId: data.you, author: me, ...before, ...change.op, id: change.id, answers };
    return { ...data, ops: before ? ops.map((op) => (op === before ? next : op)) : [...ops, next] };
  }
  const mine = { role: null, note: null, ...change.answer, id: data.you, name: me };
  return {
    ...data,
    ops: ops.map((op) => (op.id !== change.id ? op : { ...op, answers: [...op.answers.filter((one) => one.id !== data.you), ...(mine.answer ? [mine] : [])] })),
  };
}
