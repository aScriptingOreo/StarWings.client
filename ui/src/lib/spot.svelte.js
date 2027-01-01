// Takes each `/showlocation` (`view.local.spot`, app/src/spot.rs) and tells the Rust side which place it is.
import { app, call, remember, remembered, shareDays } from './store.svelte.js';
import { bodyOf, called, resolve } from './map.js';
import { plain } from './markup.js';
import { groundMap, hasBody, needBody } from './ground.svelte.js';
import { better, codeOf, joined, measure, over, recognise, systemAt } from './spot.js';
import { spotted } from './goal.svelte.js';
import { notes } from './notes.svelte.js';

let shared = $state.raw(remembered('daysShared', {}));
/** How far each body has turned: what this device measured, and what other players did. */
export const starts = () => joined(remembered('days', {}), shared);

let asked = '';
/** Called in an effect by App.svelte: trades measured turns with the server, at the start and after each new one of ours. */
export function followDays() {
  void said;
  if (!app.view?.session) return;
  const own = Object.fromEntries(Object.entries(remembered('days', {})).filter(([, day]) => !day.guess).map(([id, { start, off, at }]) => [id, { start, off, at }]));
  const key = JSON.stringify(own);
  if (key === asked) return;
  asked = key;
  shareDays(own).then((days) => days && remember('daysShared', (shared = days)));
}

let done = 0;
let said = $state('');
/** What became of the last one, for the MAP. */
export const spotSays = () => said;

/** Called in an effect by App.svelte; runs again as the map files it asks for come in. */
export function followSpot() {
  const { spot, presence } = app.view?.local ?? {};
  if (!spot || spot.at === done) return;
  const map = groundMap(app.view.dataVersion);
  if (!map) return;
  const named = resolve(map, presence.placeCode, { jurisdiction: presence.jurisdiction });
  const system = systemAt(map, named, presence.placeCode, spot.point);
  const finish = (text) => {
    done = spot.at;
    said = text;
    call('say_spot', { text: text || 'Position set' });
  };
  if (!system) return finish("Can't tell which star system that is: the game has named no place since StarWing started");
  const body = over(map, system, spot.point);
  const days = starts();
  let near = '';
  if (body) {
    const on = named && !named.radius && bodyOf(map, named) === body;
    if (!hasBody(body.id) && (on || !days[body.id])) return void needBody(body.id);
    const at = on && !named.loose;
    const day = (at && measure(body, named, spot)) || recognise(map, body, spot);
    if (day && better(body, day, days[body.id])) {
      days[body.id] = { ...day, at: spot.at };
      remember('days', { ...remembered('days', {}), [body.id]: days[body.id] });
      notes.settle(map, days);
      // Said, so that whoever is somewhere else notices.
      if (day.guess) near = `Position set near ${plain(called(map, day.guess))}`;
    }
  }
  const code = codeOf(map, system, spot, days);
  if (!code) return finish(`Do this once at any outpost or settlement on ${body.text.name}, on the ground near its middle: StarWing then knows how far ${body.text.name} has turned`);
  finish(near);
  call('set_anchor', { place: code });
  spotted(codeOf(map, system, spot, days, true), spot.at);
}
