// The PATCH page's data (changes.json, made by server/data/changes.py): one row per change, in words.

export const SECTIONS = { missions: 'MISSIONS', blueprints: 'BLUEPRINTS', ores: 'ORES', vehicles: 'VEHICLES', modules: 'SHIP MODULES' };

/** `sc-alpha-5.0.0.13468618` → `5.0.0`. */
export const version = (build) => build?.match(/\d+\.\d+(\.\d+)?/)?.[0] ?? build;

const show = (value) => (value == null ? 'none' : Array.isArray(value) ? value.join(', ') || 'none' : typeof value === 'number' ? value.toLocaleString('en-US', { maximumFractionDigits: 3 }) : String(value));

/** One changed field: `{ field, more, less }` for lists of names, else `{ field, from, to }`. */
export function change([field, before, after]) {
  const label = field.replace(/\./g, ' ');
  const names = [before, after].every((side) => Array.isArray(side) && side.every((one) => typeof one === 'string'));
  if (names) return { field: label, more: after.filter((one) => !before.includes(one)), less: before.filter((one) => !after.includes(one)) };
  return { field: label, from: show(before), to: show(after) };
}

/** Every change of one section as rows `[{ kind: 'NEW' | 'GONE' | 'CHANGED', name, changes }]`, same names and changes folded (`times`). */
export function rows(section) {
  const all = [
    ...section.changed.map(([name, fields]) => ({ kind: 'CHANGED', name, changes: fields.map(change) })),
    ...section.added.map((name) => ({ kind: 'NEW', name, changes: [] })),
    ...section.removed.map((name) => ({ kind: 'GONE', name, changes: [] })),
  ];
  const seen = new Map();
  for (const row of all) {
    const key = JSON.stringify(row);
    if (seen.has(key)) seen.get(key).times++;
    else seen.set(key, { ...row, times: 1 });
  }
  return [...seen.values()];
}
