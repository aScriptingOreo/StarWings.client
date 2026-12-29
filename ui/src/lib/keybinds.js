// TOOLS > KEYBINDS: the player's own rebinds over the game's defaults, and finding an action by words
// or by the key it's on. Checked by `node ui/src/lib/keybinds.check.js`.

/** Input kinds as the page shows them; the game's menu has keyboard and mouse in one column too. */
export const DEVICES = { keys: ['keyboard', 'mouse'], pad: ['gamepad'], stick: ['joystick'] };
const PREFIX = { kb: 'keys', mo: 'keys', gp: 'pad', js: 'stick' };

/**
 * The rebinds in the game's `actionmaps.xml`: `<map>/<action>` -> `{ keys?, pad?, stick? }`, each a list
 * of inputs (`lalt+pgdn`, sticks past the first as `js2:button3`); empty = the player cleared it.
 * It's the game's own regular output, so patterns do; nothing in it is ever run or drawn as markup.
 */
export function rebinds(xml) {
  const out = new Map();
  for (const [, map, actions] of (xml ?? '').matchAll(/<actionmap name="([^"]+)">(.*?)<\/actionmap>/gs)) {
    for (const [, action, body] of actions.matchAll(/<action name="([^"]+)">(.*?)<\/action>/gs)) {
      const own = {};
      for (const [, device, number, input] of body.matchAll(/<rebind [^>]*?input="(kb|mo|gp|js)(\d+)_([^"]*)"/g)) {
        const list = (own[PREFIX[device]] ??= []);
        const key = input.trim().toLowerCase();
        if (key) list.push(device === 'js' && number !== '1' ? `js${number}:${key}` : key);
      }
      if (Object.keys(own).length) out.set(`${map}/${action}`, own);
    }
  }
  return out;
}

/** `xml` with one named element's content changed by `change`; made at the end if missing, dropped once empty. */
function within(xml, tag, name, indent, change) {
  const eol = xml.includes('\r\n') ? '\r\n' : '\n';
  const wrap = (body) => (body.trim() ? `${indent}<${tag} name="${name}">${eol}${body.replace(/^\s*\n|\s+$/g, '')}${eol}${indent}</${tag}>${eol}` : '');
  const old = new RegExp(`[ \\t]*<${tag} name="${name}">(.*?)</${tag}>[ \\t]*(?:\\r?\\n)?`, 's');
  return old.test(xml) ? xml.replace(old, (_, body) => wrap(change(body))) : `${xml.replace(/\s+$/, '')}${eol}${wrap(change(''))}`;
}

/**
 * `actionmaps.xml` with new keyboard / mouse inputs, `{ '<map>/<action>': 'lalt+x' | '' (cleared) | null (the
 * game's default) }`. Everything else in it stays as the game wrote it.
 */
export function rebind(xml, edits) {
  const end = xml.search(/[ \t]*<\/ActionProfiles>/);
  if (end < 0) return xml;
  let body = xml.slice(0, end);
  for (const [id, input] of Object.entries(edits)) {
    const [map, action] = id.split('/');
    if (input && !bindable(input)) continue;
    const line = input === null ? '' : `    <rebind input="kb1_${input || ' '}"/>`; // the game writes mouse buttons as kb1 too
    body = within(body, 'actionmap', map, '  ', (actions) =>
      within(actions, 'action', action, '   ', (binds) => `${binds.replace(/[ \t]*<rebind [^>]*?input="(?:kb|mo)\d+_[^>]*>[ \t]*(?:\r?\n)?/g, '').replace(/\s+$/, '')}\n${line}`.replace(/^\n/, '')));
  }
  body = body.replace(/\r?\n/g, xml.includes('\r\n') ? '\r\n' : '\n');
  return `${body.replace(/\s+$/, '')}${xml.includes('\r\n') ? '\r\n' : '\n'}${xml.slice(end)}`;
}

/** The same binds as a control profile, the kind of file the game's own menu exports and loads. */
export function profile(xml) {
  const [, body = ''] = /<ActionProfiles [^>]*>(.*?)<\/ActionProfiles>/s.exec(xml) ?? [];
  const devices = [...body.matchAll(/<options type="(\w+)" instance="(\d+)"/g)].map(([, type, instance]) => `   <${type} instance="${instance}"/>`);
  return [
    '<ActionMaps version="1" optionsVersion="2" rebindVersion="2" profileName="StarWing">',
    ' <CustomisationUIHeader label="StarWing" description="" image="">',
    '  <devices>', ...devices, '   <mouse instance="1"/>', '  </devices>',
    ' </CustomisationUIHeader>',
  ].join('\n') + `\n${body.replace(/\r/g, '').replace(/^\s*\n|\s+$/g, '')}\n</ActionMaps>\n`;
}

/** The actions whose binding differs between two such files: `[{ id, kind, from, to }]`, null = the default. */
export function changes(before, after) {
  const [was, now] = [rebinds(before), rebinds(after)];
  return [...new Set([...was.keys(), ...now.keys()])].flatMap((id) =>
    Object.keys(DEVICES).flatMap((kind) => {
      const [from, to] = [was.get(id)?.[kind] ?? null, now.get(id)?.[kind] ?? null];
      return String(from) === String(to) && !from === !to ? [] : [{ id, kind, from, to }];
    }));
}

/** What an action is on: `{ inputs, own, usual }` for one kind of device; `usual` is the game's default. */
export function bound(action, own, kind) {
  const usual = [...new Set(DEVICES[kind].map((device) => action[device]).filter(Boolean))];
  const mine = own?.get(action.id)?.[kind];
  return { inputs: mine ?? usual, own: Boolean(mine), usual };
}

const NAMES = {
  lalt: 'L ALT', ralt: 'R ALT', lctrl: 'L CTRL', rctrl: 'R CTRL', lshift: 'L SHIFT', rshift: 'R SHIFT',
  pgup: 'PG UP', pgdn: 'PG DN', lbracket: '[', rbracket: ']', apostrophe: "'", comma: ',', period: '.', minus: '-', equals: '=',
  semicolon: ';', slash: '/', backslash: '\\', tilde: '~', grave: '`', up: '↑', down: '↓', left: '←', right: '→', mwheel_up: 'WHEEL UP', mwheel_down: 'WHEEL DOWN',
  np_add: 'NUM +', np_subtract: 'NUM -', np_multiply: 'NUM *', np_divide: 'NUM /', np_period: 'NUM .', np_enter: 'NUM ENTER',
  maxis_x: 'MOUSE X', maxis_y: 'MOUSE Y', maxis_z: 'WHEEL', shoulderl: 'LB', shoulderr: 'RB', triggerl_btn: 'LT', triggerr_btn: 'RT', triggerl_r_btn: 'LT + RT',
  thumbl: 'L STICK', thumbr: 'R STICK', thumblx: 'L STICK X', thumbly: 'L STICK Y', thumbrx: 'R STICK X', thumbry: 'R STICK Y',
};
/** `lalt+pgdn` as people say it: `L ALT + PG DN`. */
export const keyName = (input) =>
  input.split('+').map((part) => {
    const [, stick, key] = /^(?:js(\d+):)?(.+)$/.exec(part);
    const name = NAMES[key] ?? key.replace(/^np_/, 'num ').replace(/^(mouse|button)(\d)/, '$1 $2').replaceAll('_', ' ').toUpperCase();
    return stick ? `STICK ${stick} ${name}` : name;
  }).join(' + ');

const CODES = {
  AltLeft: 'lalt', AltRight: 'ralt', ControlLeft: 'lctrl', ControlRight: 'rctrl', ShiftLeft: 'lshift', ShiftRight: 'rshift',
  PageUp: 'pgup', PageDown: 'pgdn', BracketLeft: 'lbracket', BracketRight: 'rbracket', Quote: 'apostrophe', Equal: 'equals', Backquote: 'grave',
  NumpadAdd: 'np_add', NumpadSubtract: 'np_subtract', NumpadMultiply: 'np_multiply', NumpadDivide: 'np_divide', NumpadDecimal: 'np_period', NumpadEnter: 'np_enter',
};
export const MODIFIERS = ['lalt', 'ralt', 'lctrl', 'rctrl', 'lshift', 'rshift'];
/** The game's name for a `KeyboardEvent.code`. */
export const keyOf = (code) => CODES[code] ?? code.replace(/^(Key|Digit|Arrow)/, '').replace(/^Numpad/, 'np_').toLowerCase();
const KEY = /^([a-z0-9]|f([1-9]|1[0-2])|np_([0-9]|add|subtract|multiply|divide|period|enter)|mouse[1-5]|mwheel_(up|down)|[lr](alt|ctrl|shift)|[lr]bracket|space|enter|tab|capslock|backspace|insert|delete|home|end|pgup|pgdn|up|down|left|right|apostrophe|comma|period|minus|equals|semicolon|slash|backslash|grave)$/;
/** Whether the game has a name for every key in `input`. */
export const bindable = (input) => input.split('+').every((part) => KEY.test(part));
/** The game's name for a `MouseEvent.button` (0 left, 1 middle, 2 right, then the side buttons). */
export const buttonOf = (button) => `mouse${{ 0: 1, 1: 3, 2: 2 }[button] ?? button + 1}`;

/**
 * The sections with only the actions that match, `{ text, actions: [{ action, bound }] }`: every word in
 * the action's name, description or section, `key` (an input, `lalt+x`) wholly part of what it's on, and with
 * `changed` only those the player rebound.
 */
export function find(sections, own, kind, { words = '', key = '', changed = false } = {}) {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const held = key.split('+').filter(Boolean);
  return sections.flatMap((section) => {
    const actions = section.actions.flatMap((action) => {
      const text = `${action.text.name} ${action.about?.name ?? ''} ${section.text.name}`.toLowerCase();
      if (!wanted.every((word) => text.includes(word))) return [];
      const on = bound(action, own, kind);
      if (changed && !on.own) return [];
      if (held.length && !on.inputs.some((input) => held.every((part) => input.split('+').includes(part)))) return [];
      return [{ action, bound: on }];
    });
    return actions.length ? [{ text: section.text, actions }] : [];
  });
}
