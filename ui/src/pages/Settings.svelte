<script>
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import HotkeyInput from '../hud/HotkeyInput.svelte';
  import Pilot from './Pilot.svelte';
  import { calm, setCalm } from '../lib/calm.svelte.js';
  import { app, appVersion, call, openUrl, setHotkey, setSettings } from '../lib/store.svelte.js';
  import { WIDGETS, updatesOnly } from '../overlay/widgets.js';
  import { GAUGES, limitsOf } from '../lib/alerts.js';

  let view = $derived(app.view);
  let settings = $derived(view.settings);
  let companion = $derived(view.wayland ? 'companion window' : 'overlay');
  let gameLog = $state(app.view.settings.gameLog);
  const percent = (value) => `${Math.round(value * 100)}%`;
  let monitors = $state([]);
  call('list_monitors').then((names) => (monitors = names ?? []));
  const HOTKEYS = [
    ['interact', 'Use the overlay'],
    ['chat', 'Chat'],
    ['chronoToggle', 'Start / stop chrono'],
    ['readyYes', 'Ready'],
    ['readyNo', 'Not ready'],
    ['locate', 'Recalibrate my position'],
    ['radio', 'Radio: hold to talk'],
  ];

  let version = $state('');
  appVersion().then((value) => (version = value));
</script>

{#snippet slider(label, key, min, max, step = 0.01)}
  <label class="slider">
    <span>{label}</span>
    <input type="range" {min} {max} {step} value={settings[key]}
      onchange={(event) => setSettings({ [key]: +event.currentTarget.value })} />
    <span class="value">{percent(settings[key])}</span>
  </label>
{/snippet}

{#snippet overlayControls()}
  {#if view.local.receiving}
    <Status label="GAME FEED" value="RECEIVING" color="var(--green)" />
  {:else}
    <Status
      label="GAME FEED"
      value={view.local.denied ? 'PASSPHRASE REFUSED' : 'AWAITING 127.0.0.1:2942'}
      color={view.local.denied ? 'var(--red)' : 'var(--grey)'}
    >
      <button onclick={() => call('open_telemetry_setup')}>Telemetry setup</button>
    </Status>
  {/if}
  {#if view.local.logSource}
    <Status label="GAME LOG" value={view.local.logSource} color="var(--green)" />
  {:else}
    <Status label="GAME LOG" value="NOT FOUND" color="var(--amber)" />
  {/if}
  <input class="path" bind:value={gameLog} placeholder="Auto-detect (or paste the full path to Game.log)"
    onchange={() => setSettings({ gameLog })} />
  {#if view.linux}
    <p class="muted">On Linux it's inside your Wine prefix, e.g. ~/Games/star-citizen/drive_c/Program Files/Roberts Space Industries/StarCitizen/LIVE/Game.log</p>
  {/if}
  {@render slider('App zoom', 'uiZoom', 0.5, 2, 0.05)}
  <label class="check">
    <input type="checkbox" checked={calm()} onchange={(event) => setCalm(event.currentTarget.checked)} />
    No animations (lighter on the PC; app and overlay)
  </label>
  <label class="check">
    <input type="checkbox" checked={settings.intelBottom} onchange={(event) => setSettings({ intelBottom: event.currentTarget.checked })} />
    Intel drawer under the wings (Org View) instead of on the right
  </label>
  <label class="check">
    <input type="checkbox" checked={settings.closeToTray} onchange={(event) => setSettings({ closeToTray: event.currentTarget.checked })} />
    Close to tray (the tray icon's menu quits)
  </label>
  <label class="check">
    <input type="checkbox" checked={settings.showOverlay} onchange={(event) => setSettings({ showOverlay: event.currentTarget.checked })} />
    Show {companion}
  </label>
  {#if settings.showOverlay}
    {@render slider('Overlay transparency', 'hudBackgroundTransparency', 0, 1)}
    <label class="check">
      <input type="checkbox" checked={settings.overlayDetailed} onchange={(event) => setSettings({ overlayDetailed: event.currentTarget.checked })} />
      Detailed overlay (adds each pilot's ship)
    </label>
    <label class="slider">
      <span>Pilots on another server</span>
      <select value={settings.overlayHideOthers ? 'hide' : 'grey'} onchange={(event) => setSettings({ overlayHideOthers: event.currentTarget.value === 'hide' })}>
        <option value="grey">Greyed out</option>
        <option value="hide">Hidden</option>
      </select>
    </label>
    {#if !view.wayland}
      {@render slider('Visor curve', 'visorCurve', 0, 0.4)}
      <label class="slider">
        <span>Monitor</span>
        <select value={settings.overlayMonitor ?? ''}
          onchange={(event) => setSettings({ overlayMonitor: event.currentTarget.value || null })}>
          <option value="">Primary</option>
          {#each monitors as name}<option value={name}>{name}</option>{/each}
        </select>
      </label>
      <p class="muted">The overlay covers the whole monitor, shows only while the game is in front, and lets clicks through. Press the "Use the overlay" hotkey to click its widgets, Esc to hand the game back its focus. Hotkeys work while the game has focus, and the game sees the press too, so pick combinations it doesn't use. Leave one empty to turn it off.</p>
      {#each HOTKEYS as [key, label] (key)}
        <div class="slider">
          <span>{label}</span>
          <HotkeyInput value={settings.hotkeys[key]} onchange={(value) => setHotkey(key, value)} />
        </div>
      {/each}
      <div class="row">
        <button onclick={() => call('set_overlay_mode', { mode: 'layout' })}>Edit overlay layout</button>
      </div>
    {/if}
    <div class="wrap">
      <span class="label">WIDGETS</span>
      {#each WIDGETS as { id, label, update } (id)}
        {@const layout = settings.overlayWidgets?.[id]}
        {@const set = (patch) => setSettings({ overlayWidgets: { ...settings.overlayWidgets, [id]: { ...layout, ...patch } } })}
        {#if layout}
          <span class="widget">
            <label class="check">
              <input type="checkbox" checked={layout.on} onchange={(event) => set({ on: event.currentTarget.checked })} />
              {label}
            </label>
            {#if update}
              <!-- Always on, or only for a while after something changes (overlay/widgets.js). -->
              <button class="mode" disabled={!layout.on} onclick={() => set({ onUpdate: !updatesOnly(layout, id) })}
                title="Always on, or only for a while after something changes">
                {updatesOnly(layout, id) ? 'ON UPDATE' : 'ALWAYS'}
              </button>
            {/if}
          </span>
        {/if}
      {/each}
    </div>
    {#if settings.overlayWidgets?.alerts?.on}
      {@const limits = limitsOf(settings)}
      {@const setLimit = (key, value) => setSettings({ alerts: { ...settings.alerts, [key]: value } })}
      <div class="wrap">
        <span class="label">ALERTS UNDER</span>
        {#each Object.entries(GAUGES) as [key, [label]] (key)}
          <label class="check" title="0 turns it off">{label}
            <input class="limit" type="number" min="0" max="95" step="5" value={limits[key]}
              onchange={(event) => setLimit(key, Math.max(0, Math.min(95, Math.round(+event.currentTarget.value) || 0)))} />%
          </label>
        {/each}
        {#each [['down', 'Wingmate down'], ['hostile', 'Wingmate loses a ship'], ['blueprint', 'Contract drops a wanted blueprint']] as [key, label] (key)}
          <label class="check"><input type="checkbox" checked={Boolean(limits[key])} onchange={(event) => setLimit(key, +event.currentTarget.checked)} /> {label}</label>
        {/each}
      </div>
    {/if}
  {/if}
{/snippet}

<Section title={view.wayland ? 'COMPANION' : 'OVERLAY'}>{@render overlayControls()}</Section>

<Section title="GAME STRINGS">
  <p>
    Ship, item and place names come from
    <button class="link" onclick={() => openUrl('https://github.com/MrKraken/StarStrings')}>StarStrings by MrKraken</button>,
    checked for updates at every start. StarWing only reads them; your game files stay as they are.
  </p>
  <Status label="BUILD" value={view.strings?.build ?? 'Not downloaded yet'} />
  {#if view.strings?.pending}
    <p class="notice">New strings downloaded ({view.strings.pending}). Restart StarWing to use them.</p>
  {/if}
</Section>

{#if view.session}
  <Section title="ACCOUNT">
    {#if view.origin}<Status label="SERVER" value={view.origin} />{/if}
    <div class="row">
      {#if view.activeOrg}<button onclick={() => call('select_org', { orgId: null })}>Change organization</button>{/if}
      {#if view.origin}
        <button title="Link Discord servers, map Discord roles and create invites (admins)." onclick={() => openUrl(`${view.origin}dashboard`)}>Open web dashboard</button>
      {/if}
    </div>
  </Section>
  <Pilot />
{/if}

<Section title="ABOUT">
  <!-- Quote this in bug reports: it's the release tag (lib/store.svelte.js `appVersion`). -->
  <Status label="VERSION" value={version ? `StarWing ${version}` : '–'} />
</Section>

<style>
  .path {
    width: 100%;
    margin: 2px 0 4px;
  }
  .limit {
    width: 58px;
    padding: 1px 4px;
  }
  .slider {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 3px 0;
  }
  .slider span:first-child {
    width: 140px;
  }
  .slider input {
    width: 200px;
  }
  .value {
    color: var(--amber);
    width: 40px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 4px 0;
  }
  .widget {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .mode {
    padding: 0 7px;
    font-size: 12px;
  }
  p {
    margin: 2px 0 4px;
  }
  .notice {
    color: var(--amber);
  }
  .link {
    all: unset;
    color: var(--amber);
    text-decoration: underline;
    cursor: pointer;
  }
</style>
