// Radio: push-to-talk voice next to Discord, on frequencies whose people share a code (server/src/radio.ts).
// All of it runs in the main window, hidden or not: microphone → Opus (WebCodecs) → one WebSocket per
// frequency → decoded and played a moment later. The overlay only hears who is on air (`air`), over a
// BroadcastChannel. The microphone is open while you're on a frequency, but nothing leaves the PC unless
// the key is down.
import { untrack } from 'svelte';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { app, inTauri, remember, remembered, told } from './store.svelte.js';
import { LONGEST_MS, TAIL_MS, playAt, readCode, retryMs } from './radio.js';

export const MOST = 4;
const OPUS = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 1 };
const PING_MS = 25_000;

/** What the web view must be able to do; WebKitGTK (Linux) lacks some of it. */
export const supported = 'AudioEncoder' in window && 'MediaStreamTrackProcessor' in window && Boolean(navigator.mediaDevices);

/**
 * `channels`: `[{ id, name, code, volume, on }]`, `talk`: the id your key talks on, `muted`: names you don't
 * want to hear here (they're in your Discord channel, say), `input` / `output`: device ids, '' = the system's, `tones`: the key's own sounds.
 */
const saved = $state({ channels: [], talk: null, muted: [], input: '', output: '', tones: true, ...remembered('radio', {}) });
const save = () => remember('radio', $state.snapshot(saved));
/** Channel id → `{ state: 'tuning' | 'on' | 'lost', why, you, members: [{ slot, name }], talking: [slot] }`. */
const links = $state({});
let mic = $state('off'); // 'off' | 'on' | why it isn't
let sending = $state(null); // the id of the frequency you're on air on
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

export const radio = {
  get channels() {
    return saved.channels;
  },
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
    if (!plain || saved.channels.length >= MOST || saved.channels.some((one) => readCode(one.code) === plain)) return false;
    saved.channels.push({ id: crypto.randomUUID(), name: name.trim() || `Frequency ${saved.channels.length + 1}`, code: code.trim().toUpperCase(), volume: 1, on: true });
    save();
    return true;
  },
  drop(id) {
    saved.channels = saved.channels.filter((one) => one.id !== id);
    save();
  },
  set(id, patch) {
    Object.assign(saved.channels.find((one) => one.id === id), patch);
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
  get tones() {
    return saved.tones;
  },
  setTones(on) {
    saved.tones = on;
    save();
  },
  setInput(id) {
    saved.input = id;
    save();
    if (mic !== 'off') openMic();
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
  const on = saved.channels.filter((one) => one.on);
  return on.find((one) => one.id === saved.talk) ?? on[0];
}

/** Audio objects and sockets, which Svelte has no business watching. */
const engine = { context: null, links: new Map(), stream: null, encoder: null, socket: null, since: 0, stopAt: Infinity, down: false, opened: 0 };

/** Runs in App.svelte's `$effect`: keeps the open sockets in line with the frequencies that are on. */
export function followRadio() {
  if (!supported) return;
  const wanted = app.view?.session ? saved.channels.filter((one) => one.on).map((one) => one.id) : [];
  untrack(() => follow(wanted));
}

function follow(wanted) {
  for (const id of engine.links.keys()) if (!wanted.includes(id)) untune(id);
  for (const id of wanted) if (!engine.links.has(id)) tune(id);
  if (wanted.length && mic === 'off') openMic();
  if (!wanted.length && mic !== 'off') closeMic();
}

function context() {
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

function tune(id) {
  const gain = new GainNode(context(), { gain: saved.channels.find((one) => one.id === id).volume });
  gain.connect(engine.context.destination);
  const link = { gain, voices: new Map(), socket: null, tries: 0, timer: 0, ping: 0, waiting: false };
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
  for (const voice of link.voices.values()) if (voice.decoder.state !== 'closed') voice.decoder.close();
  link.voices.clear();
  if (link.socket) {
    link.socket.onclose = null;
    link.socket.close();
    if (engine.socket === link.socket) stop();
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
  let socket;
  try {
    const url = await address(saved.channels.find((one) => one.id === id).code);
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
    const voice = link.voices.get(slot);
    if (voice && voice.decoder.state !== 'closed') voice.decoder.close();
    link.voices.delete(slot);
    quiet(id, slot);
  }
  report();
}

const quiet = (id, slot) => (links[id].talking = links[id].talking.filter((one) => one !== slot));

// ---- Hearing ----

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
    voice = { next: 0, at: 0 };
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
    source.connect(link.gain);
    source.start(at);
    voice.next = at + buffer.duration;
  }
  sound.close();
}

/** A short tone in your own ear: up when you're on air, down when you're off, low twice when nobody hears you. */
function tone(from, to) {
  if (!saved.tones) return;
  const audio = context();
  const now = audio.currentTime;
  const gain = new GainNode(audio, { gain: 0.06 });
  const source = new OscillatorNode(audio, { frequency: from });
  source.frequency.setValueAtTime(to, now + 0.05);
  gain.gain.setTargetAtTime(0, now + 0.09, 0.01);
  source.connect(gain).connect(audio.destination);
  source.start(now);
  source.stop(now + 0.15);
}

// ---- Talking ----

async function openMic() {
  closeMic();
  mic = 'opening';
  const turn = ++engine.opened;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: saved.input || undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (turn !== engine.opened) return stream.getTracks().forEach((track) => track.stop());
    engine.stream = stream;
    // Whatever the device gives, 48 kHz mono comes out.
    const mono = new MediaStreamAudioDestinationNode(context(), { channelCount: 1, channelCountMode: 'explicit' });
    engine.source = new MediaStreamAudioSourceNode(context(), { mediaStream: stream });
    engine.source.connect(mono);
    stream.getAudioTracks()[0].onended = () => {
      closeMic();
      mic = 'Microphone unplugged.';
    };
    const [track] = mono.stream.getAudioTracks();
    engine.track = track;
    newEncoder();
    mic = 'on';
    pump(new MediaStreamTrackProcessor({ track }).readable.getReader());
  } catch (error) {
    if (turn !== engine.opened) return;
    closeMic();
    mic = error.name === 'NotAllowedError' ? 'Microphone not allowed. You can still listen.' : 'No microphone found. You can still listen.';
  }
}

function newEncoder() {
  engine.encoder = new AudioEncoder({
    output: (chunk) => {
      if (engine.socket?.readyState !== WebSocket.OPEN) return;
      const packet = new Uint8Array(chunk.byteLength);
      chunk.copyTo(packet);
      engine.socket.send(packet);
    },
    error: () => stop(),
  });
  engine.encoder.configure({ ...OPUS, bitrate: 32_000, opus: { frameDuration: 40_000, application: 'voip' } });
}

function closeMic() {
  engine.opened++;
  stop();
  engine.source?.disconnect();
  engine.track?.stop();
  engine.stream?.getTracks().forEach((track) => {
    track.onended = null;
    track.stop();
  });
  engine.stream = null;
  if (engine.encoder && engine.encoder.state !== 'closed') engine.encoder.close();
  engine.encoder = null;
  mic = 'off';
}

/** Reads the microphone for as long as it's open; what isn't said with the key down is thrown away here. */
async function pump(reader) {
  for (;;) {
    const { done, value: sound } = await reader.read();
    if (done) return;
    if (sending) {
      const now = performance.now();
      if (now > engine.stopAt || now - engine.since > LONGEST_MS) stop();
      else if (engine.encoder?.state === 'configured') engine.encoder.encode(sound);
    }
    sound.close();
  }
}

/** The key (or the page's button) went down or up. */
function key(down) {
  if (down === engine.down) return;
  engine.down = down;
  if (!down) {
    engine.stopAt = performance.now() + TAIL_MS;
    refused = false;
    return report();
  }
  const id = target()?.id;
  const link = engine.links.get(id);
  if (sending && sending !== id) stop();
  engine.stopAt = Infinity;
  if (sending) return; // pressed again before the tail ran out
  if (mic !== 'on' || links[id]?.state !== 'on') {
    refused = saved.channels.some((one) => one.on);
    if (refused) tone(220, 220);
    return report();
  }
  if (engine.encoder?.state !== 'configured') newEncoder();
  engine.socket = link.socket;
  engine.since = performance.now();
  sending = id;
  tone(520, 780);
  report();
}

/** Off air, now. What is still in the encoder goes out first, then the empty packet that ends it. */
function stop() {
  if (!sending) return;
  sending = null;
  const { socket, encoder } = engine;
  const end = () => socket?.readyState === WebSocket.OPEN && socket.send(new Uint8Array(0));
  if (encoder?.state === 'configured') encoder.flush().then(end, end);
  else end();
  tone(780, 520);
  report();
}

// ---- Both windows ----

function report() {
  const named = (id) => saved.channels.find((one) => one.id === id)?.name ?? null;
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
  if (inTauri) listen('radio', (event) => key(event.payload));
  // A headset plugged back in.
  navigator.mediaDevices?.addEventListener('devicechange', () => mic !== 'off' && mic !== 'on' && mic !== 'opening' && openMic());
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
