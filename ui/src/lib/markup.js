// Game text markup (global.ini, StarStrings, Game.log contract titles): `<EM1>…</EM1>` … `<EM4>`
// colour a run, `<font …>` is dropped, `~mission(Location|name)` placeholders read as ‹Location›.
// `parts` feeds hud/Rich.svelte; `plain` is for attributes, search and anything drawn as one string.

const TAG = /<(\/?)(EM\d?|font)\b[^>]*>/gi;
const PLACEHOLDER = /~mission\(([^|)]*)[^)]*\)/g;

/** `"a <EM3>b</EM3>"` → `[{ text: 'a ', em: null }, { text: 'b', em: '3' }]` (`em: '0'` for a bare `<EM>`). */
export function parts(text) {
  const out = [];
  let em = null;
  let at = 0;
  const push = (piece) => piece && out.push({ text: piece.replace(PLACEHOLDER, '‹$1›'), em });
  for (const match of String(text ?? '').matchAll(TAG)) {
    push(match[0] && text.slice(at, match.index));
    at = match.index + match[0].length;
    if (/^em/i.test(match[2])) em = match[1] ? null : match[2].slice(2) || '0';
  }
  push(String(text ?? '').slice(at));
  return out;
}

/** The text without markup. */
export const plain = (text) => parts(text).map((part) => part.text).join('');

/**
 * Titles compared without markup, StarStrings' `[100 Rep] [BP]*` notes, case or extra spaces,
 * so a Game.log title matches with or without StarStrings in the game.
 */
export const normal = (text) =>
  plain(text)
    .replace(/\[[^\]]*\]\*?/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
