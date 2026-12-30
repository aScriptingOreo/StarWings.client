// One 1 Hz clock for everything time-based in the overlay, so all of it changes on the same second.
let now = $state(Date.now());
setInterval(() => (now = Date.now()), 1000);

export const clock = {
  get now() {
    return now;
  },
};
