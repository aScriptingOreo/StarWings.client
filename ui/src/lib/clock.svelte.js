// One 1 Hz clock for everything time-based in the overlay. Each visor strip is its own copy of a
// widget (overlay/Widget.svelte), so per-copy timers drift apart and the strips show different
// lines; reading this one keeps every copy on the same second.
let now = $state(Date.now());
setInterval(() => (now = Date.now()), 1000);

export const clock = {
  get now() {
    return now;
  },
};
