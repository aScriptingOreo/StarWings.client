<script>
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import HotkeyInput from '../hud/HotkeyInput.svelte';
  import Pilot from './Pilot.svelte';
  import { app, call, openUrl, setSettings } from '../lib/store.svelte.js';
  import { WIDGETS } from '../overlay/widgets.js';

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
  ];
  // One combination, one action: binding it here unbinds it elsewhere.
  function setHotkey(key, value) {
    const hotkeys = { ...settings.hotkeys, [key]: value };
    for (const other of Object.keys(hotkeys)) {
      if (other !== key && value && hotkeys[other].toLowerCase() === value.toLowerCase()) hotkeys[other] = '';
    }
    setSettings({ hotkeys });
  }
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
    <Status label="GAME FEED" value="AWAITING 127.0.0.1:2942" color="var(--grey)">
      {#if view.telemetrySupported}
        <button onclick={() => call('open_telemetry_setup')}>Telemetry setup</button>
      {/if}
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
      Detailed overlay (full cards instead of one line per pilot)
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
      <p class="muted">The overlay covers the whole monitor and lets clicks through. Press the "Use the overlay" hotkey to click its widgets, Esc to hand the game back its focus. Hotkeys work while the game has focus, and the game sees the press too, so pick combinations it doesn't use. Leave one empty to turn it off.</p>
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
      {#each WIDGETS as { id, label } (id)}
        {@const layout = settings.overlayWidgets?.[id]}
        {#if layout}
          <label class="check">
            <input type="checkbox" checked={layout.on}
              onchange={(event) => setSettings({ overlayWidgets: { ...settings.overlayWidgets, [id]: { ...layout, on: event.currentTarget.checked } } })} />
            {label}
          </label>
        {/if}
      {/each}
    </div>
  {/if}
{/snippet}

<Section title={view.wayland ? 'COMPANION' : 'OVERLAY'}>{@render overlayControls()}</Section>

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

<style>
  .path {
    width: 100%;
    margin: 2px 0 4px;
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
  p {
    margin: 2px 0 4px;
  }
</style>
