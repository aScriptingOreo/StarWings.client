<script>
  import Section from '../hud/Section.svelte';
  import Status from '../hud/Status.svelte';
  import Contracts from '../hud/Contracts.svelte';
  import Card from '../hud/Card.svelte';
  import PilotRow from '../hud/PilotRow.svelte';
  import WingBody from './WingBody.svelte';
  import WingRoster from './WingRoster.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import { arrive, leave, fold, show } from '../lib/move.js';
  import MemberControls from './MemberControls.svelte';
  import { painterOf } from '../lib/target.js';
  import { app, call, orgAct, remembered, remember } from '../lib/store.svelte.js';
  import { seesOrg, groupContracts, placeText, trouble } from '../lib/hud.js';
  import { nav } from '../lib/nav.svelte.js';
  import { plain } from '../lib/markup.js';

  /** Wings with live pilot cards, plus the management controls your role allows. */
  let view = $derived(app.view);
  let details = $derived(view.org);
  let wing = $derived(view.wing);
  let live = (memberId) => wing?.members.find((row) => row.memberId === memberId);
  let newWing = $state('');
  let creating = $state(false);
  // Folds and switches are remembered across restarts.
  let collapsed = $state(remembered('collapsedWings', {}));
  $effect(() => remember('collapsedWings', collapsed));

  // Admins and ops see everyone: a line per pilot (WingRoster), wings side by side, these pilots' cards open; or a card each (`cards`).
  let everyone = $derived(Boolean(details && seesOrg(details.you.role)));
  let opened = $state([]);
  const open = (key) => (opened = opened.includes(key) ? opened.filter((one) => one !== key) : [...opened, key]);
  let cards = $state(remembered('orgCards', false));
  $effect(() => remember('orgCards', cards));
  let filter = $state('');
  let onlyTrouble = $state(false);
  nav('org', () => ({ opened, onlyTrouble }), (was) => ({ opened, onlyTrouble } = was));
  let words = $derived(filter.toLowerCase().split(/\s+/).filter(Boolean));
  let filtering = $derived(onlyTrouble || words.length > 0);
  const matches = (person, title) => {
    if (onlyTrouble && !trouble(person.hud)) return false;
    const text = [person.name, title, plain(person.hud?.model ?? person.hud?.activity ?? ''), person.hud && placeText(person.presence?.place, person.presence?.placeCode)].join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  };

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
  function create() {
    if (!newWing.trim()) return;
    orgAct({ type: 'createWing', name: newWing.trim() });
    newWing = '';
    creating = false;
  }
  let all = $derived(groups.flatMap((group) => group.people));
  let totals = $derived([
    ['PILOTS', all.length],
    ['LINKED', all.filter((one) => one.status === 'LINKED').length],
    ['IN GAME', all.filter((one) => one.hud).length],
  ]);
  let troubled = $derived(all.filter((one) => trouble(one.hud)).length);
  let shown = $derived(
    filtering ? groups.map((group) => ({ ...group, whole: group.people, people: group.people.filter((one) => matches(one, group.title)) })).filter((group) => group.people.length) : groups,
  );
  // Wings go to the shortest column by roster, not by who is on or matches: a wing must not jump to
  // another column when someone logs in or a filter is typed.
  const COLUMN = 440;
  let width = $state(document.querySelector('main')?.clientWidth || innerWidth);
  let count = $derived(everyone ? Math.max(1, Math.floor(width / COLUMN)) : 1);
  let columns = $derived.by(() => {
    const wings = groups.filter((group) => group.wing);
    const lists = Array.from({ length: Math.min(count, Math.max(1, wings.length)) }, () => ({ rows: 0, ids: [] }));
    for (const { wing, people } of wings) {
      const list = lists.reduce((least, one) => (one.rows < least.rows ? one : least));
      list.ids.push(wing.id);
      list.rows += people.length + 3; // its title, shard and switches
    }
    return lists.map(({ ids }) => shown.filter((group) => ids.includes(group.wing?.id)));
  });
  let unassigned = $derived(shown.find((group) => !group.wing));
  // Whoever is in game has something on their card.
  let openable = $derived(shown.flatMap(({ people }) => people.filter((one) => one.hud).map((one) => one.key)));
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

{#snippet paints(wingId)}
  {@const painter = painterOf(view, wingId)}
  {#if painter}<Status label="TARGET PAINTER" value={painter.memberId === view.ownId ? 'YOU' : painter.displayName.toUpperCase()} color="var(--red)" />{/if}
{/snippet}

<div class="toolbar">
  {#if everyone}
    {#each totals as [label, value] (label)}<span class="total"><b class:green={value && label !== 'PILOTS'}>{value}</b><span class="label">{label}</span></span>{/each}
    <button class="trouble" class:some={troubled} aria-pressed={onlyTrouble} disabled={!troubled && !onlyTrouble} title="Down, hull or health low, or a system failing" onclick={() => (onlyTrouble = !onlyTrouble)}>
      {troubled} IN TROUBLE
    </button>
    <input type="search" bind:value={filter} placeholder="Pilot, ship, place or wing" aria-label="Filter pilots" />
    <Tabs tabs={[['compact', 'COMPACT'], ['cards', 'CARDS']]} tab={cards ? 'cards' : 'compact'} size={13} onselect={(id) => (show(), (cards = id === 'cards'))} />
    {#if !cards}
      <button disabled={openable.every((key) => opened.includes(key))} onclick={() => ((opened = openable), (collapsed = {}))}>EXPAND ALL</button>
      <button disabled={!opened.length} onclick={() => (opened = [])}>COLLAPSE ALL</button>
    {/if}
    <span class="spacer"></span>
    {#if creating}
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:value={newWing} placeholder="Wing name" autofocus onkeydown={(event) => event.key === 'Enter' && create()} />
      <button disabled={!newWing.trim()} onclick={create}>CREATE</button>
      <button onclick={() => (creating = false)}>CANCEL</button>
    {:else}
      <button onclick={() => (creating = true)}>NEW WING</button>
    {/if}
  {/if}
  <button disabled={view.orgLoading} onclick={() => call('refresh_org')}>REFRESH</button>
</div>

{#if !details}
  <!-- Plain members can't load the org roster; show their wing from the live link. -->
  <Section title="YOUR WING">
    {#if !view.activeOrg.wingId}
      <!-- Members see nothing of the org until an admin or commander gives them a wing. -->
      <Status label="WING" value="AWAITING ASSIGNMENT" color="var(--amber)" />
      <p>An admin or wing commander will assign you. Your wing shows up here on its own.</p>
    {:else if ownWing.length}
      {@render paints(view.activeOrg.wingId)}
      <WingBody people={ownWing} />
      <Contracts people={ownWing} />
    {:else}
      <Status label="WING" value={view.orgLoading ? 'LOADING…' : 'NO LIVE DATA'} color="var(--grey)" />
    {/if}
  </Section>
{:else}
  {#snippet groupStats(group)}
    {@const whole = group.whole ?? group.people}
    {@const inGame = whole.filter((p) => p.hud).length}
    {@const bad = whole.filter((p) => trouble(p.hud)).length}
    {@const contracts = groupContracts(whole).length}
    {#if bad}<span class="bad">{bad} IN TROUBLE</span>{/if}
    <span><span class="label">IN GAME</span> <span class:green={inGame}>{inGame}</span>/{whole.length}</span>
    {#if contracts && !everyone}<span><span class="label">CONTRACTS</span> {contracts}</span>{/if}
  {/snippet}
  <div class="columns" bind:clientWidth={width}>
    {#each columns as column, at (at)}
      <div class="column">
        {#each column as group (group.wing.id)}
          {@const id = group.wing.id}
          <Section title={group.title} accent={accent(group)} open={filtering || !collapsed[id]} ontoggle={() => (fold(), (collapsed[id] = !collapsed[id]))}>
            {#snippet stats()}{@render groupStats(group)}{/snippet}
            {@render paints(id)}
            {#if everyone}
              <WingRoster wing={group.wing} people={group.people} {details} {opened} {cards} onopen={open} all={filtering} />
            {:else}
              <WingBody people={group.people} moving {id}>
                {#snippet extra(person)}<MemberControls {details} member={person.member} />{/snippet}
              </WingBody>
              <Contracts people={group.people} />
            {/if}
          </Section>
        {/each}
      </div>
    {/each}
  </div>
  {#if unassigned}
    <Section title={unassigned.title} accent={accent(unassigned)} open={filtering || !collapsed.unassigned} ontoggle={() => (fold(), (collapsed.unassigned = !collapsed.unassigned))}>
      {#snippet stats()}{@render groupStats(unassigned)}{/snippet}
      <!-- A to-do list, not a formation: everyone, with the control that gives them a wing. -->
      <div class="todo">
        {#each unassigned.people as person (person.key)}
          <div data-key={person.key} in:arrive|global={{ key: person.key, caret: true }} out:leave|global={{ key: person.key, caret: true }}>
            <PilotRow {person} open={opened.includes(person.key)} onpick={() => open(person.key)}>
              {#snippet extra()}<MemberControls {details} member={person.member} />{/snippet}
            </PilotRow>
            {#if opened.includes(person.key)}<Card name={person.name} hud={person.hud} status={person.status} presence={person.presence} stale={person.stale} />{/if}
          </div>
        {/each}
      </div>
    </Section>
  {/if}
  {#if filtering && !shown.length}<p>Nobody matches.</p>{/if}
{/if}

<style>
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
    margin-bottom: 4px;
  }
  .total {
    display: inline-flex;
    align-items: baseline;
    gap: 5px;
  }
  .total b {
    font-size: 24px;
    line-height: 1.1;
    font-weight: 600;
    color: var(--white);
  }
  .total b.green,
  .green {
    color: var(--green);
  }
  .trouble.some {
    border-color: var(--red);
    color: var(--red);
  }
  .trouble[aria-pressed='true'] {
    background: var(--red);
    color: #000;
  }
  .bad {
    color: var(--red);
  }
  .spacer {
    flex: 1;
  }
  input {
    width: 220px;
  }
  .columns {
    display: flex;
    gap: 6px;
    align-items: flex-start;
  }
  .column {
    flex: 1;
    min-width: 0;
  }
  .todo {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(420px, 100%), 1fr));
    gap: 0 14px;
    align-items: start;
  }
  p {
    margin: 4px 0;
    color: var(--grey);
  }
</style>
