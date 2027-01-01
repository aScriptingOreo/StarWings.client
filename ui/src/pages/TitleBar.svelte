<script>
  import Tabs from '../hud/Tabs.svelte';
  import WindowButtons from '../hud/WindowButtons.svelte';
  import Tag from '../hud/Tag.svelte';
  import { steps, go } from '../lib/nav.svelte.js';
  import { app, call, remote } from '../lib/store.svelte.js';

  /** The header is the title bar: drag anything but the buttons to move, double-click to maximize. */
  let { title, linked = null, tabs = [], tab = $bindable(), onmenu } = $props();

  // No room for the tabs (the styles below say when): the one you're on, and a press shows the rest.
  let listing = $state(false);
  let header;
  const label = $derived(tabs.find(([id]) => id === tab)?.[1] ?? '');

  // Local time, same clock as the intel feed's timestamps.
  let now = $state(new Date());
  $effect(() => {
    const tick = setInterval(() => (now = new Date()), 1000);
    return () => clearInterval(tick);
  });
  let clock = $derived(now.toLocaleTimeString([], { hourCycle: 'h23' }));

  // A newer release: amber stripes fill while it downloads, then READY installs it.
  let update = $derived(app.view?.update);

  // On other devices, unless opened from the home screen: browsers only install pages with https, this works without.
  const bars = remote && document.fullscreenEnabled && matchMedia('(display-mode: browser)').matches;
  const fill = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
</script>

<svelte:window onpointerdowncapture={(event) => listing && !header.contains(event.target) && (listing = false)} onkeydown={(event) => event.key === 'Escape' && (listing = false)} />

<!-- Tauri only drags when the pressed element itself carries the attribute, so the brand lets clicks through to the header. -->
<header class:tabbed={tabs.length} data-tauri-drag-region bind:this={header}>
  <span class="brand"><Tag text="STARWING" color="var(--orange)" size={15} /></span>
  {#if title}<span class="title brand">{title.toUpperCase()}</span>{/if}
  {#if tabs.length}
    <button class="now" aria-expanded={listing} title="Show all tabs" onclick={() => (listing = !listing)}>
      {label}<svg class:open={listing} viewBox="-6 -7 12 14" aria-hidden="true"><polyline points="-3,-6 3,0 -3,6" /></svg>
    </button>
    <div class="steps">
      {#each [[-1, 'Back (Alt+Left)', '3,-5 -3,0 3,5', steps.back], [1, 'Forward (Alt+Right)', '-3,-5 3,0 -3,5', steps.forward]] as [by, name, points, can] (by)}
        <button title={name} aria-label={name} disabled={!can} onclick={() => go(by)}>
          <svg viewBox="-6 -7 12 14"><polyline {points} /></svg>
        </button>
      {/each}
    </div>
    <Tabs {tabs} bind:tab {onmenu} />
    {#if listing}
      <div class="list">
        {#each tabs as [id, name] (id)}
          <button class:on={tab === id} oncontextmenu={(event) => onmenu?.(event, id, name)} onclick={() => ((tab = id), (listing = false))}>{name}</button>
        {/each}
      </div>
    {/if}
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

  {#if !remote}<WindowButtons />{/if}
  {#if bars}
    <button class="bars" title="Full screen" aria-label="Full screen" onclick={fill}>
      <svg viewBox="-7 -7 14 14"><path d="M-6,-2V-6H-2M2,-6H6V-2M6,2V6H2M-2,6H-6V2" /></svg>
    </button>
  {/if}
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
  .bars {
    flex: none;
    width: 40px;
    height: 28px;
    padding: 0;
    display: grid;
    place-items: center;
  }
  .bars svg {
    width: 14px;
    height: 14px;
    stroke: var(--orange);
    stroke-width: 1.6;
    fill: none;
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
  .now,
  .list {
    display: none;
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
  /* Narrower than all tabs in a row, or a phone on its side: one line, the tabs in a list under it. */
  @media (max-width: 800px), (max-width: 1180px) and (pointer: coarse) {
    header {
      position: relative;
      flex-wrap: nowrap;
      padding-left: 4px;
    }
    .tabbed > .brand:first-child,
    .tabbed > :global(.tabs),
    .clock {
      display: none;
    }
    .title {
      order: 1;
      flex: 0 1 auto;
      max-width: none;
    }
    .drag {
      order: 2;
      flex: 1 0 auto;
    }
    .drag ~ :global(*) {
      order: 3;
    }
    .now,
    .now:is(:hover, :active):not(:disabled) {
      flex: none;
      display: flex;
      align-items: center;
      gap: 8px;
      height: 32px;
      padding: 0 16px 0 18px;
      border: none;
      background: var(--orange);
      color: #000;
      font-size: 17px;
      clip-path: polygon(9px 0, 100% 0, calc(100% - 9px) 100%, 0 100%);
    }
    .now svg {
      width: 11px;
      height: 13px;
      fill: none;
      stroke: #000;
      stroke-width: 2;
      rotate: 90deg;
    }
    .now svg.open {
      rotate: -90deg;
    }
    .steps button {
      height: 32px;
      padding: 0 9px;
    }
    .list {
      position: absolute;
      z-index: 30;
      top: 100%;
      left: 4px;
      right: 4px;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
      gap: 4px;
      padding: 6px;
      background: var(--background);
      border: 1px solid var(--line);
      border-left: 3px solid var(--orange);
    }
    .list button {
      height: 42px;
      font-size: 17px;
      text-align: left;
    }
    .list .on {
      background: var(--orange);
      color: #000;
    }
  }
  /* A phone: every pixel goes to the page. */
  @media (pointer: coarse) and (max-width: 1180px) {
    .title {
      display: none;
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
