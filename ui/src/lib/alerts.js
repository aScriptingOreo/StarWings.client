// Overlay alerts: which plates the readings call for, and when each one shows (overlay/AlertsWidget.svelte).

/** Gauges with a limit in percent (`settings.alerts`, 0 = off): key -> [label, color, reading]. */
export const GAUGES = {
  health: ['HEALTH', 'var(--red)', (hud) => hud.health ?? hud.crewHealth],
  oxygen: ['OXYGEN', 'var(--red)', (hud) => hud.oxygen],
  hydrogen: ['HYDROGEN FUEL', 'var(--amber)', (hud) => hud.hydrogen],
  quantum: ['QUANTUM FUEL', 'var(--amber)', (hud) => hud.quantum],
  hull: ['HULL', 'var(--red)', (hud) => hud.hull],
};
export const DEFAULTS = { health: 30, oxygen: 25, hydrogen: 20, quantum: 20, hull: 30, down: 1, hostile: 1, blueprint: 1, order: 1 };
export const limitsOf = (settings) => ({ ...DEFAULTS, ...settings?.alerts });

/** How long a plate stays up. */
export const SHOWN = 8000;
/** A gauge has to climb this far over its limit before it can warn again, so one hovering there doesn't nag. */
const REARM = 5;
/** An empty tank warns once it has read 0 this long: a ship powering up or down shows 0 for a moment. */
const EMPTY = 2000;
/** Older wing events (a reconnect replays them) are history, not alerts. */
const FRESH = 30_000;
/** An order says where to go, so it stays up longer. One this old is history: it came in while the link was down. */
const ORDER_SHOWN = 20_000;
const ORDER_FRESH = 300_000;

/**
 * Remembers what has already warned. `look(view, now, { nameOf, wanted, timers, orders })` returns the plates to show now,
 * newest first: `[{ key, text, color, at, tag, stamp }]`. `wanted(title)` names a contract's drops you want.
 * `orders`: the org's map marks, `[{ id, kind, color, text, author, at, where }]`, null until they are read; `where` is
 * the place's name, undefined while the map loads.
 */
export function watcher() {
  const low = new Set();
  const empty = new Map(); // tank -> since when it reads 0
  const seen = new Set();
  let shown = [];
  let contracts = null;
  let known = null; // orders already there or shown
  const raise = (now, key, text, color, more) => (shown = [{ key, text, color, at: now, ...more }, ...shown.filter((one) => one.key !== key)]);

  return function look(view, now, { nameOf = () => null, wanted = () => [], timers = [], orders = null } = {}) {
    const limits = limitsOf(view.settings);
    const hud = view.local.hud ?? {};
    for (const [key, [label, color, read]] of Object.entries(GAUGES)) {
      const value = read(hud);
      if (value !== 0 || !['hydrogen', 'quantum'].includes(key)) empty.delete(key);
      else if (!empty.has(key)) empty.set(key, now);
      if (now - empty.get(key) < EMPTY) continue;
      if (value == null || !limits[key] || value >= limits[key] + REARM) low.delete(key);
      else if (value < limits[key] && !low.has(key)) {
        low.add(key);
        raise(now, key, `${label} ${Math.round(value)}%`, color);
      }
    }
    for (const { memberId, event } of view.wing?.feed ?? []) {
      const id = memberId + event.key;
      if (seen.has(id)) continue;
      seen.add(id);
      if (now - Date.parse(event.at) > FRESH || memberId === view.ownId) continue;
      const who = (nameOf(memberId) ?? 'A wingmate').toUpperCase();
      if (event.kind === 'down' && limits.down) raise(now, id, `${who} IS DOWN`, 'var(--red)');
      if (event.kind === 'ship_lost' && event.who && limits.hostile) raise(now, id, `${who} LOST A SHIP TO ${event.who.toUpperCase()}`, 'var(--red)');
    }
    // The position hotkey: each word replaces the one before.
    const said = view.local.spotSaid;
    if (said && !seen.has(`spot${said.at}`)) {
      seen.add(`spot${said.at}`);
      if (now - said.at < FRESH) raise(now, 'spot', said.text.toUpperCase(), 'var(--cyan)');
    }
    for (const { id, name, ends } of timers) {
      if (now < ends || now - ends > FRESH || seen.has(id)) continue;
      seen.add(id);
      raise(now, id, `${name.toUpperCase()} DONE`, 'var(--green)');
    }
    // Orders already up when the overlay starts (or the org changes) are no news; your own show too: that's how you know it went out.
    if (!orders) known = null;
    known ??= orders && new Set(orders.map(({ id }) => id));
    for (const { id, kind, color, text, author, at, where } of orders ?? []) {
      if (known.has(id) || where === undefined) continue;
      known.add(id);
      if (!limits.order || now - at > ORDER_FRESH) continue;
      const what = `${kind[0]}${kind.slice(1).toLowerCase()}`;
      raise(now, id, `[${author}] ${what}${where ? ` at ${where}` : ''}${text ? `: ${text}` : ''}`, color, { tag: kind, stamp: at, stay: ORDER_SHOWN });
    }
    // Contracts already running when the overlay starts are no news.
    const running = view.local.missions ?? [];
    for (const { id, title } of contracts && limits.blueprint ? running : []) {
      if (contracts.has(id)) continue;
      const drops = wanted(title);
      if (drops.length) raise(now, `bp${id}`, `CAN DROP ${drops.join(', ').toUpperCase()}`, 'var(--cyan)');
    }
    contracts = new Set(running.map((mission) => mission.id));
    return (shown = shown.filter((one) => now - one.at < (one.stay ?? SHOWN)));
  };
}
