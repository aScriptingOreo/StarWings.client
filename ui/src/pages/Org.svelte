<script>
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import Contracts from '../hud/Contracts.svelte';
  import Cards from '../hud/Cards.svelte';
  import WingBody from './WingBody.svelte';
  import { arrive, leave, fold } from '../lib/move.js';
  import MemberControls from './MemberControls.svelte';
  import ManageWing from './ManageWing.svelte';
  import { app, call, remembered, remember } from '../lib/store.svelte.js';
  import { seesOrg, groupContracts } from '../lib/hud.js';

  /** Wings with live pilot cards, plus the management controls your role allows. */
  let view = $derived(app.view);
  let details = $derived(view.org);
  let wing = $derived(view.wing);
  let live = (memberId) => wing?.members.find((row) => row.memberId === memberId);
  let newWing = $state('');
  // Folds and switches are remembered across restarts.
  let collapsed = $state(remembered('collapsedWings', {}));
  $effect(() => remember('collapsedWings', collapsed));
  let unassignedTelemetry = $state(remembered('unassignedTelemetry', true));
  $effect(() => remember('unassignedTelemetry', unassignedTelemetry));

  /** Roster members as card people, with live telemetry where there is some. */
  const people = (members) =>
    members.map((member) => {
      const row = live(member.memberId);
      return {
        key: member.memberId,
        member,
        wing: member.wingId ?? null,
        name: member.displayName ?? row?.displayName ?? 'Awaiting Discord sign-in',
        hud: row?.connected ? row.hud : null,
        status: row?.connected ? 'LINKED' : 'OFFLINE',
        presence: row?.presence,
        missions: row?.connected ? row.missions : [],
        stale: Boolean(row?.stale),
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
      stale: Boolean(row.stale),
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
    {@const id = group.wing?.id ?? 'unassigned'}
    {@const inGame = group.people.filter((p) => p.hud).length}
    {@const linked = group.people.filter((p) => p.status === 'LINKED').length}
    {@const contracts = groupContracts(group.people).length}
    {#snippet telemetrySwitch()}
      <label class="switch" title="Show or hide telemetry for unassigned players">
        <input type="checkbox" bind:checked={unassignedTelemetry} />
        <span class="label">TELEMETRY</span>
      </label>
    {/snippet}
    <Section
      title={group.title}
      accent={accent(group)}
      open={!collapsed[id]}
      ontoggle={() => (fold(), (collapsed[id] = !collapsed[id]))}
      actions={group.wing ? undefined : telemetrySwitch}
    >
      {#snippet stats()}
        <span><span class="label">PILOTS</span> {group.people.length}</span>
        <span><span class="label">LINKED</span> <span class:green={linked}>{linked}</span></span>
        <span><span class="label">IN GAME</span> <span class:green={inGame}>{inGame}</span></span>
        {#if contracts}<span><span class="label">CONTRACTS</span> {contracts}</span>{/if}
      {/snippet}
      {#if group.wing}
        <WingBody people={group.people} moving id={group.wing.id}>
          {#snippet extra(person)}<MemberControls {details} member={person.member} />{/snippet}
        </WingBody>
        <Contracts people={group.people} />
      {:else if unassignedTelemetry}
        <!-- No shard / idle split here: unassigned people are a to-do list, not a formation. -->
        <Cards people={group.people} moving>
          {#snippet extra(person)}<MemberControls {details} member={person.member} />{/snippet}
        </Cards>
      {:else}
        {#each group.people as person (person.key)}
          <div class="compact" data-typed in:arrive|global={{ key: person.key, caret: true }} out:leave|global={{ key: person.key, caret: true }}>
            <span class="dot" class:on={person.status === 'LINKED'}></span>
            <span class="name">{person.name}</span>
            <MemberControls {details} member={person.member} />
          </div>
        {/each}
      {/if}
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
  .green {
    color: var(--green);
  }
  .switch {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }
  .switch input {
    appearance: none;
    position: relative;
    width: 26px;
    height: 12px;
    margin: 0;
    padding: 0;
    border: 1px solid var(--grey);
    background: var(--background);
    cursor: pointer;
  }
  .switch input::after {
    content: '';
    position: absolute;
    top: 1px;
    left: 1px;
    width: 10px;
    height: 8px;
    background: var(--grey);
    transition: left 0.12s;
  }
  .switch input:checked {
    border-color: var(--green);
  }
  .switch input:checked::after {
    left: 13px;
    background: var(--green);
  }
  .compact {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 0;
    border-bottom: 1px solid color-mix(in srgb, var(--grey) 25%, transparent);
  }
  .compact :global(.controls) {
    margin: 0 0 0 auto;
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--grey);
  }
  .dot.on {
    background: var(--green);
  }
  .name {
    font-size: 15px;
  }
  p {
    margin: 4px 0;
    color: var(--grey);
  }
</style>
