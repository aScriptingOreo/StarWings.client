// Voice commands: one press of the voice hotkey, one sentence, one command (lib/commands.js). Windows recognizes
// it on this PC (app/src/voice.rs), out of the sentences we give it; the answer is spoken and shown on the overlay.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { held, phrases, report, verdict } from './commands.js';
import { menuNames } from './displays.js';
import { answerRally, goal } from './goal.svelte.js';
import { groundMap } from './ground.svelte.js';
import { jumps } from './route.js';
import { speak } from './say.js';
import { called } from './map.js';
import { plain } from './markup.js';
import { jump } from './missions.svelte.js';
import { app, call, gameActions, gameFrame, inTauri, liveFile, mapFile, pressAction } from './store.svelte.js';

let busy = false;
let last = null; // the command heard, but not clearly: `{ command, at }`
const PATIENCE = 6000; // ms after the press in which someone else's talk or a noise doesn't end the listening

/** `reply`: only says what was done, which can be switched off; the overlay still shows it. */
async function say(text, reply = false) {
  call('say_spot', { text });
  if (reply && app.view.settings.voiceOff?.includes('say.replies')) return;
  speechSynthesis.cancel();
  if (!(await speak(text))) speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { volume: Math.min(1, app.view.settings.voiceVolume ?? 1) }));
}

// The server's other ways to say things (server/data/aliases.json), asked for ahead so a press never waits for it.
let [aliases, asked] = [null, 0];
function readAliases() {
  if (Date.now() - asked < 3_600_000) return;
  asked = Date.now();
  // None yet (signed out, offline): again at the next press.
  liveFile('aliases').then((file) => (file ? (aliases = file) : (asked = 0)), () => (asked = 0));
}

async function known() {
  readAliases();
  const map = groundMap(app.view.dataVersion);
  const places = [...(map?.byId.values() ?? [])].filter(jumps).map((place) => [place.id, plain(called(map, place.id) ?? '')]);
  const [actions, binds] = await Promise.all([gameActions().catch(() => []), mapFile('keybinds').catch(() => null)]);
  return { actions, names: menuNames(binds), places, aliases, off: new Set(app.view.settings.voiceOff) };
}

async function run(command) {
  if (command.tool === 'tab') return (jump.tab = command.tab);
  if (command.tool === 'report') return say(report(app.view.local.hud, command.what));
  if (command.tool === 'stopRoute') return (goal.stop(), say('Route cancelled', true));
  if (command.tool === 'rally') return say(await answerRally());
  if (command.tool === 'route') return (goal.set(command.id, command.name), say(`Route to ${command.name}`, true));
  const no = command.want === null ? null : held(await gameFrame().catch(() => null), command);
  if (no) return say(no);
  const result = await pressAction(command.action, 0).catch(() => 'failed');
  if (result === 'ok') say(command.name, true);
  else say(`The game didn't take ${command.name}`);
}

async function heard() {
  if (busy) return;
  busy = true;
  try {
    const all = phrases(await known());
    const list = [...all.keys()];
    const until = Date.now() + PATIENCE;
    let command, what;
    do {
      const [sentence, sure] = (await invoke('recognize', { phrases: list })) ?? [];
      command = all.get(sentence);
      what = verdict(command, sure, last, Date.now());
    } while (what === 'none' && Date.now() < until);
    last = what === 'again' ? { command, at: Date.now() } : null;
    if (what === 'run') await run(command);
    else say(what === 'again' ? `${command.name}? Say it again` : "I didn't catch that");
  } catch (error) {
    say(String(error));
  } finally {
    busy = false;
  }
}

/** An effect of the main window (App.svelte). */
export function followVoice() {
  if (!inTauri || !app.view) return;
  // Loads the places before the first press.
  groundMap(app.view.dataVersion);
  readAliases();
  const off = listen('voice', heard);
  return () => off.then((stop) => stop());
}
