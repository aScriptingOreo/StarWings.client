<script>
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import Pilot from './Pilot.svelte';
  import Roles from './Roles.svelte';
  import { app, call, openUrl, setSettings } from '../lib/store.svelte.js';

  let view = $derived(app.view);
  let settings = $derived(view.settings);
  let companion = $derived(view.wayland ? 'companion window' : 'overlay');
  let gameLog = $state(app.view.settings.gameLog);
  const percent = (value) => `${Math.round(value * 100)}%`;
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
    <input type="checkbox" checked={settings.closeToTray} onchange={(event) => setSettings({ closeToTray: event.currentTarget.checked })} />
    Close to tray (the tray icon's menu quits)
  </label>
  <label class="check">
    <input type="checkbox" checked={settings.showOverlay} onchange={(event) => setSettings({ showOverlay: event.currentTarget.checked })} />
    Show {companion}
  </label>
  {#if settings.showOverlay}
    {@render slider('Overlay transparency', 'hudBackgroundTransparency', 0, 1)}
    {@render slider('Overlay size', 'overlayScale', 0.6, 1.6)}
    <label class="check">
      <input type="checkbox" checked={settings.overlayDetailed} onchange={(event) => setSettings({ overlayDetailed: event.currentTarget.checked })} />
      Detailed overlay (full cards instead of one line per pilot)
    </label>
    {#if !view.wayland}
      {@render slider('Visor curve', 'visorCurve', 0, 0.4)}
      <div class="row">
        <label class="check">
          <input type="checkbox" checked={view.adjustOverlay} onchange={(event) => call('adjust_overlay', { on: event.currentTarget.checked })} />
          Reposition overlay
        </label>
        <button title="Move the overlay back to the top-left of the main screen." onclick={() => call('reset_overlay')}>Reset overlay</button>
      </div>
    {/if}
  {/if}
{/snippet}

<Section title={view.wayland ? 'COMPANION' : 'OVERLAY'}>{@render overlayControls()}</Section>

{#if view.session}
  <Section title="ACCOUNT">
    {#if view.origin}<Status label="SERVER" value={view.origin} />{/if}
    <div class="row">
      {#if view.activeOrg}<button onclick={() => call('select_org', { orgId: null })}>Change organization</button>{/if}
      {#if view.origin}
        <button title="Link Discord servers and create invites." onclick={() => openUrl(`${view.origin}dashboard`)}>Open web dashboard</button>
      {/if}
    </div>
  </Section>
  <Pilot />
  {#if view.org?.you.role === 'admin'}
    <Section title="DISCORD ROLES"><Roles /></Section>
  {/if}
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
