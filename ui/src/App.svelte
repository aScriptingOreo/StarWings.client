<script>
  import { untrack } from 'svelte';
  import TitleBar from './pages/TitleBar.svelte';
  import SignIn from './pages/SignIn.svelte';
  import Pilot from './pages/Pilot.svelte';
  import OrgPicker from './pages/OrgPicker.svelte';
  import Me from './pages/Me.svelte';
  import Org from './pages/Org.svelte';
  import Intel from './pages/Intel.svelte';
  import Settings from './pages/Settings.svelte';
  import TelemetrySetup from './pages/TelemetrySetup.svelte';
  import Boot from './pages/Boot.svelte';
  import Notice from './hud/Notice.svelte';
  import { app, call, recall, keep } from './lib/store.svelte.js';
  import { show } from './lib/move.js';

  const TABS = [
    ['me', 'ME'],
    ['org', 'ORG VIEW'],
    ['settings', 'SETTINGS'],
  ];
  // The window prints in (lib/move.js `show`) once the boot card is done and the first view is in.
  let booted = $state(false);
  let live = $state(false);
  $effect(() => {
    if (app.view && booted && !live) {
      show();
      live = true;
    }
  });
  let view = $derived(live ? app.view : null);
  // `?tab=org` opens a tab directly (handy for previews).
  let tab = $state(new URLSearchParams(location.search).get('tab') ?? recall('tab', 'me'));
  $effect(() => keep('tab', tab));
  let inOrg = $derived(Boolean(view?.session && view.activeOrg));
  let linked = $derived(view?.wing ? view.wing.members.filter((member) => member.connected).length : null);

  // Opening an org shows ME first; the org and settings tabs reload the roster.
  $effect(() => {
    if (view && !inOrg) tab = 'me';
  });
  let lastTab = untrack(() => tab);
  $effect(() => {
    if (tab !== lastTab && tab !== 'me') call('refresh_org');
    lastTab = tab;
  });
</script>

{#if view}
  <div class="window">
    <TitleBar title={inOrg ? view.activeOrg.name : null} {linked} tabs={inOrg ? TABS : []} bind:tab={() => tab, (next) => (show(), (tab = next))} />
    <div class="content" class:stacked={inOrg && tab === 'org' && view.settings.intelBottom}>
      <main>
        {#if view.message}<Notice text={view.message} color="var(--amber)" />{/if}
        {#if !view.session}
          <SignIn />
          <Settings />
        {:else if !inOrg}
          <Pilot />
          <OrgPicker />
        {:else if tab === 'me'}
          <Me />
        {:else if tab === 'org'}
          <Org />
        {:else}
          <Settings />
        {/if}
      </main>
      {#if inOrg && tab === 'org'}<Intel />{/if}
    </div>
  </div>
  {#if view.telemetrySetup}<TelemetrySetup />{/if}
{/if}
<Boot ondone={() => (booted = true)} />

<style>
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
