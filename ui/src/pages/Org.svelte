<script>
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import Contracts from '../hud/Contracts.svelte';
  import WingBody from './WingBody.svelte';
  import MemberControls from './MemberControls.svelte';
  import ManageWing from './ManageWing.svelte';
  import { app, call } from '../lib/store.svelte.js';
  import { seesOrg } from '../lib/hud.js';

  /** Wings with live pilot cards, plus the management controls your role allows. */
  let view = $derived(app.view);
  let details = $derived(view.org);
  let wing = $derived(view.wing);
  let live = (memberId) => wing?.members.find((row) => row.memberId === memberId);
  let newWing = $state('');

  /** Roster members as card people, with live telemetry where there is some. */
  const people = (members) =>
    members.map((member) => {
      const row = live(member.memberId);
      return {
        key: member.memberId,
        member,
        name: member.displayName ?? row?.displayName ?? 'Awaiting Discord sign-in',
        hud: row?.connected ? row.hud : null,
        status: row?.connected ? 'LINKED' : 'OFFLINE',
        presence: row?.presence,
        missions: row?.connected ? row.missions : [],
      };
    });

  let groups = $derived.by(() => {
    if (!details) return [];
    const you = details.you;
    const shown = details.wings.filter((w) => seesOrg(you.role) || you.wingId === w.id);
    const groups = shown.map((w) => ({ title: w.name.toUpperCase(), wing: w, people: people(details.members.filter((m) => m.wingId === w.id)) }));
    const unassigned = people(details.members.filter((m) => !m.wingId));
    if (unassigned.length) groups.push({ title: 'UNASSIGNED', wing: null, people: unassigned });
    return groups;
  });
  const accent = ({ wing, people }) =>
    !wing ? 'var(--grey)' : (wing.color ?? (people.some((p) => p.status === 'LINKED') ? 'var(--green)' : 'var(--orange)'));
  let ownWing = $derived(
    (wing?.members ?? []).map((row) => ({
      key: row.memberId,
      name: row.displayName,
      hud: row.connected ? row.hud : null,
      status: row.connected ? 'LINKED' : 'OFFLINE',
      presence: row.presence,
      missions: row.connected ? row.missions : [],
    })),
  );
</script>

<div class="toolbar">
  <button disabled={view.orgLoading} onclick={() => call('refresh_org')}>Refresh</button>
</div>

{#if !details}
  <!-- Plain members can't load the org roster; show their wing from the live link. -->
  <Section title="YOUR WING">
    {#if !view.activeOrg.wingId}
      <!-- Members see nothing of the org until an admin or commander gives them a wing. -->
      <Status label="WING" value="AWAITING ASSIGNMENT" color="var(--amber)" />
      <p>An admin or wing commander will assign you. Your wing shows up here on its own.</p>
    {:else if ownWing.length}
      <WingBody people={ownWing} />
      <Contracts people={ownWing} />
    {:else}
      <Status label="WING" value={view.orgLoading ? 'LOADING…' : 'NO LIVE DATA'} color="var(--grey)" />
    {/if}
  </Section>
{:else}
  {#if seesOrg(details.you.role)}
    <Section title="NEW WING">
      <div class="row">
        <input bind:value={newWing} placeholder="Wing name" />
        <button
          disabled={!newWing.trim()}
          onclick={() => {
            call('org_action', { action: { type: 'createWing', name: newWing.trim() } });
            newWing = '';
          }}>Create wing</button>
      </div>
    </Section>
  {/if}
  {#each groups as group (group.wing?.id ?? 'unassigned')}
    <Section title={group.title} accent={accent(group)}>
      <WingBody people={group.people}>
        {#snippet extra(person)}<MemberControls {details} member={person.member} />{/snippet}
      </WingBody>
      <Contracts people={group.people} />
      {#if group.wing && seesOrg(details.you.role)}
        {#key group.wing.id + group.wing.name}<ManageWing wing={group.wing} />{/key}
      {/if}
    </Section>
  {/each}
{/if}

<style>
  .toolbar {
    margin-bottom: 4px;
  }
  input {
    width: 220px;
  }
  p {
    margin: 4px 0;
    color: var(--grey);
  }
</style>
