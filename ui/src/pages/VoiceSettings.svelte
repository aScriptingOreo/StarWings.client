<script>
  import { speak } from '../lib/say.js';
  import HotkeyInput from '../hud/HotkeyInput.svelte';
  import { app, liveFile, mapFile, setSettings } from '../lib/store.svelte.js';
  import { game, readActions } from '../lib/displays.svelte.js';
  import { menuNames } from '../lib/displays.js';
  import { menu, switched, sample } from '../lib/voicemenu.js';

  /** SETTINGS > VOICE: the key, the voice, and a switch for everything it hears or says, in groups that fold. */
  let settings = $derived(app.view.settings);
  let voices = $state([]);
  let names = $state.raw(null);
  liveFile('voices').then((list) => (voices = Array.isArray(list) ? list : []), () => {});
  mapFile('keybinds').then((file) => (names = file && menuNames(file)), () => {});
  readActions();

  // The voice introduces itself, so you hear what you picked.
  const pick = (voicePack) => (setSettings({ voicePack }), speak('intro'));

  /** The switch being heard, its plate filling as the line goes. */
  let heard = $state.raw(null);
  /** Says a switch's line, switched on or not. */
  async function hear(key, text) {
    speechSynthesis.cancel();
    const seconds = await speak(text);
    if (seconds) return (heard = { key, seconds });
    // Windows doesn't say how long it takes, so that is a guess from the length, cut off when it's done.
    const line = Object.assign(new SpeechSynthesisUtterance(text), { volume: Math.min(1, settings.voiceVolume ?? 1) });
    const playing = (heard = { key, seconds: text.length * 0.07 + 0.3 });
    line.onend = () => heard === playing && (heard = null);
    speechSynthesis.speak(line);
  }

  let groups = $derived(menu({ actions: game.actions, names }));
  let off = $derived(new Set(settings.voiceOff ?? []));
  const set = (items, on) => setSettings({ voiceOff: switched(settings.voiceOff, items.map(([key]) => key), on) });
</script>

<div class="framed row">
  <span>Talk key</span>
  <HotkeyInput value={settings.hotkeys.voice} onchange={(voice) => setSettings({ hotkeys: { ...settings.hotkeys, voice } })} />
</div>
<label class="framed row">
  <span>Voice</span>
  <select value={settings.voicePack ?? ''} onchange={(event) => pick(event.currentTarget.value)}>
    <option value="">Windows</option>
    {#each voices as { id, name } (id)}<option value={id}>{name}</option>{/each}
  </select>
</label>
<label class="framed row">
  <span>Volume</span>
  <!-- Says a line when let go, so you hear how loud that is. -->
  <input type="range" min="0" max="1.5" step="0.05" value={settings.voiceVolume ?? 1}
    onchange={(event) => (setSettings({ voiceVolume: +event.currentTarget.value }), speak('intro'))} />
  <span class="value">{Math.round((settings.voiceVolume ?? 1) * 100)}%</span>
</label>
{#if settings.voicePack}
  <label><input type="checkbox" checked={!settings.voiceClean} onchange={(event) => setSettings({ voiceClean: !event.currentTarget.checked })} /> Radio effect</label>
{/if}
{#each groups as { title, items } (title)}
  {@const on = items.filter(([key]) => !off.has(key)).length}
  <details>
    <summary>
      <span>{title}</span><small>{on} / {items.length}</small>
      <!-- The whole group at once; must not fold it. -->
      <input type="checkbox" aria-label="All of {title}" checked={on === items.length} indeterminate={on > 0 && on < items.length}
        onclick={(event) => (event.stopPropagation(), set(items, event.currentTarget.checked))} />
    </summary>
    {#each items as item (item[0])}
      {@const text = sample(item[0], names)}
      <label>
        <input type="checkbox" checked={!off.has(item[0])} onchange={(event) => set([item], event.currentTarget.checked)} /> {item[1]}
        {#if text}<button type="button" class="play" aria-label="Hear {item[1]}" title={text} onclick={() => hear(item[0], text)}><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2l8 5-8 5z" /></svg></button>{/if}
        {#if heard?.key === item[0]}
          {#key heard}<span class="fill" style:animation-duration="{heard.seconds}s" onanimationend={() => (heard = null)}></span>{/key}
        {/if}
      </label>
    {/each}
  </details>
{/each}

<style>
  .fill {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: rgba(255, 153, 0, 0.45);
    transform-origin: left;
    animation: fill linear forwards;
    pointer-events: none;
  }
  @keyframes fill {
    from {
      transform: skewX(-23.6deg) scaleX(0);
    }
    to {
      transform: skewX(-23.6deg) scaleX(1);
    }
  }
  /* The plate's right end, as a Hint is in app.css: slanted, and it plays instead of switching. */
  label:has(> .play) {
    padding-right: 0;
  }
  .play,
  .play:hover:not(:disabled),
  .play:active:not(:disabled) {
    align-self: stretch;
    position: relative;
    isolation: isolate;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    padding: 0;
    border: none;
    background: transparent;
    cursor: pointer;
  }
  .play::before {
    content: '';
    position: absolute;
    inset: 1px 1px 1px 0;
    z-index: -1;
    border-left: 1px solid var(--edge);
    background: rgba(255, 153, 0, 0.14);
    transform: skewX(-23.6deg);
  }
  .play svg {
    width: 12px;
    height: 12px;
    fill: var(--orange);
  }
  .play:hover::before,
  .play:focus-visible::before {
    background: var(--orange);
  }
  .play:hover svg,
  .play:focus-visible svg {
    fill: #000;
  }
  details {
    margin: 4px 0;
    border-left: 3px solid var(--orange);
    padding-left: 8px;
  }
  summary {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    cursor: pointer;
    color: var(--orange);
    list-style: none;
  }
  summary::before {
    content: '▸';
  }
  details[open] summary::before {
    content: '▾';
  }
  summary span {
    flex: 1;
  }
  small {
    color: var(--amber);
  }
  .row.framed {
    display: flex;
    align-items: stretch;
    gap: 0;
    margin: 4px 0;
  }
  .row.framed > span:first-child {
    width: 140px;
  }
</style>
