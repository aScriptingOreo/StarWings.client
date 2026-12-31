<script>
  import { placeText } from '../lib/hud.js';
  import Rich from '../hud/Rich.svelte';
  import Section from '../hud/Section.svelte';
  import Tag from '../hud/Tag.svelte';
  import { hauls } from '../lib/board.js';
  import { openMission, missionPack, missionsFor } from '../lib/missions.svelte.js';
  import { app } from '../lib/store.svelte.js';

  // Hauls: everyone's cargo contracts by where they go.
  let stops = $derived(hauls(app.view.wing?.members ?? []));
  const shipOf = (member) => member.hud?.model ?? (member.connected ? 'on foot' : 'offline');
  /** Nobody else at the same place: an escort would have to come to them. */
  const alone = (member) => !(app.view.wing?.members ?? []).some((other) => other !== member && other.connected && other.presence?.placeCode && other.presence.placeCode === member.presence?.placeCode);
  const found = (title) => missionPack() && missionsFor(missionPack(), title)[0];
</script>

<Section title="HAULS">
  {#snippet stats()}{stops.reduce((sum, stop) => sum + stop.runs.length, 0)} {app.view.wing?.orgView ? 'in the org' : 'in your wing'}{/snippet}
  {#each stops as { to, runs, carriers } (to)}
    <div class="stop">
      <span>TO <b>{to ?? 'SOMEWHERE THE CONTRACT DOESN\'T SAY'}</b></span>
      {#if to && carriers > 1}<Tag text="{carriers} GOING THERE" color="var(--green)" size={11} />{/if}
    </div>
    {#each runs as { member, mission, from, cargo, done, total } (member.memberId + mission.id)}
      <div class="row">
        <b>{member.memberId === app.view.ownId ? 'You' : member.displayName}</b>
        <span>{shipOf(member)}</span>
        <span class="dim">{from ? `from ${from}` : placeText(member.presence?.place, member.presence?.placeCode)}</span>
        {#if cargo}<span>{total != null ? `${done}/${total} SCU ` : ''}{cargo}</span>{/if}
        {#if found(mission.title)}<button class="name grow dim" title="Open in MISSIONS" onclick={() => openMission(found(mission.title))}><Rich text={mission.title} /></button>
        {:else}<span class="grow dim"><Rich text={mission.title} /></span>{/if}
        {#if member.connected && alone(member)}<Tag text="NO ESCORT NEAR" color="var(--amber)" size={11} />{/if}
      </div>
    {/each}
  {:else}
    <p class="dim">Nobody {app.view.wing?.orgView ? 'in the org' : 'in your wing'} has a hauling contract. They show here on their own once accepted in game.</p>
  {/each}
</Section>

<style>
  .row,
  .stop {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 12px;
    padding: 3px 4px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    font-size: 14px;
  }
  .stop b {
    color: var(--white);
  }
  .name {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: left;
  }
  .name.dim {
    color: var(--grey);
  }
  .name:hover {
    color: var(--amber);
  }
  .stop {
    margin-top: 4px;
    color: var(--orange);
    letter-spacing: 0.04em;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .dim {
    color: var(--grey);
  }
  p.dim {
    margin: 4px;
    font-size: 13px;
  }
</style>
