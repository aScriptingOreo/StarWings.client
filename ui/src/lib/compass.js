// The overlay compass's math (overlay/CompassWidget.svelte): a tape of headings and who stands where on it.
// Checked by `node ui/src/lib/compass.check.js`.

export const SPAN = 90; // degrees on the tape

/** `angle` as the turn nearest to `turn`: 359° seen from 361° is 359, 2° is 362. The tape never spins back past north. */
export const near = (angle, turn) => turn + ((((angle - turn) % 360) + 540) % 360) - 180;

/** Ticks every 15° around `turn`, a little past both ends: `[{ at, text }]`. */
export function ticks(turn) {
  const first = Math.ceil((turn - SPAN) / 15);
  return Array.from({ length: Math.floor((turn + SPAN) / 15) - first + 1 }, (_, index) => {
    const at = (first + index) * 15;
    const angle = ((at % 360) + 360) % 360;
    return { at, text: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][angle / 45] ?? String(angle) };
  });
}

/**
 * Puts marks (`{ angle, wide }`: degrees, px; nearest first) on a tape `width` px wide: `on` with their turn `at` and
 * the first `row` their text has room in, and beyond its ends `left` and `right`.
 */
export function lay(marks, turn, width, rows = 3) {
  const out = { on: [], left: [], right: [] };
  for (const mark of marks) {
    const at = near(mark.angle, turn);
    if (Math.abs(at - turn) > SPAN / 2) {
      out[at < turn ? 'left' : 'right'].push(mark);
      continue;
    }
    const x = ((at - turn) / SPAN) * width;
    const free = (row) => out.on.every((other) => other.row !== row || Math.abs(other.x - x) > (other.wide + mark.wide) / 2 + 6);
    const row = Array.from({ length: rows }, (_, index) => index).find(free);
    // No room: its tick alone.
    out.on.push({ ...mark, at, x, row: row ?? null });
  }
  return out;
}
