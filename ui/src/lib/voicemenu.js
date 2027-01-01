// What SETTINGS > VOICE lists: everything voice can be told or says by itself, each with the key that switches it
// off (`settings.voiceOff`). All on unless listed there, so a new button or line is on by itself.
import { actionName } from './displays.js';
import { never, report, spoken } from './commands.js';
import { BODY, EVENTS, spelled } from './speech.js';

// First match wins. By the action's id: the game's own categories are only there once it was read.
const BUTTONS = [
  ['MINING AND SALVAGE', /mining|salvage/],
  ['POWER AND SHIELDS', /power|engineering|cooler|shield/],
  ['WEAPONS AND TARGETING', /weapon|target|missile|countermeasure|select_|holster|ammo/],
  ['DOORS AND LIGHTS', /door|light/],
  ['FLIGHT', /^v_(ifcs|master_mode|toggle_landing|vtol|transform|toggle_quantum|atc)/],
  ['ON FOOT AND SIGNALS', /^(emote|pc_|toggle|visor|mobiglas|thirdperson|notification|ship_recall)/],
  ['OTHER', /./],
];

export function menu({ actions, names }) {
  const buttons = BUTTONS.map(([title]) => ({ title, items: [] }));
  for (const { name } of actions) {
    if (never(name)) continue;
    buttons[BUTTONS.findIndex(([, match]) => match.test(name))].items.push([`press.${name}`, actionName(name, names)]);
  }
  return [
    { title: 'CALLED OUT BY ITSELF', items: [['say.target', 'TARGET CALLS'], ['say.air', 'NO AIR'], ['say.oxygen', 'LOW OXYGEN'], ['say.hunger', 'LOW FOOD'], ['say.thirst', 'LOW WATER'], ['say.health', 'LOW HEALTH'], ['say.hull', 'HULL CRITICAL'], ['say.hydrogen', 'LOW HYDROGEN'], ['say.quantum', 'LOW QUANTUM FUEL'], ['say.down', 'WINGMATE DOWN'], ['say.ready', 'READY CHECK'], ['say.mention', 'SOMEONE CALLS YOU'], ['say.op', 'OPERATION SOON']] },
    { title: 'ANSWERS AND COMMANDS', items: [['say.replies', 'CONFIRM WHAT I ASKED'], ['cmd.tab', 'OPEN A TAB'], ['cmd.route', 'SET AND CANCEL ROUTES'], ['report.status', 'STATUS REPORT'], ['report.damage', 'DAMAGE REPORT'], ['report.weapons', 'WEAPONS CHECK']] },
    ...buttons.filter(({ items }) => items.length),
  ];
}

// Made-up readings, for the previews.
const SHIP = { type: 'Ship', hull: 87, shields: 60, hydrogen: 55, quantum: 42, gunsReady: [4, 4], decoys: 12, noise: 5, annunciators: [] };

/** What Wingman would say for a switch, to hear it beforehand; null when it says nothing. */
export function sample(key, names) {
  const [kind, what] = key.split(/\.(.*)/);
  if (kind === 'press') return spoken(actionName(what, names));
  if (kind === 'report') return report(SHIP, what);
  if (kind === 'cmd') return what === 'route' ? 'Route cancelled.' : null;
  if (what === 'target') return `Target. ${spelled('VT-0417-LA')}`;
  return what === 'replies' ? 'Route set.' : (BODY[what] ?? EVENTS[what]);
}

/** `settings.voiceOff` with `keys` switched on or off. */
export function switched(off = [], keys, on) {
  const set = new Set(off);
  for (const key of keys) on ? set.delete(key) : set.add(key);
  return [...set].sort();
}
