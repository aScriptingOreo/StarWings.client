<script>
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import Tag from '../hud/Tag.svelte';
  import Card from '../hud/Card.svelte';
  import Feed from '../hud/Feed.svelte';
  import Contracts from '../hud/Contracts.svelte';
  import LeaveButton from './LeaveButton.svelte';
  import LinkStatus from './LinkStatus.svelte';
  import { app, call, nameOf } from '../lib/store.svelte.js';
  import { ROLE_LABELS } from '../lib/hud.js';

  let view = $derived(app.view);
  let org = $derived(view.activeOrg);
  let wing = $derived(view.wing);
  let feed = $derived(
    (wing?.feed ?? []).slice(-10).reverse().map((entry) => ({ name: nameOf(wing, entry.memberId), event: entry.event })),
  );
  let accent = $derived(
    wing?.connection === 'connected'
      ? 'var(--green)'
      : wing?.connection === 'offline' || wing?.connection === 'replaced'
        ? 'var(--red)'
        : 'var(--amber)',
  );
</script>

<Section title="PILOT">
  <div class="row">
    <LeaveButton title="Disconnect from this organization" onclick={() => call('select_org', { orgId: null })} />
    <span class="name">{view.session.name.toUpperCase()}</span>
    <Tag text={ROLE_LABELS[org.role]} color="var(--amber)" size={12} />
  </div>
  {#if org.wingName}
    <Status label="WING" value={org.wingName.toUpperCase()} color="var(--green)" />
  {:else}
    <Status label="WING" value="AWAITING ASSIGNMENT" color="var(--amber)" />
  {/if}
</Section>

<Card name="YOU" hud={view.local.hud} status="NO GAME DATA" presence={view.local.presence}>
  {#if !view.local.hud}
    <Status label="GAME FEED" value="AWAITING 127.0.0.1:2942" color="var(--grey)" />
  {/if}
  <Contracts people={[{ name: 'YOU', missions: view.local.missions }]} />
</Card>

<Feed entries={feed} times />

<Section title="WING LINK" {accent}>
  <LinkStatus {wing} />
</Section>

<style>
  .name {
    font-size: 19px;
  }
</style>
