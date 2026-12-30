<script>
  import { shown as figure, slots } from '../lib/loadout.js';
  import { duel, pierce, simulate } from '../lib/power.js';
  import { remember, remembered } from '../lib/store.svelte.js';

  /** BUILD's VERSUS panel: this fit against another vehicle as it comes, both ways: who gets through, and how fast. */
  let { sim, vehicle, list, parts } = $props();

  let id = $state(remembered('buildTarget', 'aegs-gladius'));
  let all = $state(remembered('buildTargetAll', true));
  $effect(() => remember('buildTarget', id));
  $effect(() => remember('buildTargetAll', all));
  let foes = $derived(list.filter((other) => other.ports && other.vital));
  let foe = $derived(foes.find((other) => other.id === id) ?? foes[0] ?? null);
  let theirs = $derived(foe ? simulate(foe, slots(foe, parts)) : null);
  const firing = (from) => from.guns.filter((gun) => gun.seat !== 'pdc' && (all || gun.seat === 'pilot'));
  let you = $derived(theirs && duel(firing(sim), theirs, foe));
  let them = $derived(theirs && duel(firing(theirs), sim, vehicle));
  // Each kind of gun once.
  let guns = $derived([...new Map(firing(sim).map((gun) => [gun.part, gun])).values()]);
  const time = (value) => (value == null ? 'never' : value < 60 ? `${figure(value)} s` : `${Math.floor(value / 60)} min ${Math.round(value % 60)} s`);
  const LOST = 'Not within ten minutes';
</script>

{#if foe}
  <div class="pick">
    <select value={foe.id} onchange={(event) => (id = event.currentTarget.value)}>
      {#each foes as other (other.id)}<option value={other.id}>{other.text.name}</option>{/each}
    </select>
    <button class:on={!all} onclick={() => (all = false)}>PILOT</button>
    <button class:on={all} title="Turrets too, on both sides" onclick={() => (all = true)}>EVERYONE</button>
  </div>
  <div class="sides">
    <div class="side" title={you.kill == null ? LOST : null}><b>{time(you.kill)}</b><span>YOU KILL THEM</span><i>{you.shield ? `shield down in ${time(you.shield)}` : ' '}</i></div>
    <div class="side bad" title={them.kill == null ? LOST : null}><b>{time(them.kill)}</b><span>THEY KILL YOU</span><i>{them.shield ? `shield down in ${time(them.shield)}` : ' '}</i></div>
  </div>
  {#each guns as gun (gun.part)}
    {@const up = pierce(gun, theirs)}
    {@const down = pierce(gun, theirs, false)}
    {#if down}
      <div class="gun">
        <span class="name">{gun.part.text.name}</span>
        <span class={up.pierces ? 'good' : 'no'} title="{figure(up.through)} a shot gets past the shield; their armour turns away anything under {figure(up.need)}">{up.pierces ? 'HITS HULL THROUGH SHIELD' : up.through ? 'TOO WEAK THROUGH SHIELD' : 'SHIELD STOPS IT'}</span>
        <span class={down.pierces ? 'good' : 'no'} title="{figure(down.through)} a shot against {figure(down.need)}">{down.pierces ? 'PIERCES ARMOR' : 'ARMOR TURNS IT AWAY'}</span>
      </div>
    {/if}
  {:else}
    <p class="note">No guns firing.</p>
  {/each}
  <p class="note">Estimate: every shot hits, on the part that kills the ship. {foe.text.name} as it comes, its power dealt by us.</p>
{/if}

<style>
  .pick {
    display: flex;
    gap: 4px;
  }
  select {
    flex: 1;
    min-width: 0;
  }
  button {
    padding: 1px 9px;
    font-size: 12px;
    color: var(--grey);
    border-color: var(--line);
    background: transparent;
  }
  button.on {
    color: #000;
    background: var(--orange);
  }
  .sides {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    margin: 6px 0;
  }
  .side {
    padding: 3px 6px;
    border-left: 2px solid var(--green);
    background: var(--field);
  }
  .side.bad {
    border-color: var(--red);
  }
  .side b {
    display: block;
    font-size: 19px;
    color: var(--white);
  }
  .side span {
    font-size: 10px;
    color: var(--green);
  }
  .side.bad span {
    color: var(--red);
  }
  .side i {
    display: block;
    font-style: normal;
    font-size: 11px;
    color: var(--grey);
  }
  .gun {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0 8px;
    padding: 2px 0;
    font-size: 11px;
    border-top: 1px solid rgba(255, 153, 0, 0.15);
  }
  .name {
    flex: 1 0 100%;
    font-size: 13px;
    color: var(--white);
  }
  .good {
    color: var(--green);
  }
  .no {
    color: var(--amber);
  }
  .note {
    margin: 4px 0 0;
    font-size: 11px;
    color: var(--grey);
  }
</style>
