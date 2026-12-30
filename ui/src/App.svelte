<script>
  import { jump } from './lib/missions.svelte.js';
  import { untrack } from 'svelte';
  import TitleBar from './pages/TitleBar.svelte';
  import SignIn from './pages/SignIn.svelte';
  import Pilot from './pages/Pilot.svelte';
  import OrgPicker from './pages/OrgPicker.svelte';
  import Recap from './pages/Recap.svelte';
  import Stash from './pages/Stash.svelte';
  import Me from './pages/Me.svelte';
  import Org from './pages/Org.svelte';
  import Intel from './pages/Intel.svelte';
  import Ops from './pages/Ops.svelte';
  import Logistics from './pages/Logistics.svelte';
  import RequestForm from './pages/RequestForm.svelte';
  import Menu from './hud/Menu.svelte';
  import { dialogs } from './lib/dialogs.svelte.js';
  import { followOps } from './lib/ops.svelte.js';
  import Fleet from './pages/Fleet.svelte';
  import Settings from './pages/Settings.svelte';
  import Tools from './pages/Tools.svelte';
  import Database from './pages/Database.svelte';
  import StarMap from './pages/StarMap.svelte';
  import TelemetrySetup from './pages/TelemetrySetup.svelte';
  import Boot from './pages/Boot.svelte';
  import Notice from './hud/Notice.svelte';
  import Scanning from './hud/Scanning.svelte';
  import { app, call, remembered, remember } from './lib/store.svelte.js';
  import { sharing } from './lib/view.js';
  import { show } from './lib/move.js';
  import { followLog } from './lib/marks.svelte.js';
  import { board, followBoard } from './lib/board.svelte.js';
  import { followSpot } from './lib/spot.svelte.js';
  import { followMarks } from './lib/goal.svelte.js';
  import { followRadio, followWings } from './lib/radio.svelte.js';
  import { followMentions } from './lib/mentions.svelte.js';
  import Radio from './pages/Radio.svelte';
  import { nav, go } from './lib/nav.svelte.js';

  const TABS = [
    ['me', 'ME'],
    ['org', 'ORG VIEW'],
    ['ops', 'OPS'],
    ['logistics', 'LOGISTICS'],
    ['fleet', 'FLEET'],
    ['radio', 'RADIO'],
    ['tools', 'TOOLS'],
    ['database', 'DATABASE'],
    ['map', 'MAP'],
    ['settings', 'SETTINGS'],
  ];
  // Signed in without an org: TOOLS still works (standalone use).
  const SOLO_TABS = [
    ['me', 'ME'],
    ['fleet', 'FLEET'],
    ['radio', 'RADIO'],
    ['tools', 'TOOLS'],
    ['database', 'DATABASE'],
    ['map', 'MAP'],
  ];
  // The window prints in (lib/move.js `show`) once the boot card is done and the saved session is
  // back (`restoring`), so it opens straight on the remembered tab, ORG VIEW included. A slow
  // server gets RESTORE_WAIT after the boot card before the window opens anyway.
  const RESTORE_WAIT = 4000;
  let booted = $state(false);
  let live = $state(false);
  let waited = $state(false);
  $effect(() => {
    if (!booted) return;
    const timer = setTimeout(() => (waited = true), RESTORE_WAIT);
    return () => clearTimeout(timer);
  });
  $effect(() => {
    if (app.view && booted && (!app.view.restoring || waited) && !live) {
      show();
      live = true;
    }
  });
  let view = $derived(live ? app.view : null);
  // The tab you last picked, remembered across restarts. `?tab=org` opens one directly (previews).
  let picked = $state(new URLSearchParams(location.search).get('tab') ?? remembered('tab', 'me'));
  // MISSIONS was a tab of its own until it moved into DATABASE.
  if (untrack(() => picked) === 'missions') {
    picked = 'database';
    jump.page = 'missions';
  }
  $effect(() => remember('tab', picked));
  nav('tab', () => picked, (next) => (show(), (picked = next)));
  // Other pages can send you to a tab (a contract line → its mission, lib/missions.svelte.js).
  $effect(() => {
    if (!jump.tab) return;
    show();
    picked = jump.tab;
    jump.tab = null;
  });
  $effect(followLog);
  $effect(followBoard);
  $effect(followSpot);
  $effect(followMarks);
  $effect(followWings);
  $effect(followRadio);
  $effect(followMentions);
  $effect(followOps);
  // Requests waiting for you show on the tab.
  let tabs = $derived(board.waiting ? TABS.map(([id, name]) => [id, id === 'logistics' ? `${name} (${board.waiting})` : name]) : TABS);
  let inOrg = $derived(Boolean(view?.session && view.activeOrg));
  // Without an org only ME (the org picker) and these exist. A tab that needs the org
  // shows ME until the org is back (it isn't yet at startup), without forgetting the pick.
  let tab = $derived(inOrg || ['fleet', 'radio', 'tools', 'database', 'map'].includes(picked) ? picked : 'me');
  let linked = $derived(view?.wing ? view.wing.members.filter((member) => member.connected).length : null);

  // The org and settings tabs reload the roster.
  // Ctrl+R fetches game data again instead of reloading the window.
  // Back and forward: Alt+arrows and the mouse's side buttons, besides the title bar's.
  function side(event) {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    if (event.type === 'mouseup' && view?.session) go(event.button === 3 ? -1 : 1);
  }
  function keydown(event) {
    if (event.altKey && !event.ctrlKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && view?.session) {
      event.preventDefault();
      go(event.key === 'ArrowLeft' ? -1 : 1);
    }
    if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'r') {
      event.preventDefault();
      call('sync_data');
    }
  }
  // Signed in, but not sharing telemetry yet (`Settings::sharing` in app/src/state.rs is the rule).
  let locked = $derived(Boolean(view?.session) && !sharing(view.settings));
  let lastTab = untrack(() => tab);
  $effect(() => {
    if (tab !== lastTab && (tab === 'org' || tab === 'settings')) call('refresh_org');
    lastTab = tab;
  });
</script>

<svelte:window onkeydown={keydown} onmousedown={side} onmouseup={side} />

{#if view}
  <div class="window">
    <TitleBar title={inOrg ? view.activeOrg.name : null} {linked} tabs={locked ? [] : inOrg ? tabs : view.session ? SOLO_TABS : []} bind:tab={() => tab, (next) => (show(), (picked = next))} />
    <div class="content" class:stacked={inOrg && tab === 'org' && view.settings.intelBottom}>
      <main>
        {#if view.message}<Notice text={view.message} color="var(--amber)" />{/if}
        {#if !view.session}
          <!-- Closed beta: nothing but this until Discord knows who you are. -->
          <SignIn />
        {:else if locked}
          <!-- Nor before they share their own telemetry: the setup below covers the window until then. -->
        {:else if tab === 'tools'}
          <Tools />
        {:else if tab === 'database'}
          <Database />
        {:else if tab === 'map'}
          <StarMap />
        {:else if tab === 'fleet'}
          <Fleet />
        {:else if tab === 'radio'}
          <Radio />
        {:else if !inOrg}
          <Pilot />
          <OrgPicker />
          <Recap />
          <Stash />
        {:else if tab === 'me'}
          <Me />
        {:else if tab === 'org'}
          <Org />
        {:else if tab === 'ops'}
          <Ops />
        {:else if tab === 'logistics'}
          <Logistics />
        {:else}
          <Settings />
        {/if}
      </main>
      {#if inOrg && !locked && tab === 'org'}<Intel />{/if}
    </div>
  </div>
  <!-- Windows and right-click menus any page can open (lib/dialogs.svelte.js). -->
  {#if dialogs.request && inOrg}<RequestForm {...dialogs.request} onclose={() => (dialogs.request = null)} />{/if}
  {#if dialogs.menu}<div class="menus"><Menu {...dialogs.menu} width={innerWidth} height={innerHeight} onclose={() => (dialogs.menu = null)} /></div>{/if}
  <!-- Second step of a first start, after Discord. -->
  {#if view.session && view.telemetrySetup}<TelemetrySetup />{/if}
{:else if booted}
  <!-- Boot card done, saved session still coming back: a status plate instead of a blank window. -->
  <div class="restoring" data-tauri-drag-region><Scanning text="RESTORING" small="復元中" /></div>
{/if}
<Boot ondone={() => (booted = true)} />

<style>
  .menus {
    position: fixed;
    inset: 0;
    z-index: 50;
    pointer-events: none;
  }
  .menus > :global(*) {
    pointer-events: auto;
  }
  .restoring {
    height: 100vh;
    padding-top: calc(50vh - 60px);
    box-sizing: border-box;
  }
  .window {
    height: 100vh;
    display: flex;
    flex-direction: column;
    border: 1px solid rgba(255, 153, 0, 0.25);
  }
  .content {
    flex: 1;
    min-height: 0;
    display: flex;
    padding: 4px 10px 10px;
  }
  /* Intel docked under the page instead of on its right (settings.intelBottom). */
  .stacked {
    flex-direction: column;
  }
  main {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding-right: 2px;
  }
</style>
