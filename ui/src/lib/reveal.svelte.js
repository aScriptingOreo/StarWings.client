import { show } from './move.js';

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
      }, wait);
    },
  };
}
