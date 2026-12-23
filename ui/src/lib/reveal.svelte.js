import { lasting } from './calm.svelte.js';
import { show, more as next } from './move.js';

/**
 * A search that commits on Enter: `run()` shows a short "matching" plate (hud/Scanning.svelte) while
 * `busy`, then bumps `round` and prints the results in (lib/move.js `show`; key the results on
 * `round`). `after` runs as the results land, so applying the query and revealing happen together.
 */
export function revealer(wait = 550) {
  let round = $state(0);
  let busy = $state(false);
  let timer;
  return {
    get round() {
      return round;
    },
    get busy() {
      return busy;
    },
    run(after) {
      busy = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        after?.();
        busy = false;
        show();
        round++;
      }, lasting(wait));
    },
  };
}

/**
 * Waterfall lists: put `<div use:endless={() => (limit += PAGE)}></div>` under a list drawn with
 * `slice(0, limit)`; it calls `more` whenever it scrolls near the bottom of the page (`main`, or the
 * nearest scroller) and keeps calling while it stays in view. Each batch prints in like a page
 * after the rows above it (lib/move.js `more`).
 */
export function endless(node, more) {
  let gone = false;
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      next();
      more();
      // Still in view after the batch landed? Observing again fires once more with the new layout.
      requestAnimationFrame(() => gone || (observer.unobserve(node), observer.observe(node)));
    },
    { root: node.closest('main'), rootMargin: '0px 0px 600px 0px' },
  );
  observer.observe(node);
  return { update: (next) => (more = next), destroy: () => ((gone = true), observer.disconnect()) };
}
