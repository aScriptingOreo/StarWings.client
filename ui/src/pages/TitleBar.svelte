<script>
  import Tabs from '../hud/Tabs.svelte';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import Tag from '../hud/Tag.svelte';
  import { steps, go } from '../lib/nav.svelte.js';
  import { app, call, inTauri } from '../lib/store.svelte.js';

  /** The header is the title bar: drag anything but the buttons to move, double-click to maximize. */
  let { title, linked = null, tabs = [], tab = $bindable() } = $props();

  // Local time, same clock as the intel feed's timestamps.
  let now = $state(new Date());
  $effect(() => {
    const tick = setInterval(() => (now = new Date()), 1000);
    return () => clearInterval(tick);
  });
  let clock = $derived(now.toLocaleTimeString([], { hourCycle: 'h23' }));

  // A newer release: amber stripes fill while it downloads, then READY installs it.
  let update = $derived(app.view?.update);

  let maximized = $state(false);
  const win = inTauri ? getCurrentWindow() : null;
  if (win) {
    const sync = async () => (maximized = await win.isMaximized());
    sync();
    win.onResized(sync);
  }
</script>

<!-- Tauri only drags when the pressed element itself carries the attribute, so the brand lets clicks through to the header. -->
<header data-tauri-drag-region>
  <span class="brand"><Tag text="STARWING" color="var(--orange)" size={15} /></span>
  {#if title}<span class="title brand">{title.toUpperCase()}</span>{/if}
  {#if tabs.length}
    <div class="steps">
      {#each [[-1, 'Back (Alt+Left)', '3,-5 -3,0 3,5', steps.back], [1, 'Forward (Alt+Right)', '-3,-5 3,0 -3,5', steps.forward]] as [by, name, points, can] (by)}
        <button title={name} aria-label={name} disabled={!can} onclick={() => go(by)}>
          <svg viewBox="-6 -7 12 14"><polyline {points} /></svg>
        </button>
      {/each}
    </div>
    <Tabs {tabs} bind:tab />
  {/if}
  <div class="drag" data-tauri-drag-region>
    <span class="line" data-tauri-drag-region></span>
    {#if linked != null}
      <!-- Keyed: the count flickers when someone links or drops. -->
      {#key linked}
        <span class="linked" style:color={linked > 0 ? 'var(--green)' : 'var(--grey)'} data-tauri-drag-region>
          {linked} LINKED
        </span>
      {/key}
    {/if}
    <span class="clock" data-tauri-drag-region>{clock}</span>
  </div>
  {#if update}
    <!-- A small status plate (app.css `.plate`), one tone: amber stripes fill it while the
         release downloads, then it turns red and flashes READY until clicked. -->
    <button
      class="update"
      class:ready={update.ready}
      style:--c={update.ready ? 'var(--red)' : 'var(--amber)'}
      disabled={!update.ready}
      title={update.ready
        ? `Install StarWing ${update.version} and restart`
        : `Downloading StarWing ${update.version}: ${Math.round(update.progress * 100)}%`}
      onclick={() => call('install_update')}
    >
      <span class="fill" style:clip-path="inset(0 {100 - update.progress * 100}% 0 0)">
        <svg class="stripes" aria-hidden="true">
          <defs>
            <pattern id="update-stripes" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect class="stripe" width="4" height="10" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#update-stripes)" />
        </svg>
      </span>
      <b>{update.ready ? 'READY' : 'UPDATE'}</b>
    </button>
  {/if}
  <div class="buttons">
    <button title="Minimize" onclick={() => win?.minimize()}>
      <svg viewBox="-6 -6 12 12"><line x1="-5" y1="4" x2="5" y2="4" /></svg>
    </button>
    <button title={maximized ? 'Restore' : 'Maximize'} onclick={() => win?.toggleMaximize()}>
      <svg viewBox="-6 -6 12 12">
        {#if maximized}
          <rect x="-2" y="-6" width="8" height="8" /><rect x="-5" y="-3" width="8" height="8" class="front" />
        {:else}
          <rect x="-5" y="-5" width="10" height="10" />
        {/if}
      </svg>
    </button>
    <button class="close" title="Close" onclick={() => call('close_window')}>
      <svg viewBox="-6 -6 12 12"><line x1="-5" y1="-5" x2="5" y2="5" /><line x1="-5" y1="5" x2="5" y2="-5" /></svg>
    </button>
  </div>
</header>

<style>
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 4px 4px 10px;
  }
  .brand {
    pointer-events: none;
  }
  .title {
    font-size: 15px;
    color: var(--orange);
    white-space: nowrap;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .drag {
    flex: 1 0 auto;
    align-self: stretch;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 20px;
  }
  .line {
    flex: 1;
    height: 1px;
    background: rgba(255, 153, 0, 0.5);
  }
  /* Boxes trimmed to cap height, so centering lines up the glyphs of both sizes with the rule. */
  .linked,
  .clock {
    text-box: trim-both cap alphabetic;
  }
  .linked {
    font-size: 12px;
    white-space: nowrap;
    animation: count-flicker 450ms steps(1);
  }
  @keyframes count-flicker {
    0%,
    40% {
      opacity: 1;
      filter: brightness(2);
    }
    20%,
    60% {
      opacity: 0.2;
    }
  }
  .clock {
    color: var(--green);
    font-size: 14px;
    letter-spacing: 0.08em;
    font-variant-numeric: tabular-nums;
  }
  .buttons {
    display: flex;
    flex: none;
  }
  /* Too narrow for one line: the tabs get their own under the rest. */
  @media (max-width: 1180px) {
    header {
      flex-wrap: wrap;
    }
    .title {
      max-width: 30%;
    }
    header > :global(.tabs) {
      order: 1;
      flex: 1 0 100%;
      flex-wrap: wrap;
      row-gap: 2px;
    }
  }
  /* Status plate look (app.css `.plate`) in one tone, `--c`. Blinks on purpose: an update
     waits on the user; the stripes only drift while it downloads. */
  .update {
    position: relative;
    height: 22px;
    padding: 0 18px 0 21px;
    border: none;
    background: var(--background);
    box-shadow:
      inset 0 0 0 1px var(--c),
      inset 3px 0 0 var(--c);
    overflow: hidden;
    display: grid;
    place-items: center;
    cursor: default;
    opacity: 1; /* not the dimmed disabled look: it is downloading, not off */
  }
  .update .fill {
    position: absolute;
    inset: 1px 1px 1px 3px;
    overflow: hidden;
    transition: clip-path 300ms linear;
  }
  /* One pattern period wider on each side, so a one-period drift loops seamlessly. */
  .update .stripes {
    position: absolute;
    top: 0;
    left: -15px;
    width: calc(100% + 30px);
    height: 100%;
    animation: plate-stripes 600ms linear infinite;
  }
  .update .stripe {
    fill: var(--c);
    fill-opacity: 0.28;
  }
  .update b {
    position: relative;
    padding: 3px 6px 2px;
    background: var(--background);
    border: 1px solid var(--c);
    color: var(--c);
    font-size: 12px;
    letter-spacing: 0.3em;
    padding-right: calc(6px - 0.3em); /* balances the spacing after the last letter */
    line-height: 1;
    animation: update-blink 1s steps(1) infinite;
  }
  .update.ready {
    cursor: pointer;
  }
  .update.ready .stripes {
    animation: none;
  }
  .update.ready b {
    animation: update-flash 1s steps(1) infinite;
  }
  @keyframes update-blink {
    50% {
      opacity: 0.3;
    }
  }
  /* Inverts the box: solid red with dark letters, then back. */
  @keyframes update-flash {
    0% {
      background: var(--c);
      color: var(--background);
    }
    50% {
      background: var(--background);
      color: var(--c);
    }
  }
  .buttons button {
    width: 34px;
    height: 24px;
    padding: 0;
    border: none;
    background: transparent;
    display: grid;
    place-items: center;
  }
  .buttons button:hover {
    background: rgba(255, 153, 0, 0.25);
  }
  .buttons .close:hover {
    background: var(--red);
  }
  .buttons svg {
    width: 12px;
    height: 12px;
    stroke: var(--orange);
    stroke-width: 1.4;
    fill: none;
    overflow: visible;
  }
  .buttons .close:hover svg {
    stroke: var(--white);
  }
  .front {
    fill: var(--background);
  }
  button:hover .front {
    fill: #2a1a00;
  }
  .steps {
    display: flex;
    gap: 2px;
  }
  .steps button {
    padding: 2px 6px;
  }
  .steps svg {
    display: block;
    width: 10px;
    height: 12px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
  }
</style>
