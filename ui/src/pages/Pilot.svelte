<script>
  import Section from '../hud/Section.svelte';
  import LeaveButton from './LeaveButton.svelte';
  import { app, call } from '../lib/store.svelte.js';

  let view = $derived(app.view);
</script>

<Section title="PILOT">
  <div class="row">
    {#if view.activeOrg}
      <LeaveButton title="Disconnect from this organization" onclick={() => call('select_org', { orgId: null })} />
    {/if}
    <span class="name">{view.session.name.toUpperCase()}</span>
    <span class="spacer"></span>
    <button disabled={view.busy} title="Refresh organizations" onclick={() => call('refresh_profile')}>Refresh</button>
    <button onclick={() => call('sign_out')}>Sign out</button>
  </div>
</Section>

<style>
  .name {
    font-size: 19px;
  }
  .spacer {
    flex: 1;
  }
</style>
