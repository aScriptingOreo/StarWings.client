<script>
  import { listen } from '@tauri-apps/api/event';
  import { hotkeyText } from '../lib/radio.js';
  import { call, inTauri } from '../lib/store.svelte.js';

  /**
   * Records a global hotkey: click, then press a key, the middle/side mouse button or a button or hat
   * of a stick, throttle or gamepad (Windows; Rust hears those, `sticks.rs`), with any modifiers held. Esc cancels, Backspace turns it off. The app's own hotkeys are paused
   * meanwhile, or they would swallow the input. Saves "Ctrl+Shift+Y" (key names from
   * KeyboardEvent.code) or "Alt+Mouse4". Left and right buttons can't be bound: they're the game's.
   */
  let { value, onchange } = $props();

  const MODIFIERS = ['Control', 'Shift', 'Alt', 'Meta'];
  let recording = $state(false);
  let held = $state('');
  // The key that ends a recording comes back up on the button: its keyup must not click it again.
  let swallowKeyup = false;

  const modifiers = (event) =>
    [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super'].filter(Boolean);
  const keyName = (code) => code.replace(/^Key/, '').replace(/^Digit/, '');

  function start() {
    if (recording) return;
    recording = true;
    held = '';
    call('suspend_hotkeys', { on: true });
  }

  function stop(next) {
    recording = false;
    swallowKeyup = true;
    call('suspend_hotkeys', { on: false });
    if (next !== undefined && next !== value) onchange(next);
  }

  function keydown(event) {
    if (!recording) return;
    event.preventDefault();
    event.stopPropagation();
    const mods = modifiers(event);
    if (MODIFIERS.includes(event.key)) {
      held = mods.join('+') + '+…';
      return;
    }
    if (!mods.length && event.key === 'Escape') return stop();
    if (!mods.length && (event.key === 'Backspace' || event.key === 'Delete')) return stop('');
    stop([...mods, keyName(event.code)].join('+'));
  }

  // MouseEvent.button: 1 middle, 3 back, 4 forward.
  const MOUSE = { 1: 'Mouse3', 3: 'Mouse4', 4: 'Mouse5' };

  function mousedown(event) {
    if (!recording || !MOUSE[event.button]) return;
    event.preventDefault();
    stop([...modifiers(event), MOUSE[event.button]].join('+'));
  }

  function keyup(event) {
    if (swallowKeyup) {
      event.preventDefault();
      swallowKeyup = false;
    } else if (recording) {
      const mods = modifiers(event);
      held = mods.length ? mods.join('+') + '+…' : '';
    }
  }

  $effect(() => {
    if (!recording || !inTauri) return;
    const heard = listen('stick', ({ payload }) => {
      if (!recording) return;
      stop([...held.split('+').filter((part) => part && part !== '…'), payload].join('+'));
      swallowKeyup = false; // no key ended this one
    });
    return () => heard.then((off) => off());
  });

  // Leaving the page mid-recording must not leave the hotkeys paused.
  $effect(() => () => {
    if (recording) call('suspend_hotkeys', { on: false });
  });
</script>

<!-- Window-wide: the pointer needn't be over the field. Side buttons would otherwise navigate back/forward. -->
<svelte:window
  onmousedowncapture={mousedown}
  onmouseupcapture={(event) => event.button > 2 && event.preventDefault()}
  onauxclick={(event) => event.button > 2 && event.preventDefault()}
/>

<button
  class="hotkey"
  class:recording
  class:off={!value && !recording}
  title="Click, then press the keys, a middle/side mouse button, or a button on your stick, throttle or gamepad (Windows). Esc cancels, Backspace turns it off."
  onclick={start}
  onkeydown={keydown}
  onkeyup={keyup}
  onblur={() => recording && stop()}
>
  {#if recording}{held || 'PRESS KEYS, MOUSE OR STICK…'}{:else}{hotkeyText(value) || 'OFF'}{/if}
</button>

<style>
  .hotkey {
    min-width: 170px;
    text-align: left;
    letter-spacing: 0.06em;
    color: var(--white);
  }
  .off {
    color: var(--grey);
  }
  .recording {
    color: #000;
    background: var(--amber);
    border-color: var(--amber);
    animation: record-blink 1s steps(1) infinite;
  }
  @keyframes record-blink {
    50% {
      background: #402600;
      color: var(--amber);
    }
  }
</style>
