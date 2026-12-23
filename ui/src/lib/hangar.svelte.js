// The executive hangar's clock (TOOLS > TIMERS, its overlay widget, its place on the MAP). Your own mark
// lives in localStorage, shared by both windows; the server's comes from /admin.
import { app, liveFile, remember, remembered } from './store.svelte.js';
import { best, OPEN, phase, STALE } from './hangar.js';
import { clock } from './clock.svelte.js';

let mine = $state.raw(remembered('hangarMark', null));
let served = $state.raw(null);
addEventListener('storage', (event) => event.key === 'hangarMark' && (mine = remembered('hangarMark', null)));

let asked = 0;
/** Asks the server for its mark, at most every 10 minutes. */
export function askHangar() {
  if (Date.now() - asked < 600_000) return;
  asked = Date.now();
  liveFile('hangar')
    .then((file) => (served = file ? { opened: Date.parse(file.openedAt), build: file.build } : null))
    .catch(() => {});
}
const put = (mark) => remember('hangarMark', (mine = mark));

export const hangar = {
  get mark() {
    return best([mine, served], app.view.dataBuild);
  },
  /** `phase` of lib/hangar.js right now, plus `rough` (an old mark) and `own`; null when nobody marked it. */
  get now() {
    const mark = this.mark;
    return mark && { ...phase(mark.opened, clock.now), rough: clock.now - mark.opened > STALE, own: mark === mine };
  },
  opened: () => put({ opened: Date.now(), build: app.view.dataBuild }),
  /** The doors just closed: they had been open for their hour. */
  closed: () => put({ opened: Date.now() - OPEN, build: app.view.dataBuild }),
  forget: () => put(null),
};
