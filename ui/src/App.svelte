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
  import { hush } from './lib/move.js';

  const TABS = [
    ['me', 'ME'],
    ['org', 'ORG VIEW'],
    ['settings', 'SETTINGS'],
  ];
  let view = $derived(app.view);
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
    <TitleBar title={inOrg ? view.activeOrg.name : null} {linked} tabs={inOrg ? TABS : []} bind:tab={() => tab, (next) => (hush(), (tab = next))} />
    <div class="content">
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
<Boot />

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
  main {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding-right: 2px;
  }
</style>
