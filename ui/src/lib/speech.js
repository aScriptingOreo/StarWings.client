// What StarWing says aloud, cut into the clips of a voice pack. A pack of `style` "words" has a clip per word and
// lines are strung together from them; any other has a clip per whole line. Missing a clip: the Windows voice says it all.

/** Your body's warnings (`HEARD` in alerts.js), which only a pack speaks; without one they're tones alone. */
export const BODY = { air: 'Warning. No breathable air.', oxygen: 'Oxygen low.', hunger: 'Food low.', thirst: 'Water low.' };

/** What happens in the wing or to your ship, said by itself: each has its own switch (`say.<key>`). */
export const EVENTS = {
  health: 'Health low.',
  hydrogen: 'Hydrogen fuel low.',
  quantum: 'Quantum fuel low.',
  hull: 'Warning. Hull critical.',
  down: 'Wingmate down.',
  ready: 'Ready check.',
  mention: 'Your wing is calling you.',
  op: 'Operation starting soon.',
};

const UP_TO_19 = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
export const NUMBERS = [...UP_TO_19, ...TENS, 'hundred'];

function number(value) {
  if (value < 20) return [UP_TO_19[value]];
  if (value < 100) return [TENS[Math.floor(value / 10) - 2], ...(value % 10 ? [UP_TO_19[value % 10]] : [])];
  return [UP_TO_19[Math.floor(value / 100) % 10], 'hundred', ...(value % 100 ? number(value % 100) : [])];
}

export const LETTERS = 'alpha bravo charlie delta echo foxtrot golf hotel india juliett kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu'.split(' ');

/** A ship's ID ("DM-3348-UD") read out letter by letter and digit by digit, or null for any other name. */
export function spelled(name) {
  if (!/^[a-z]{2}-\d{4}-[a-z]{2}$/i.test(name)) return null;
  return [...name.toLowerCase().replaceAll('-', '')].map((one) => (one >= 'a' ? LETTERS[one.charCodeAt(0) - 97] : UP_TO_19[one])).join(' ');
}

/** A line as words, with null where a pause goes. */
export function words(text) {
  const parts = text.toLowerCase().replace(/e\.s\.p\.?/g, 'esp').match(/\d+|[\p{L}']+|[.,:]/gu) ?? [];
  const all = parts.flatMap((part) => (/^\d/.test(part) ? number(Number(part)) : /^[.,:]$/.test(part) ? [null] : [part]));
  while (all.length && all.at(-1) === null) all.pop();
  return all;
}

/** The clips that say `text` (null = pause), or null when the pack can't say all of it. */
export function plan(text, { style, clips }) {
  const have = new Set(clips);
  const parts = words(text);
  // A line recorded in one piece sounds better than its words strung together.
  const whole = parts.filter(Boolean).join(' ');
  const wanted = style === 'words' && !have.has(whole) ? parts : [whole];
  return wanted.length && wanted.every((part) => part === null || have.has(part)) ? wanted : null;
}
