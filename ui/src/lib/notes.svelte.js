// Notes on the map: your own, kept in this device's localStorage, beside the org's (lib/board.svelte.js). Sharing one
// hands it to the org for good: it can be deleted there, not taken back.
import { remember, remembered } from './store.svelte.js';
import { board } from './board.svelte.js';
import { placed } from './notes.js';

let own = $state.raw(remembered('myNotes', []));
let sharing = $state(remembered('shareNotes', false));
addEventListener('storage', ({ key }) => {
  if (key === 'myNotes') own = remembered('myNotes', []);
  if (key === 'shareNotes') sharing = remembered('shareNotes', false);
});
const keep = (list) => remember('myNotes', (own = list));

export const notes = {
  /** The org's and yours (`own`), alike. One of yours whose `spot` has no place yet has no `item`. */
  get all() {
    return [...board.of('note'), ...own.map((note) => ({ ...note, kind: 'note', own: true, author: 'Only you' }))];
  },
  /** Whether new notes go to the org: as last chosen. */
  get sharing() {
    return sharing;
  },
  set sharing(on) {
    remember('shareNotes', (sharing = on));
  },
  /** `{ item, note, place, spot }`; true once it's kept. */
  async add({ share = sharing, spot, ...note }) {
    if (share && note.item) return board.post({ kind: 'note', ...note });
    keep([...remembered('myNotes', []), { id: crypto.randomUUID(), at: Date.now(), ...note, ...(!note.item && { spot }) }]);
    return true;
  },
  async share({ id, item, note, place }) {
    if (await board.post({ kind: 'note', item, note, place })) notes.remove({ id, own: true });
  },
  remove: ({ id, own: mine }) => (mine ? keep(remembered('myNotes', []).filter((note) => note.id !== id)) : board.remove(id)),
  may: (note) => note.own || board.mine(note) || board.data.manage,
  /** Puts those on the map that waited for a body's turn, now that it's known. */
  settle(map, starts) {
    if (!own.some(({ spot }) => spot)) return;
    keep(remembered('myNotes', []).map(({ spot, ...note }) => {
      const code = spot && placed(map, spot, starts).code;
      return !spot || code ? { ...note, ...(code && { item: code }) } : { ...note, spot };
    }));
  },
};
