// Takes each `/showlocation` (`view.local.spot`, app/src/spot.rs) and tells the Rust side which place it is.
import { app, call, remember, remembered } from './store.svelte.js';
import { bodyOf, resolve, systemOf } from './map.js';
import { groundMap, needBody } from './ground.svelte.js';
import { better, codeOf, measure, over } from './spot.js';
import { spotted } from './goal.svelte.js';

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
  const system = named?.system ?? systemOf(presence.placeCode);
  const finish = (text) => {
    done = spot.at;
    said = text;
    call('say_spot', { text: text || 'Position set' });
  };
  if (!system) return finish("The game hasn't named your star system yet");
  const body = over(map, system, spot.point);
  const starts = remembered('days', {});
  if (body && named && !named.radius && bodyOf(map, named) === body) {
    if (named.loose) return void needBody(body.id);
    const day = measure(body, named, spot);
    if (day && better(body, day, starts[body.id])) remember('days', (starts[body.id] = { ...day, at: spot.at }) && starts);
  }
  const code = codeOf(map, system, spot, starts);
  if (!code) return finish(`Type it once at a named place on ${body.text.name}: StarWing then knows how far it has turned`);
  finish('');
  call('set_anchor', { place: code });
  spotted(codeOf(map, system, spot, starts, true), spot.at);
}
