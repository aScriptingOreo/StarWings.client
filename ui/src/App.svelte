<script>
  import { jump } from './lib/missions.svelte.js';
  import { tick, untrack } from 'svelte';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import WindowButtons from './hud/WindowButtons.svelte';
  import TitleBar from './pages/TitleBar.svelte';
  import SignIn from './pages/SignIn.svelte';
  import Pilot from './pages/Pilot.svelte';
  import OrgPicker from './pages/OrgPicker.svelte';
  import Pay from './pages/Pay.svelte';
  import Recap from './pages/Recap.svelte';
  import Stash from './pages/Stash.svelte';
  import Me from './pages/Me.svelte';
  import Org from './pages/Org.svelte';
  import Intel from './pages/Intel.svelte';
  import Ops from './pages/Ops.svelte';
  import Logistics from './pages/Logistics.svelte';
  import RequestForm from './pages/RequestForm.svelte';
  import Menu from './hud/Menu.svelte';
  import { dialogs, rightClick } from './lib/dialogs.svelte.js';
  import { followOps } from './lib/ops.svelte.js';
  import Fleet from './pages/Fleet.svelte';
  import Displays from './pages/Displays.svelte';
  import Settings from './pages/Settings.svelte';
  import Tools from './pages/Tools.svelte';
  import Database from './pages/Database.svelte';
  import StarMap from './pages/StarMap.svelte';
  import TelemetrySetup from './pages/TelemetrySetup.svelte';
  import RemoteCode from './pages/RemoteCode.svelte';
  import { link } from './lib/remote.svelte.js';
  import Boot from './pages/Boot.svelte';
  import Notice from './hud/Notice.svelte';
  import Scanning from './hud/Scanning.svelte';
  import { app, call, inTauri, popOut, popped, remembered, remember, remote } from './lib/store.svelte.js';
  import { show } from './lib/move.js';
  import { followLog } from './lib/marks.svelte.js';
  import { board, followBoard } from './lib/board.svelte.js';
  import { followDays, followSpot } from './lib/spot.svelte.js';
  import { followMarks, shareGoal } from './lib/goal.svelte.js';
  import { followRadio, shareRadio, followWings } from './lib/radio.svelte.js';
  import { followChat, followTarget, followVitals } from './lib/mentions.svelte.js';
  import { followVoice } from './lib/voice.svelte.js';
  import { followPay } from './lib/pay.svelte.js';
  import { followGilly, followGillyPay } from './lib/gilly.svelte.js';
  import { followFlight } from './lib/flight.svelte.js';
  import FirstFlight from './pages/FirstFlight.svelte';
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
    ['displays', 'DISPLAYS'],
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
    ['displays', 'DISPLAYS'],
  ];
  // The window prints in (lib/move.js `show`) once the boot card is done and the saved session is
  // back (`restoring`), so it opens straight on the remembered tab, ORG VIEW included. A slow
  // server gets RESTORE_WAIT after the boot card before the window opens anyway.
  const RESTORE_WAIT = 4000;
  let booted = $state(Boolean(popped)); // a tab's own window has no boot card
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
  // A tab's own window (`popped`) starts on that tab, and leaves what the main one remembers alone.
  let picked = $state(popped?.split('_')[0] ?? new URLSearchParams(location.search).get('tab') ?? remembered('tab', 'me'));
  // MISSIONS was a tab of its own until it moved into DATABASE.
  if (untrack(() => picked) === 'missions') {
    picked = 'database';
    jump.page = 'missions';
  }
  $effect(() => {
    if (!popped) remember('tab', picked);
  });
  nav('tab', () => picked, (next) => (show(), (picked = next)));
  // Other pages can send you to a tab (a contract line → its mission, lib/missions.svelte.js).
  $effect(() => {
    if (!jump.tab) return;
    show();
    picked = jump.tab;
    jump.tab = null;
  });
  $effect(followBoard);
  $effect(followDays);
  if (!popped) $effect(followPay); // another device counts for itself
  // Once is enough: these act for you, or make a sound, in the main window on the PC StarWing runs on.
  if (!remote && !popped) for (const follow of [followLog, followSpot, followMarks, shareGoal, followWings, followRadio, shareRadio, followChat, followTarget, followVitals, followOps, followVoice, followGilly, followGillyPay]) $effect(follow);
  // The radio and the settings are about the PC StarWing runs on: other devices don't get them.
  const here = ([id]) => !remote || (id !== 'radio' && id !== 'settings');
  // Right-click on a tab: a window of its own, for another screen. Not the radio (its audio runs in the main window) or the settings.
  const tabMenu = (event, id, label) => (id === 'radio' || id === 'settings' ? event.preventDefault() : rightClick(event, label, [{ text: 'POP OUT', run: () => popOut(id) }]));
  // Requests waiting for you show on the tab.
  let tabs = $derived((board.waiting ? TABS.map(([id, name]) => [id, id === 'logistics' ? `${name} (${board.waiting})` : name]) : TABS).filter(here));
  let inOrg = $derived(Boolean(view?.session && view.activeOrg));
  // Without an org only ME (the org picker) and these exist. A tab that needs the org
  // shows ME until the org is back (it isn't yet at startup), without forgetting the pick.
  let tab = $derived(!here([picked]) ? 'me' : inOrg || ['fleet', 'radio', 'tools', 'database', 'map', 'displays'].includes(picked) ? picked : 'me');
  $effect(() => view?.session && !locked && followFlight(tab));
  // Intel goes where there's room: beside the wings, or under them in a window higher than wide. On a phone it's a drawer.
  let [width, height] = $state([innerWidth, innerHeight]);
  let phone = $derived(width < 700);
  let stacked = $derived(Boolean(view?.settings.intelBottom) || phone || height > width);
  let linked = $derived(view?.wing && (view.activeOrg?.wingId || view.wing.orgView) ? view.wing.members.filter((member) => member.connected).length : null);

  // The org and settings tabs reload the roster.
  // Ctrl+R fetches game data again instead of reloading the window.
  // Back and forward: Alt+arrows and the mouse's side buttons, besides the title bar's.
  function side(event) {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    if (event.type === 'mouseup' && view?.session) go(event.button === 3 ? -1 : 1);
  }
  // A tab's own window has no title bar: the view's first line is what you drag it by.
  function drag(event) {
    if (!popped || !inTauri || event.button || event.clientY > 40 || event.target.closest('button, input, select, textarea, a, label, svg, canvas, [role]')) return;
    if (event.detail === 2) getCurrentWindow().toggleMaximize();
    else getCurrentWindow().startDragging();
  }
  function keydown(event) {
    if (event.altKey && !event.ctrlKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && view?.session) {
      event.preventDefault();
      go(event.key === 'ArrowLeft' ? -1 : 1);
    }
    if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'r' && !remote) {
      event.preventDefault();
      call('sync_data');
    }
    if (event.ctrlKey && !event.altKey && (event.code === 'Space' || event.key.toLowerCase() === 'f') && !event.defaultPrevented && view?.session && !locked) {
      event.preventDefault();
      search();
    }
  }
  /** Ctrl+F or Ctrl+Space: into the page's search box, again for its next one. A page without one sends you to DATABASE. */
  async function search() {
    const boxes = () => [...([...document.querySelectorAll('dialog[open]')].at(-1) ?? document).querySelectorAll('input[type="search"]')].filter((box) => box.checkVisibility() && !box.closest('[inert]'));
    if (!boxes().length && !popped && !document.querySelector('dialog[open]')) {
      show();
      picked = 'database';
      await tick();
    }
    const all = boxes();
    const box = all[(all.indexOf(document.activeElement) + 1) % all.length];
    box?.focus();
    box?.select();
  }
  // Signed in, but not sharing telemetry yet (`Core::sharing` in app/src/state.rs is the rule).
  let locked = $derived(Boolean(view?.session) && !view.sharing);
  let lastTab = untrack(() => tab);
  $effect(() => {
    if (tab !== lastTab && (tab === 'org' || tab === 'settings')) call('refresh_org');
    lastTab = tab;
  });
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} onkeydown={keydown} onmousedown={(event) => (side(event), drag(event))} onmouseup={side} />

{#if view}
  <div class="window">
    {#if popped}
      {#if !remote}<div class="corner"><WindowButtons /></div>{/if}
    {:else}
    <TitleBar title={inOrg ? view.activeOrg.name : null} {linked} onmenu={tabMenu} tabs={locked ? [] : inOrg ? tabs : view.session ? SOLO_TABS.filter(here) : []} bind:tab={() => tab, (next) => (show(), (picked = next))} />
    {/if}
    <div class="content" class:popped class:stacked={inOrg && tab === 'org' && stacked}>
      <main class:fills={tab === 'map'}>
        {#if popped && !remote && tab !== 'displays' && tab !== 'map' && !(tab === 'org' && !stacked && view.settings.intelOpen)}<div class="aside"></div>{/if}
        {#if view.message}<Notice text={view.message} color="var(--amber)" />{/if}
        {#if remote && link.at === 'lost'}<Notice text="No answer from your PC. Trying again…" color="var(--red)" />{/if}
        {#if remote && (!view.session || locked)}
          <Notice text="Sign in and set up telemetry on the PC StarWing runs on." color="var(--amber)" />
        {:else if popped && (!view.session || locked)}
          <Notice text="Sign in and set up telemetry in StarWing's main window." color="var(--amber)" />
        {:else if !view.session}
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
        {:else if tab === 'displays'}
          <Displays />
        {:else if tab === 'fleet'}
          <Fleet />
        {:else if tab === 'radio'}
          <Radio />
        {:else if !inOrg}
          <Pilot />
          <OrgPicker />
          <FirstFlight />
          <Pay />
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
      {#if inOrg && !locked && tab === 'org'}<Intel bottom={stacked} {phone} />{/if}
    </div>
  </div>
  <!-- Windows and right-click menus any page can open (lib/dialogs.svelte.js). -->
  {#if dialogs.request && inOrg}<RequestForm {...dialogs.request} onclose={() => (dialogs.request = null)} />{/if}
  {#if dialogs.menu}<div class="menus"><Menu {...dialogs.menu} width={innerWidth} height={innerHeight} onclose={() => (dialogs.menu = null)} /></div>{/if}
  <!-- Second step of a first start, after Discord. -->
  {#if !popped && view.session && view.telemetrySetup}<TelemetrySetup />{/if}
{:else if booted}
  <!-- Boot card done, saved session still coming back: a status plate instead of a blank window. -->
  <div class="restoring" data-tauri-drag-region><Scanning text="RESTORING" small="復元中" /></div>
{/if}
{#if remote && link.at === 'code'}<RemoteCode />{:else if !popped}<Boot ondone={() => (booted = true)} />{/if}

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
  /* A tab's own window: its buttons sit in the corner, and the view's first line stops short of them. */
  .corner {
    position: fixed;
    top: 6px;
    right: 8px;
    z-index: 40;
    background: var(--background);
  }
  .aside {
    float: right;
    width: 104px;
    height: 24px;
  }
  .content.popped {
    padding-top: 8px;
  }
  /* The map is all there is, less a notice's line. */
  main.fills {
    display: flex;
    flex-direction: column;
    padding: 0;
  }
  .popped > main.fills {
    --corner: 104px;
  }
  .popped:not(.stacked) > :global(aside),
  .popped:not(.stacked) > :global(.rail) {
    margin-top: 26px;
  }
  .content {
    flex: 1;
    min-height: 0;
    display: flex;
    padding: 4px 10px 10px;
  }
  /* Intel docked under the page instead of on its right (`stacked`). */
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
