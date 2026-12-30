<script>
  import { shown as figure } from '../lib/loadout.js';

  /**
   * BUILD's FIREPOWER, DEFENSE and FLIGHT panels, one at a time (`show`), for a fit as `summed` (lib/power.js)
   * gives it, beside what the ship does stock.
   */
  let { show, sum, stock, vehicle, free = false, onfree } = $props();
  let sim = $derived(sum.sim);

  const SEATS = { pilot: 'PILOT', crew: 'TURRETS', remote: 'REMOTE', pdc: 'POINT DEFENSE' };
  const KINDS = { phys: 'PHYS', energy: 'ENERGY', dist: 'DIST' };
  const percent = (value) => `${Math.round(value * 100)}%`;
  // The same gun in the same seat is one line.
  let guns = $derived.by(() => {
    const out = new Map();
    for (const gun of sim.guns) {
      const key = `${gun.seat}:${gun.part.text.name}`;
      const line = out.get(key) ?? out.set(key, { ...gun, key, count: 0 }).get(key);
      line.count += 1;
    }
    return [...out.values()];
  });
  const seconds = (value) => `${figure(value)} s`;
</script>

{#snippet big(label, value, was, unit = '')}
  <div class="big" title={was != null ? `Stock: ${figure(was, unit)}` : null}>
    <b>{figure(value, unit)}</b>
    <span>{label}{#if was != null && Math.abs(value - was) > Math.abs(was) * 0.001 + 1e-6}<i class:down={value < was}>{value > was ? '▲' : '▼'} {figure(Math.abs(value - was))}</i>{/if}</span>
  </div>
{/snippet}

{#if show === 'fire'}
  <div class="bigs">
    {@render big('ALPHA', sim.total.alpha, stock.sim.total.alpha)}
    {@render big('SUSTAINED DPS', sim.total.sustained, stock.sim.total.sustained)}
    {@render big('BURST DPS', sim.total.burst, stock.sim.total.burst)}
  </div>
  <table>
    <thead><tr><th></th><th>ALPHA</th><th>SUST.</th><th>BURST</th></tr></thead>
    <tbody>
      {#each Object.entries(SEATS) as [seat, name] (seat)}
        {@const values = sim.seats[seat]}
        {#if values}<tr><td>{name}</td><td>{figure(values.alpha)}</td><td>{figure(values.sustained)}</td><td>{figure(values.burst)}</td></tr>{/if}
      {/each}
      {#if sum.missiles}<tr><td>MISSILES ×{sum.missiles}</td><td>{figure(sum.missileDmg)}</td><td></td><td></td></tr>{/if}
    </tbody>
  </table>
  {#if sim.guns.length}
    <div class="switch">
      <button class:on={!free} title="Guns locked forward" onclick={() => onfree(false)}>LOCKED</button>
      <button class:on={free} title="Gimbals follow your aim, at 85% of the fire rate" onclick={() => onfree(true)}>GIMBALS</button>
      {#if sim.share < 0.995}<span class="warn">{sim.share ? `Guns get ${percent(sim.share)} of the power they want` : 'Guns have no power'}</span>{/if}
    </div>
    {#each guns as gun (gun.key)}
      <div class="gun">
        <span class="name">{gun.count > 1 ? `${gun.count}× ` : ''}{gun.part.text.name}</span><b>{figure(gun.sustained * gun.count)}</b>
        <span class="how">
          {#if gun.fire != null && gun.rest}
            {seconds(gun.fire)} of fire{gun.rounds && !gun.part.stats.ammo ? ` (${gun.rounds} rounds)` : ''}, then {seconds(gun.rest)} {gun.part.stats.cap ? 'to refill' : 'to cool'}
          {:else}fires without a break{/if}{#if gun.part.stats.ammo && !gun.part.stats.cap}{` · ${figure(gun.part.stats.ammo)} rounds`}{/if}
        </span>
      </div>
    {/each}
  {/if}
  {#if vehicle.buff?.ammo}<p class="note">This ship carries {vehicle.buff.ammo}× the rounds for energy guns.</p>{/if}
{:else if show === 'defense'}
  <div class="bigs">
    {@render big('SHIELD', sim.shield?.hp ?? 0, stock.sim.shield?.hp ?? 0)}
    {@render big('RECHARGE', sim.shield?.regen ?? 0, stock.sim.shield?.regen ?? 0, '/s')}
    {@render big('VITAL HULL', vehicle.vital ?? sum.hull ?? 0, null)}
  </div>
  <table>
    <thead><tr><th></th>{#each Object.values(KINDS) as name (name)}<th>{name}</th>{/each}</tr></thead>
    <tbody>
      {#if sim.shield}
        <tr title="How much weaker each hit on the shield is; grows with shield power"><td>SHIELD RESISTS</td>{#each Object.keys(KINDS) as kind (kind)}<td>{percent(sim.shield.resist[kind])}</td>{/each}</tr>
        <tr title="The rest goes through to the armour"><td>SHIELD STOPS</td>{#each Object.keys(KINDS) as kind (kind)}<td>{percent(sim.shield.absorb[kind])}</td>{/each}</tr>
      {/if}
      {#if sim.armor}
        {@const armor = sim.armor.stats ?? {}}
        <tr title="A shot weaker than this does nothing to the hull while the armour is whole"><td>ARMOR TURNS AWAY</td>{#each Object.keys(KINDS) as kind (kind)}<td>{armor.deflect?.[kind] ? `< ${figure(armor.deflect[kind])}` : '–'}</td>{/each}</tr>
        <tr title="Damage the hull takes, of what gets through"><td>HULL TAKES</td>{#each Object.keys(KINDS) as kind (kind)}<td>{percent(armor.dmg?.[kind] ?? 1)}</td>{/each}</tr>
      {/if}
    </tbody>
  </table>
  <dl>
    {#if sim.shield}
      <dt>FACES</dt><dd>{sim.shield.faces === 'Bubble' ? 'One all around' : sim.shield.faces === 'FrontBack' ? 'Front and back' : sim.shield.faces === 'Quadrant' ? 'Four' : (sim.shield.faces ?? '–')}</dd>
      <dt>BACK AFTER</dt><dd>{seconds(sim.shield.hitDelay)} unhit, {seconds(sim.shield.downDelay)} when down</dd>
    {/if}
    {#if sim.armor}<dt>ARMOR</dt><dd>{figure(sim.armor.hp)} HP</dd>{/if}
    {#if sum.hull}<dt>HULL</dt><dd>{figure(sum.hull)} HP in all parts</dd>{/if}
  </dl>
{:else if show === 'flight' && sum.flight}
  {@const flight = sum.flight}
  <div class="bigs">
    {@render big('SCM', flight.scm, stock.flight?.scm, 'm/s')}
    {@render big('BOOST', flight.boost, stock.flight?.boost, 'm/s')}
    {@render big('NAV', flight.max, stock.flight?.max, 'm/s')}
  </div>
  {#if sim.turn}
    <table>
      <thead><tr><th></th><th>PITCH</th><th>YAW</th><th>ROLL</th></tr></thead>
      <tbody>
        <tr><td>TURN °/s</td>{#each [0, 2, 1] as axis (axis)}<td>{figure(sim.turn[axis])}</td>{/each}</tr>
        {#if sim.turnBoost}<tr title="Grows with engine power"><td>BOOSTED</td>{#each [0, 2, 1] as axis (axis)}<td>{figure(sim.turnBoost[axis])}</td>{/each}</tr>{/if}
      </tbody>
    </table>
  {/if}
  {#if sum.accel}
    <table>
      <thead><tr><th></th><th>FWD</th><th>BACK</th><th>SIDE</th><th>UP</th></tr></thead>
      <tbody><tr><td>PULL (G)</td>{#each ['forward', 'back', 'strafe', 'up'] as way (way)}<td>{figure(sum.accel[way])}</td>{/each}</tr></tbody>
    </table>
  {/if}
  {#if sim.boost}<dl><dt>BOOST TANK</dt><dd>full again in {seconds(sim.boost.full)}{sim.push < 1 ? ', faster with engine power' : ''}</dd></dl>{/if}
{/if}

<style>
  .bigs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }
  .big {
    padding: 3px 6px;
    border-left: 2px solid var(--orange);
    background: var(--field);
  }
  .big b {
    display: block;
    font-size: 19px;
    color: var(--white);
    white-space: nowrap;
  }
  .big span {
    font-size: 10px;
    color: var(--orange);
  }
  .big i {
    margin-left: 5px;
    font-style: normal;
    color: var(--green);
  }
  .big i.down {
    color: var(--red);
  }
  table {
    width: 100%;
    margin-top: 6px;
    border-collapse: collapse;
    font-size: 13px;
  }
  th {
    font-size: 10px;
    font-weight: 600;
    text-align: right;
    color: var(--grey);
  }
  td {
    padding: 1px 0;
    text-align: right;
    color: var(--white);
  }
  td:first-child {
    text-align: left;
    font-size: 11px;
    color: var(--orange);
  }
  .switch {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 6px 0 3px;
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
  .warn {
    margin-left: 6px;
    font-size: 12px;
    color: var(--amber);
  }
  .gun {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0 8px;
    padding: 2px 0;
    font-size: 13px;
    border-top: 1px solid rgba(255, 153, 0, 0.15);
  }
  .gun .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .how {
    grid-column: 1 / -1;
    font-size: 11px;
    color: var(--grey);
  }
  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 1px 10px;
    margin: 6px 0 0;
    font-size: 13px;
  }
  dt {
    font-size: 11px;
    line-height: 16px;
    color: var(--orange);
  }
  dd {
    margin: 0;
    text-align: right;
  }
  .note {
    margin: 4px 0 0;
    font-size: 11px;
    color: var(--grey);
  }
</style>
