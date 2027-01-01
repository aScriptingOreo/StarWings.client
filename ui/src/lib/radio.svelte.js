// Radio: push-to-talk voice next to Discord, on frequencies whose people share a code (server/src/radio.ts).
// Runs in the main window, hidden or not: microphone → Opus (WebCodecs) → one WebSocket per frequency →
// decoded and played a moment later. The overlay only hears who is on air (`air`), over a BroadcastChannel.
// The microphone is open only while a talk key is down, and Rust records it (app/src/mic.rs says why).
// Never call `getUserMedia` for talking: Chromium puts Windows and headsets in call mode with it.
import { untrack } from 'svelte';
import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { lately } from './marks.js';
import { app, call, inTauri, orgRadio, remember, remembered, setHotkey, told } from './store.svelte.js';
import { LONGEST_MS, TAIL_MS, loudness, playAt, readCode, retryMs } from './radio.js';

export const MOST = 4;
const OPUS = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 1 };
const PING_MS = 25_000;

/** What the web view must be able to do; WebKitGTK (Linux) lacks some of it. */
export const supported = 'AudioEncoder' in window && 'AudioDecoder' in window;

/**
 * `channels`: `[{ id, name, code, volume, on }]`, `talk`: the id your key talks on, `muted`: names you don't
 * want to hear here (they're in your Discord channel, say), `levels`: name → how loud you hear them (1 = as sent, 2 at most), `input` / `output`: device ids, '' = the system's,
 * `tones`: the key's own sounds, `denoise`: noise taken off your microphone, `wings`: wing id → `{ volume, on }` for the frequency your wing was given.
 */
const saved = $state({ channels: [], talk: null, muted: [], levels: {}, input: '', output: '', tones: true, denoise: true, wings: {}, ...remembered('radio', {}) });
const save = () => remember('radio', $state.snapshot(saved));
/** Channel id → `{ state: 'tuning' | 'on' | 'lost', why, you, members: [{ slot, name }], talking: [slot] }`. */
const links = $state({});
let mic = $state(''); // why you couldn't talk last time
let sending = $state(null); // the id of the frequency you're on air on
let heard = $state(null); // how loud the microphone being tried is
let refused = $state(false); // key down, but nobody would hear it

/** Who is on air, in both windows: `{ out: name | null, refused, in: [{ name, who: [names] }] }`. */
let air = $state.raw({ out: null, refused: false, in: [] });
const wire = new BroadcastChannel('starwing-radio');
const overlay = location.hash === '#overlay';
wire.onmessage = ({ data }) => {
  if (overlay && data) air = data;
  else if (!overlay && !data) wire.postMessage($state.snapshot(air)); // the overlay just opened
};
if (overlay) wire.postMessage(null);

/** The org's wing frequencies (`orgRadio`), and the org they belong to. */
let wings = $state.raw({ org: null, data: null, error: '' });
const activeOrg = () => (app.view?.session && app.view.activeOrg?.orgId) || null;
async function readWings(change = null) {
  const org = activeOrg();
  if (!org) return void (wings = { org, data: null, error: '' });
  try {
    const data = await orgRadio(change);
    if (activeOrg() === org) wings = { org, data, error: '' };
  } catch (error) {
    // Out of reach for a moment: keep what we had, the frequency still works.
    if (activeOrg() === org) wings = { org, data: wings.org === org ? wings.data : null, error: change ? told(error?.message ?? error) : '' };
  }
}
const again = lately(readWings, 500);
/** In App.svelte's `$effect`: reads them again when your org or wing changes, or the server says something did. */
let followed = null;
export function followWings() {
  // Effects run on every new view: only a change counts.
  const now = `${activeOrg()} ${app.view?.activeOrg?.wingId} ${app.view?.wing?.board}`;
  if (now === followed) return;
  followed = now;
  again();
}

/** Every frequency you have, your wing's first. Two links to one code would throw each other off, so it shows once. */
const channels = $derived.by(() => {
  const data = wings.org === activeOrg() ? wings.data : null;
  const own = data?.wings.find((wing) => wing.id === data.wing && wing.code);
  if (!own) return saved.channels;
  return [{ volume: 1, on: true, ...saved.wings[own.id], id: own.id, name: own.name, code: own.code, wing: true }, ...saved.channels.filter((one) => readCode(one.code) !== own.code)];
});
const find = (id) => channels.find((one) => one.id === id);

export const radio = {
  get channels() {
    return channels;
  },
  get full() {
    return saved.channels.length >= MOST;
  },
  /** `{ manage, wings }` for ops and up, to give wings a frequency. */
  get org() {
    return wings.org === activeOrg() && wings.data?.manage ? wings.data : null;
  },
  get orgError() {
    return wings.error;
  },
  give: (wingId, code) => readWings({ wingId, code }),
  get talk() {
    return target()?.id ?? null;
  },
  get muted() {
    return saved.muted;
  },
  get input() {
    return saved.input;
  },
  get output() {
    return saved.output;
  },
  get links() {
    return links;
  },
  get mic() {
    return mic;
  },
  get sending() {
    return sending;
  },
  get air() {
    return air;
  },
  /** Adds a frequency and tunes in; false when the code can't be one, or it's already there. */
  add(name, code) {
    const plain = readCode(code);
    if (!plain || saved.channels.length >= MOST || channels.some((one) => readCode(one.code) === plain)) return false;
    saved.channels.push({ id: crypto.randomUUID(), name: name.trim() || `Frequency ${saved.channels.length + 1}`, code: code.trim().toUpperCase(), volume: 1, on: true });
    save();
    return true;
  },
  drop(id) {
    saved.channels = saved.channels.filter((one) => one.id !== id);
    if (app.view.settings.hotkeys.radioKeys?.[id]) setHotkey('radioKeys', '', id);
    save();
  },
  set(id, patch) {
    const own = saved.channels.find((one) => one.id === id);
    if (own) Object.assign(own, patch);
    else saved.wings[id] = { ...saved.wings[id], ...patch };
    if (engine.links.has(id) && 'volume' in patch) engine.links.get(id).gain.gain.value = patch.volume;
    save();
  },
  talkOn(id) {
    saved.talk = id;
    save();
  },
  mute(name) {
    saved.muted = saved.muted.includes(name) ? saved.muted.filter((one) => one !== name) : [...saved.muted, name];
    save();
  },
  level: (name) => saved.levels[name] ?? 1,
  setLevel(name, level) {
    if (level === 1) delete saved.levels[name];
    else saved.levels[name] = level;
    for (const [id, link] of engine.links)
      for (const one of links[id].members) if (one.name === name && link.voices.has(one.slot)) link.voices.get(one.slot).gain.gain.value = level;
    save();
  },
  /** Two notes on the speakers chosen, to hear that they're the right ones. */
  tryOutput: () => chime(true),
  /** 0 to 1 while you try your microphone, else null: nothing is sent, so it works without a frequency. */
  get heard() {
    return heard;
  },
  tryInput,
  get tones() {
    return saved.tones;
  },
  setTones(on) {
    saved.tones = on;
    save();
  },
  get denoise() {
    return saved.denoise;
  },
  setDenoise(on) {
    saved.denoise = on;
    save();
  },
  setInput(id) {
    saved.input = id;
    save();
  },
  setOutput(id) {
    saved.output = id;
    save();
    setSink();
  },
  key,
};

/** Your key talks here: the one you picked, or the first that is on. */
function target() {
  const on = channels.filter((one) => one.on);
  return on.find((one) => one.id === saved.talk) ?? on[0];
}

/** What DISPLAYS shows of the radio in every window and on other devices, without the codes. */
const summary = $derived({
  out: air.out,
  refused: air.refused,
  channels: channels.map(({ id, name, on }) => {
    const link = links[id];
    return { id, name, on, state: on ? (link?.state ?? 'tuning') : 'off', people: (link?.members ?? []).map((one) => ({ name: one.name, talking: link.talking.includes(one.slot), muted: saved.muted.includes(one.name) })) };
  }),
});
let shared = '';
/** In App.svelte's `$effect`, main window only: hands `summary` to Rust when it changed. */
export function shareRadio() {
  const now = JSON.stringify(summary);
  if (now === shared) return;
  shared = now;
  call('share_radio', { radio: JSON.parse(now) });
}

/** Audio objects and sockets, which Svelte has no business watching. */
const engine = { context: null, links: new Map(), air: null, turn: 0 };

/** Runs in App.svelte's `$effect`: keeps the open sockets in line with the frequencies that are on. */
export function followRadio() {
  if (!supported) return;
  const wanted = new Map(app.view?.session ? channels.filter((one) => one.on).map((one) => [one.id, readCode(one.code)]) : []);
  untrack(() => follow(wanted));
}

function follow(wanted) {
  // A wing keeps its id when it gets another code.
  for (const [id, link] of engine.links) if (wanted.get(id) !== link.code) untune(id);
  for (const [id, code] of wanted) if (!engine.links.has(id)) tune(id, code);
}

export function context() {
  if (!engine.context) {
    engine.context = new AudioContext({ sampleRate: OPUS.sampleRate, latencyHint: 'interactive' });
    setSink();
  }
  if (engine.context.state === 'suspended') engine.context.resume();
  return engine.context;
}

/** A device that's gone, or a web view that can't pick one: the system's default plays. */
function setSink() {
  engine.context?.setSinkId?.(saved.output).catch(() => {});
}

// ---- Frequencies ----

function tune(id, code) {
  const gain = new GainNode(context(), { gain: find(id).volume });
  gain.connect(engine.context.destination);
  const link = { code, gain, voices: new Map(), socket: null, tries: 0, timer: 0, ping: 0, waiting: false };
  engine.links.set(id, link);
  links[id] = { state: 'tuning', why: null, you: null, members: [], talking: [] };
  connect(id, link);
}

function untune(id) {
  const link = engine.links.get(id);
  engine.links.delete(id);
  delete links[id];
  clearTimeout(link.timer);
  hangUp(link);
  link.gain.disconnect();
  report();
}

function hangUp(link) {
  clearInterval(link.ping);
  for (const voice of link.voices.values()) silence(voice);
  link.voices.clear();
  if (link.socket) {
    link.socket.onclose = null;
    link.socket.close();
    if (engine.air?.socket === link.socket) stop();
  }
  link.socket = null;
}

async function connect(id, link) {
  const alive = () => engine.links.get(id) === link;
  const lost = (why, again = true) => {
    if (!alive()) return;
    hangUp(link);
    Object.assign(links[id], { state: 'lost', why, members: [], talking: [] });
    if (again) link.timer = setTimeout(() => connect(id, link), retryMs(link.tries++));
    report();
  };
  // `?people` in the preview: others on every frequency, one of them talking.
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('people')) {
    members(id, link, { type: 'members', you: 0, members: ['Tester', 'Kestrel', 'Vex', 'Marlowe', 'Hammerhead Actual', 'Juno', 'Rook', 'Sable'].map((name, slot) => ({ slot, name })) });
    links[id].talking = [2];
    return;
  }
  let socket;
  try {
    const url = await address(link.code);
    if (!alive()) return;
    socket = new WebSocket(url);
  } catch (error) {
    return lost(told(error?.message ?? error));
  }
  link.socket = socket;
  link.waiting = false;
  socket.binaryType = 'arraybuffer';
  socket.onmessage = ({ data }) => {
    if (data === 'pong') link.waiting = false;
    else if (typeof data === 'string') members(id, link, JSON.parse(data));
    else hear(id, link, new Uint8Array(data));
  };
  // 4000: your account tuned in on another PC; going back and forth would help neither.
  socket.onclose = ({ code }) => (code === 4000 ? lost('Your account tuned in somewhere else.', false) : lost('Link lost, trying again.'));
  // Answered without waking the server, and the only way to notice a dead link before you need it.
  link.ping = setInterval(() => {
    if (link.waiting) return lost('Link lost, trying again.');
    if (socket.readyState === WebSocket.OPEN) {
      link.waiting = true;
      socket.send('ping');
    }
  }, PING_MS);
}

function members(id, link, message) {
  if (message.type !== 'members') return;
  link.tries = 0;
  const known = links[id].members;
  Object.assign(links[id], { state: 'on', why: null, you: message.you, members: message.members });
  // A slot goes to the next person who joins: whoever left (or was replaced) takes their voice along.
  for (const { slot, name } of known) {
    if (message.members.some((one) => one.slot === slot && one.name === name)) continue;
    if (link.voices.has(slot)) silence(link.voices.get(slot));
    link.voices.delete(slot);
    quiet(id, slot);
  }
  report();
}

const quiet = (id, slot) => (links[id].talking = links[id].talking.filter((one) => one !== slot));

// ---- Hearing ----

function silence(voice) {
  if (voice.decoder.state !== 'closed') voice.decoder.close();
  voice.gain.disconnect();
}

function hear(id, link, packet) {
  const slot = packet[0];
  const name = links[id].members.find((one) => one.slot === slot)?.name;
  if (name === undefined) return;
  if (packet.length === 1 || saved.muted.includes(name)) {
    if (links[id].talking.includes(slot)) {
      quiet(id, slot);
      report();
    }
    return;
  }
  if (!links[id].talking.includes(slot)) {
    links[id].talking.push(slot);
    report();
  }
  let voice = link.voices.get(slot);
  if (!voice || voice.decoder.state === 'closed') {
    voice?.gain.disconnect();
    // Quiet microphones up, loud ones down, each on its own; then as loud as you want that person.
    const even = new DynamicsCompressorNode(engine.context, { threshold: -30, knee: 20, ratio: 4, attack: 0.005, release: 0.2 });
    voice = { next: 0, at: 0, even, gain: new GainNode(engine.context, { gain: radio.level(name) }) };
    even.connect(voice.gain).connect(link.gain);
    voice.decoder = new AudioDecoder({ output: (sound) => play(link, voice, sound), error: () => {} }); // closes itself; the next packet starts a new one
    voice.decoder.configure(OPUS);
    link.voices.set(slot, voice);
  }
  voice.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: (voice.at += 40_000), data: packet.subarray(1) }));
}

function play(link, voice, sound) {
  const now = engine.context.currentTime;
  const at = playAt(now, voice.next);
  if (at !== null) {
    const buffer = engine.context.createBuffer(1, sound.numberOfFrames, sound.sampleRate);
    sound.copyTo(buffer.getChannelData(0), { planeIndex: 0, format: 'f32-planar' });
    const source = new AudioBufferSourceNode(engine.context, { buffer });
    source.connect(voice.even);
    source.start(at);
    voice.next = at + buffer.duration;
  }
  sound.close();
}

/** A short tone in your own ear: up when you're on air, down when you're off, low twice when nobody hears you. */
const tone = (from, to) => saved.tones && beep(from, to);

/** Someone called you in chat (lib/mentions.svelte.js): two rising notes. */
export function chime(always = false) {
  beep(880, 880, 0.14, 0, 'sine', always);
  beep(1320, 1320, 0.14, 0.13, 'sine', always);
}

/** Anyone else's line in chat: one soft note. */
export const tick = () => beep(660, 660, 0.05);

/** A new target for your wing: two short notes and a high one. */
export function locked() {
  beep(1175, 1175, 0.12, 0, 'triangle');
  beep(1175, 1175, 0.12, 0.09, 'triangle');
  beep(1760, 1760, 0.16, 0.2, 'triangle');
}

let until = 0; // when the last warning ends, on the audio clock
/** A warning about your body (`HEARD` in lib/alerts.js): two notes, one warning after the other; for `air` a siren, at once. */
export function warn(key) {
  const now = context().currentTime;
  if (key === 'air') {
    for (let note = 0; note < 8; note++) beep(note % 2 ? 620 : 930, note % 2 ? 620 : 930, 0.3, note * 0.15, 'square');
    return;
  }
  const after = Math.max(0, until - now);
  beep(740, 740, 0.14, after);
  beep(494, 494, 0.14, after + 0.17);
  until = now + after + 0.6;
}

/** One note, unless sound effects are off (SETTINGS > APP); `always` = trying the speakers. */
function beep(from, to, loud = 0.06, after = 0, type = 'sine', always = false) {
  if (!always && !remembered('sounds', true)) return;
  const audio = context();
  const now = audio.currentTime + after;
  const gain = new GainNode(audio, { gain: loud });
  const source = new OscillatorNode(audio, { type, frequency: from });
  source.frequency.setValueAtTime(to, now + 0.05);
  gain.gain.setTargetAtTime(0, now + 0.09, 0.01);
  source.connect(gain).connect(audio.destination);
  source.start(now);
  source.stop(now + 0.15);
}

// ---- Talking ----

/** A talk key (or the page's button) went down on frequency `id` ('' = the one picked), or up. */
function key(down, id = '') {
  if (!down) {
    refused = false;
    release();
    return report();
  }
  const to = id || target()?.id;
  if (engine.air?.id === to && to) return void (engine.air.stopAt = Infinity); // pressed again before the tail ran out
  stop();
  if (links[to]?.state === 'on') return start(to);
  refused = Boolean(id || to);
  if (refused) tone(220, 220);
  report();
}

/** Opens the microphone without a frequency, until it's called with false (or for 10 s), and shows how loud it is. */
let trial = null;
async function tryInput(down) {
  clearTimeout(trial?.timer);
  if (trial) closeMic(trial);
  trial = heard = null;
  if (!down || engine.air) return;
  const on = (trial = { turn: ++engine.turn, timer: setTimeout(() => trial === on && tryInput(false), 10_000) });
  on.hear = (samples) => {
    if (trial !== on) return;
    if (!samples.length) return void tryInput(false);
    heard = loudness(samples);
  };
  mic = '';
  heard = 0;
  try {
    await openMic(on);
    if (trial !== on) closeMic(on);
  } catch (error) {
    if (trial !== on) return;
    tryInput(false);
    mic = String(error?.message ?? error);
  }
}

/** The key is up: the last syllable still goes out. */
function release() {
  const { air: on } = engine;
  if (!on) return;
  if (!on.encoder) return stop(); // let go before the microphone was open
  on.stopAt = performance.now() + TAIL_MS;
  setTimeout(() => engine.air === on && on.stopAt !== Infinity && stop(), TAIL_MS * 2); // in case no more sound comes
}

/** One transmission, from key down to `stop`: it keeps its own socket and encoder. */
async function start(id) {
  if (trial) tryInput(false);
  const on = (engine.air = { id, socket: engine.links.get(id).socket, turn: ++engine.turn, rate: 0, encoder: null, since: performance.now(), stopAt: Infinity, at: 0 });
  mic = '';
  try {
    on.rate = await openMic(on);
    // Let go meanwhile. `stop` asked to close it, maybe before it was open.
    if (engine.air !== on) return closeMic(on);
    on.encoder = new AudioEncoder({
      output: (chunk) => {
        const packet = new Uint8Array(chunk.byteLength);
        chunk.copyTo(packet);
        if (on.socket.readyState === WebSocket.OPEN) on.socket.send(packet);
      },
      error: () => engine.air === on && stop(),
    });
    on.encoder.configure({ ...OPUS, sampleRate: on.rate, bitrate: 64_000, opus: { frameDuration: 40_000, application: 'voip' } });
    sending = id;
    tone(520, 780);
  } catch (error) {
    if (engine.air !== on) return;
    stop();
    mic = String(error?.message ?? error);
    refused = true;
    tone(220, 220);
  }
  report();
}

/** Mono samples from the microphone. None at all: it's gone. */
function said(on, samples) {
  if (on.hear) return on.hear(samples);
  if (engine.air !== on) return;
  const now = performance.now();
  if (!samples.length) mic = 'The microphone went away.';
  if (!samples.length || now > on.stopAt || now - on.since > LONGEST_MS) return stop();
  if (on.encoder?.state !== 'configured') return;
  const sound = new AudioData({ format: 'f32-planar', sampleRate: on.rate, numberOfFrames: samples.length, numberOfChannels: 1, timestamp: on.at, data: samples });
  on.at += Math.round((samples.length / on.rate) * 1e6);
  on.encoder.encode(sound);
  sound.close();
}

/** Off air, now. What is still in the encoder goes out first, then the empty packet that ends it. */
function stop() {
  const { air: on } = engine;
  if (!on) return;
  engine.air = null;
  closeMic(on);
  if (!sending) return;
  sending = null;
  const end = () => {
    if (on.socket.readyState === WebSocket.OPEN) on.socket.send(new Uint8Array(0));
    if (on.encoder.state !== 'closed') on.encoder.close();
  };
  if (on.encoder.state === 'configured') on.encoder.flush().then(end, end);
  else end();
  tone(780, 520);
  report();
}

/** Opens the microphone for `on` and answers its sample rate; from then on `said` gets the sound. */
async function openMic(on) {
  if (inTauri) return invoke('mic_open', { turn: on.turn, device: saved.input, denoise: saved.denoise, sound: new Channel((data) => said(on, new Float32Array(data))) });
  if (import.meta.env.DEV) return previewMic(on);
}
function closeMic(on) {
  if (inTauri) return call('mic_close', { turn: on.turn });
  on.preview?.getTracks().forEach((track) => track.stop());
}
async function previewMic(on) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  on.preview = stream;
  const [track] = stream.getAudioTracks();
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const samples = new Float32Array(value.numberOfFrames);
      value.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
      value.close();
      said(on, samples);
    }
  })();
  return track.getSettings().sampleRate;
}

// ---- Both windows ----

function report() {
  const named = (id) => find(id)?.name ?? null;
  air = {
    out: named(sending),
    refused,
    in: Object.entries(links)
      .map(([id, link]) => ({ name: named(id), who: link.talking.map((slot) => link.members.find((one) => one.slot === slot)?.name).filter(Boolean) }))
      .filter((one) => one.name && one.who.length),
  };
  wire.postMessage($state.snapshot(air));
}

if (!overlay) {
  // The frequency's id, '' for the main key, null when it comes up (`run_hotkey` in app/src/main.rs).
  if (inTauri) listen('radio', ({ payload }) => key(payload !== null, payload));
  // Test hook for the browser preview, like `window.app`.
  if (!inTauri && import.meta.env.DEV) window.radio = radio;
}

/** Where to connect for a code. The preview takes `?radio=<address>` from a local server; without it nobody answers. */
async function address(code) {
  if (inTauri) return invoke('radio_tune', { code });
  const url = import.meta.env.DEV && new URLSearchParams(location.search).get('radio');
  if (url) return url;
  throw new Error('No server in the preview.');
}
