// Your aUEC an hour (lib/pay.js), looked at every few seconds. Your balance stays on your own devices.
import { gameFrame, remember, remembered } from './store.svelte.js';
import { counted } from './pay.js';

const KEY = 'pay';
let count = $state.raw(remembered(KEY, null));
// The main window counts, one with ME in it reads along.
addEventListener('storage', ({ key }) => key === KEY && (count = remembered(KEY, null)));

export const pay = {
  get count() {
    return count;
  },
};
const keep = (next) => ((count = next), remember(KEY, next));
export const recount = () => keep(null);

/** For an `$effect` in App.svelte, once per device. */
export function followPay() {
  const look = async () => {
    const frame = await gameFrame().catch(() => null);
    const next = counted(remembered(KEY, null), Number(frame?.actor?.state?.uec_balance ?? 0), Date.now());
    if (next) keep(next);
  };
  look();
  const timer = setInterval(look, 5000);
  return () => clearInterval(timer);
}
