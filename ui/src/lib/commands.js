// What can be asked of StarWing, whoever asks (voice now; an AI and MCP later). A command is `{ tool, … }`;
// `phrases` lists every sentence the recognizer may hear, each with its command. One sentence, one command,
// at most one game action (SDK licence §4).
import { KNOWN, actionName, lamp, risky } from './displays.js';

export const TABS = { me: 'me', org: 'org view', map: 'map', tools: 'tools', database: 'database', fleet: 'fleet', displays: 'displays', radio: 'radio', ops: 'operations', logistics: 'logistics', settings: 'settings' };
const REPORTS = { 'status report': 'status', 'damage report': 'damage', 'weapons check': 'weapons' };
// Misheard, these end a flight or start a fight.
export const never = (action) => risky(action) || /fire(?!mode)|launch_missile/.test(action);
/** Lamps that are one of several states rather than a switch: naming them presses them. */
const PICKS = /^v_(master_mode_set|transform)_/;
export const spoken = (text) => text.toLowerCase().replaceAll('+', ' up').replace(/ -$/, ' down').replaceAll('.', '').replace(/[^a-z0-9' ]+/g, ' ').replace(/ +/g, ' ').trim();

/** The switch in SETTINGS > VOICE that a command hangs on (voicemenu.js). */
const switchOf = ({ tool, what, action }) => (tool === 'press' ? `press.${action}` : tool === 'report' ? `report.${what}` : tool === 'tab' ? 'cmd.tab' : 'cmd.route');

/** `actions`: the game's list (`{ name }`), `names`: its menu names, `places`: `[id, name]`. */
export function phrases({ actions = [], names = null, places = [], off = new Set() }) {
  const all = new Map();
  const add = (phrase, command) => {
    if (!all.has(phrase) && !off.has(switchOf(command))) all.set(phrase, command);
  };
  for (const [tab, name] of Object.entries(TABS)) for (const verb of ['open', 'show']) add(`${verb} ${name}`, { tool: 'tab', tab });
  for (const [phrase, what] of Object.entries(REPORTS)) add(phrase, { tool: 'report', what });
  add('cancel route', { tool: 'stopRoute' });
  for (const phrase of ['answer the rally', 'answer rally']) add(phrase, { tool: 'rally' });
  for (const { name: action } of actions) {
    if (never(action)) continue;
    const name = spoken(actionName(action, names));
    if (!name) continue;
    const press = (want = null) => ({ tool: 'press', action, name, want });
    add(name, press());
    if (!KNOWN.includes(action) || PICKS.test(action)) continue;
    const [on, off] = action === 'v_toggle_landing_system' ? ['down', 'up'] : /door/.test(action) ? (/lock/.test(action) ? ['on', 'off'] : ['open', 'closed']) : ['on', 'off'];
    add(`${name} ${on}`, press(true));
    add(`${name} ${off}`, press(false));
  }
  for (const [id, place] of places) {
    const name = spoken(place);
    if (name) for (const verb of ['navigate to', 'route to']) add(`${verb} ${name}`, { tool: 'route', id, name: place });
  }
  return all;
}

/** Why a press asked for with `on` or `off` shouldn't happen, or null to go ahead. */
export function held(frame, { action, name, want }) {
  if (want === null) return null;
  const lit = lamp(frame, action);
  // A toggle pressed blind could do the opposite of what was asked.
  if (lit === null) return `I can't see the state of ${name}`;
  if (lit === 'missing') return `No ${name} on this ship`;
  if (lit === 'moving') return `${name} is moving`;
  return (lit === 'on') === want ? `${name} already there` : null;
}

// The warning lights' short names, said in full.
const LIGHTS = { PWR: 'power', WPN: 'weapons', THR: 'thrusters', SHLD: 'shields', COOL: 'cooler', QDRV: 'quantum drive', RADR: 'radar', PROX: 'proximity', HIT: 'hit', MISL: 'missile' };
const percent = (label, value) => (value == null ? null : `${label} ${Math.round(value)} percent`);

/** The spoken answer to a report, from your own telemetry. */
export function report(hud, what) {
  if (!hud) return 'No data from the game';
  const ship = hud.type === 'Ship';
  if (what === 'weapons') {
    if (!ship) return "You're not flying";
    return [hud.gunsReady && `${hud.gunsReady[0]} of ${hud.gunsReady[1]} guns ready`, hud.decoys != null && `${hud.decoys} decoys`, hud.noise != null && `${hud.noise} noise`].filter(Boolean).join(', ') || 'No weapon data';
  }
  if (what === 'damage') {
    if (!ship) return percent('Health', hud.health) ?? 'No health data';
    const failing = (hud.annunciators ?? []).filter(([, state]) => state >= 5).map(([label]) => LIGHTS[label] ?? label);
    return [percent('Hull', hud.hull), percent('Shields', hud.shields), failing.length ? `warnings: ${failing.join(', ')}` : 'no warnings'].filter(Boolean).join(', ');
  }
  const said = ship
    ? [percent('Hull', hud.hull), percent('Shields', hud.shields), percent('Hydrogen', hud.hydrogen), percent('Quantum fuel', hud.quantum)]
    : [percent('Health', hud.health), percent('Oxygen', hud.oxygen), percent('Food', hud.hunger), percent('Water', hud.thirst)];
  return said.filter(Boolean).join(', ') || 'No data from the game';
}
