<script>
  import Tag from '../hud/Tag.svelte';
  import Row from '../hud/Row.svelte';
  import Cards from '../hud/Cards.svelte';
  import Notice from '../hud/Notice.svelte';
  import { app } from '../lib/store.svelte.js';
  import { shipGroups } from '../lib/hud.js';

  /** You plus wingmates in game, one line each (or full cards when "Detailed overlay" is on). */
  let { background } = $props();

  let view = $derived(app.view);
  let org = $derived(view.activeOrg);
  let wing = $derived(view.wing);
  // Pushed over the wing link (members can't load the org), else from the org roster.
  let wingColor = $derived(
    [...(wing?.wings ?? []), ...(view.org?.wings ?? [])].find((w) => w.id === org?.wingId)?.color ?? 'var(--orange)',
  );

  // The overlay is for flying: you, plus wingmates in game sending telemetry, in your own wing.
  let people = $derived.by(() => {
    const people = view.local.hud
      ? [{ key: 'you', name: 'YOU', hud: view.local.hud, status: '', presence: view.local.presence }]
      : [];
    if (wing?.connection === 'connected') {
      for (const member of wing.members) {
        if (member.memberId === view.ownId || !member.connected || !member.hud) continue;
        if (wing.orgView && member.wingId !== org?.wingId) continue;
        people.push({ key: member.memberId, name: member.displayName, hud: member.hud, status: '', presence: member.presence, stale: member.stale });
      }
    }
    return people;
  });
</script>

<div class="wing">
  <div class="header">
    <Tag text="STARWING" color="var(--orange)" size={15} />
    {#if org?.wingName}<span class="name" style:color={wingColor}>{org.wingName.toUpperCase()}</span>{/if}
    <span class="line"></span>
    {#if wing}
      {@const linked = wing.members.filter((member) => member.connected).length}
      <span class="linked" style:color={linked > 0 ? 'var(--green)' : 'var(--grey)'}>{linked} LINKED</span>
    {/if}
  </div>
  {#if view.settings.overlayDetailed}
    <Cards {people} {background} column appearing />
  {:else}
    {#each shipGroups(people) as group (group[0].key)}
      {#each group as person, position (person.key)}
        <!-- Your own row never warns about your own shard. -->
        <Row name={person.name} hud={person.hud} presence={person.presence} {background}
          myShard={person.key === 'you' ? null : view.local.presence.shard} crew={position > 0} stale={person.stale} />
      {/each}
    {/each}
  {/if}
  {#if wing && wing.connection !== 'connected'}
    <Notice text="WING LINK UNAVAILABLE" color="var(--red)" {background} />
  {:else if wing && !wing.members.length}
    <Notice text="AWAITING WING MEMBERS…" color="var(--amber)" {background} />
  {/if}
</div>

<style>
  .wing {
    width: max-content;
    min-width: 280px;
    max-width: 1100px;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 2px;
  }
  .name {
    font-size: 15px;
  }
  .line {
    flex: 1;
    min-width: 20px;
    height: 1px;
    background: rgba(255, 153, 0, 0.5);
  }
  .linked {
    font-size: 12px;
  }
</style>
