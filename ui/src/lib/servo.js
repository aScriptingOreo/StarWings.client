// The sounds of the MAP's flights (`fly` in pages/StarMap.svelte): a heavy old machine. One recording holds them all (made with
// ElevenLabs, cut by voice-pack/machine-raw/cut.py). Each takes the audio context and when to start, and returns what it plays, to cut it short.
import file from '../../../assets/sounds/machine.wav';

let machine;
fetch(file)
  .then((got) => got.arrayBuffer())
  .then((bytes) => new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes))
  .then((sound) => (machine = sound))
  .catch((error) => console.warn('machine', error));

/** `long` s of the recording from `from` on, never twice quite the same. */
function play(audio, at, from, long, loud, dull = 20000) {
  if (!machine) return [];
  const source = new AudioBufferSourceNode(audio, { buffer: machine, playbackRate: 0.95 + Math.random() * 0.1 });
  source.connect(new BiquadFilterNode(audio, { type: 'lowpass', frequency: dull })).connect(new GainNode(audio, { gain: loud })).connect(audio.destination);
  source.start(at, from, long);
  return [source];
}
const any = (count) => Math.floor(Math.random() * count);

/** The motor for `long` s, cut off dead: grinding round, or rattling in (`zooms`). */
export const motor = (audio, at, long, zooms) => play(audio, at, (zooms ? 0.9 : 0) + Math.random() * 0.55, long, 0.04, 900);
/** It falls into its notch. */
export const clunk = (audio, at, loud = 1) => play(audio, at, 1.8 + 0.3 * any(3), 0.28, 0.14 * loud, 1400);
/** A frame is drawn: a relay. */
export const blip = (audio, at) => play(audio, at, 2.7 + 0.15 * any(2), 0.14, 0.1);
/** There: the shutter slams. */
export const arrived = (audio, at) => play(audio, at, 3, 0.29, 0.2);
