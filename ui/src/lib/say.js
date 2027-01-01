// Plays a line with the voice pack picked in SETTINGS (`voice_pack` in app/src/main.rs), if one is.
import { invoke } from '@tauri-apps/api/core';
import { NUMBERS, plan } from './speech.js';
import { app, inTauri } from './store.svelte.js';

const GAP = 0.04; // s between words
const PAUSE = 0.22; // at a comma or full stop
let audio;
let room; // where every word goes
let master; // SETTINGS > WINGMAN: volume
let radio; // the way there that sounds like a radio
const packs = new Map(); // id -> the pack, asked for once: a new version counts from the next start
const clips = new Map();
let playing = [];

const clip = (voice, name) => {
  const key = `${voice}/${name}`;
  if (!clips.has(key)) clips.set(key, invoke('voice_clip', { voice, name }).then((bytes) => audio.decodeAudioData(bytes)));
  return clips.get(key);
};

// A little room around the voice: the line as it is, plus a short quiet tail, its own in each ear.
function reverb() {
  const input = audio.createGain();
  const ir = audio.createBuffer(2, audio.sampleRate * 0.7, audio.sampleRate);
  for (let ear = 0; ear < 2; ear++) {
    const data = ir.getChannelData(ear);
    let energy = 0;
    for (let i = audio.sampleRate * 0.012; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp((-6.9 * i) / data.length);
      energy += data[i] ** 2;
    }
    for (let i = 0; i < data.length; i++) data[i] /= Math.sqrt(energy);
  }
  const tail = new ConvolverNode(audio, { buffer: ir, disableNormalization: true });
  input.connect(master);
  input.connect(tail).connect(new GainNode(audio, { gain: 0.3 })).connect(master);
  return input;
}

// The narrow band of a radio, squeezed loud and a little overdriven. The packs hold clean voices.
function headset() {
  const band = new BiquadFilterNode(audio, { type: 'highpass', frequency: 350 });
  const curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 511.5 - 1) * 2) / Math.tanh(2));
  band
    .connect(new BiquadFilterNode(audio, { type: 'lowpass', frequency: 3200 }))
    .connect(new DynamicsCompressorNode(audio, { threshold: -22, ratio: 6 }))
    .connect(new WaveShaperNode(audio, { curve }))
    .connect(room);
  return band;
}

/** The hiss of an open channel, while a line is on it. */
function hiss() {
  const buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = new AudioBufferSourceNode(audio, { buffer, loop: true });
  source.connect(new GainNode(audio, { gain: 0.008 })).connect(radio);
  return source;
}

/** The seconds the pack takes to say it, starting `after` seconds from now, or false when it can't. Cuts off what it was saying. */
export async function speak(text, after = 0) {
  const voice = app.view?.settings.voicePack;
  if (!inTauri || !voice) return false;
  if (!packs.has(voice)) packs.set(voice, invoke('voice_pack', { voice }).catch(() => null));
  const found = await packs.get(voice);
  // Nothing there (offline before the first download): ask again next time.
  if (!found) packs.delete(voice);
  const parts = found && plan(text, found);
  if (!parts) return false;
  try {
    audio ??= new AudioContext();
    master ??= new GainNode(audio);
    master.connect(audio.destination);
    master.gain.value = app.view.settings.voiceVolume ?? 1;
    room ??= reverb();
    radio ??= headset();
    const sounds = await Promise.all(parts.map((part) => part && clip(voice, part)));
    for (const source of playing) source.stop();
    const into = app.view.settings.voiceClean ? room : radio;
    const from = audio.currentTime + after;
    let at = from;
    playing = sounds.flatMap((buffer, i) => {
      if (!buffer) return ((at += PAUSE), []);
      const source = new AudioBufferSourceNode(audio, { buffer });
      source.connect(into);
      source.start(at);
      // Numbers run on into each other.
      at += buffer.duration + (NUMBERS.includes(parts[i]) ? 0 : GAP);
      return [source];
    });
    if (into === radio) {
      const open = hiss();
      open.start(from);
      open.stop(at + 0.1);
      playing.push(open);
    }
    return at - from;
  } catch (error) {
    console.error('voice pack', error);
    return false;
  }
}
