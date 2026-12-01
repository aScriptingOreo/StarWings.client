// How the map prints in (pages/StarMap.svelte, pages/Survey.svelte): wireframes draw first, markers
// blink onto them, then names type out. Each plays once; pass `on: false` for things that merely
// came into view.

/** A marker blinking on: two short flashes, then it stays. */
export function blink(node, { on = true, delay = 0 }) {
  if (!on) return { duration: 0 };
  return { delay, duration: 420, css: (t) => `opacity: ${t > 0 && Math.floor(t * 5) % 2 === 0 ? 1 : t === 1 ? 1 : 0}` };
}

/** A label typing out behind a `_` caret (an SVG or HTML element holding just text). */
export function typing(node, { on = true, delay = 0 }) {
  const text = node.textContent;
  if (!on || !text) return { duration: 0 };
  return {
    delay,
    duration: Math.min(700, text.length * 28),
    css: (t) => `opacity: ${t > 0 ? 1 : 0}`,
    tick: (t) => (node.firstChild.data = t < 1 ? `${text.slice(0, Math.ceil(t * text.length))}_` : text),
  };
}

/** A wireframe plotting itself: every line of the path starts at once. `length` in px of the longest. */
export function plot(node, { on = true, length, duration = 600 }) {
  if (!on) return { duration: 0 };
  const total = length ?? node.getTotalLength();
  return { duration, css: (t) => `stroke-dasharray: ${t * total} ${total}` };
}
