// No-animations mode (SETTINGS, or the system asking for reduced motion): whatever prints in, wipes, plots
// or flies lands at once, in both windows, and nothing keeps repainting. One switch for all of it: CSS goes by
// the `calm` class (app.css), Svelte's transitions and our plates all run on `Element.animate`, and the few
// timers and frame loops ask `calm()`.
import { mirror } from './store.svelte.js';

const KEY = 'calm';
const system = matchMedia('(prefers-reduced-motion: reduce)');
const asked = () => localStorage.getItem(KEY) === 'true' || (import.meta.env.DEV && new URLSearchParams(location.search).has('calm'));

let on = $state(false);
function apply() {
  on = asked() || system.matches;
  document.documentElement.classList.toggle('calm', on);
}
apply();
system.addEventListener('change', apply);
addEventListener('storage', (event) => event.key === KEY && apply()); // switched in the other window

const animate = Element.prototype.animate;
Element.prototype.animate = function (frames, options) {
  const still = on && { ...(typeof options === 'object' ? options : {}), duration: 0, delay: 0, iterations: 1 };
  return animate.call(this, frames, still || options);
};

export const calm = () => on;
/** `ms`, or none in no-animations mode. */
export const lasting = (ms) => (on ? 0 : ms);
export function setCalm(value) {
  localStorage.setItem(KEY, value);
  apply();
  mirror();
}
