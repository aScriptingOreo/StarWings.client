<script>
  import Tag from '../hud/Tag.svelte';
  import Split from '../hud/Split.svelte';
  import PartPicker from '../hud/PartPicker.svelte';
  import Power from './Power.svelte';
  import Combat from './Combat.svelte';
  import Versus from './Versus.svelte';
  import { GROUPS, ROWS, brief, choices, every, groupOf, shown as figure, slots } from '../lib/loadout.js';
  import { summed } from '../lib/power.js';
  import { trip } from '../lib/quantum.js';
  import { buyAt, loadShops, shops } from '../lib/shops.svelte.js';
  import { plan } from '../lib/shopping.js';
  import { openPlace } from '../lib/missions.svelte.js';
  import { remember, remembered } from '../lib/store.svelte.js';

  /**
   * BUILD: one vehicle's ports, grouped, each with the module in it (a picker where the game lets you
   * swap it) and what that module's own ports hold. The right column is what the fit does with its power:
   * pips, firepower, defense, flight, a fight against another ship, a jump, and every number next to stock.
   */
  let { vehicle, list, parts, picks = {}, onpick, onreset } = $props();

  let tree = $derived(slots(vehicle, parts, picks));
  // Power: SCM or NAV, gimbals, and the pips you set per vehicle and mode (none = dealt by us).
  let nav = $state(false);
  let free = $state(remembered('buildGimbals', false));
  let pips = $state.raw(remembered('buildPips', {}));
  $effect(() => remember('buildGimbals', free));
  $effect(() => remember('buildPips', pips));
  let mode = $derived(`${vehicle.id}:${nav ? 'nav' : 'scm'}`);
  const setPips = (next) => (pips = { ...pips, [mode]: next ?? undefined });
  let now = $derived(summed(vehicle, tree, { pips: pips[mode], nav, free }));
  let stock = $derived(summed(vehicle, slots(vehicle, parts), { nav, free }));
  let shutPanels = $state(remembered('buildPanels', { all: true }));
  $effect(() => remember('buildPanels', shutPanels));
  let far = $state(remembered('buildJump', 50));
  $effect(() => remember('buildJump', far));
  let jump = $derived(now.quantum ? trip(now.quantum, now.qtFuel, Math.max(0, far || 0) * 1e9) : null);
  const time = (seconds) => `${Math.floor(seconds / 60)} min ${String(Math.round(seconds) % 60).padStart(2, '0')} s`;
  let changed = $derived(Object.keys(picks).length > 0);

  // Shopping list: every module the build adds over stock, bought in as few stops as possible.
  loadShops();
  let stockIds = $derived(new Map([...every(slots(vehicle, parts))].map((node) => [node.path, node.id])));
  let wanted = $derived.by(() => {
    const counts = new Map();
    for (const node of every(tree)) {
      if (!node.part || node.id === stockIds.get(node.path)) continue;
      counts.set(node.id, (counts.get(node.id) ?? 0) + 1);
    }
    return [...counts].map(([id, count]) => ({ id, name: parts[id].text.name, count, offers: buyAt(parts[id]) ?? [] }));
  });
  let shopping = $derived(shops.byKey ? plan(wanted) : null);
  const aUEC = (value) => `${Math.round(value).toLocaleString('en-US')} aUEC`;
  let groups = $derived(GROUPS.map(([name]) => [name, tree.filter((node) => groupOf(node.port) === name && (node.part || node.port.e))]).filter(([, nodes]) => nodes.length));
  // Thrusters, tanks and the like rarely change: folded until asked.
  let folded = $state({ HULL: true });
  // Turrets, mounts and racks fold too, per vehicle and port (`<vehicle>:<path>`), remembered.
  let shut = $state(remembered('buildShut', {}));
  $effect(() => remember('buildShut', shut));
  const shown = (node) => node.children.filter((child) => child.part || child.port.e);
  const key = (node) => `${vehicle.id}:${node.path}`;
  // What a folded port holds, at the bottom of its tree: "2× Ignite II Missile".
  const holds = (node) => {
    const counts = new Map();
    const walk = (nodes) => nodes.forEach((child) => (shown(child).length ? walk(shown(child)) : child.part && counts.set(child.part.text.name, (counts.get(child.part.text.name) ?? 0) + 1)));
    walk(shown(node));
    return [...counts].map(([name, count]) => `${count}× ${name}`).join(', ');
  };

  // Mass change: one pick for every gun or missile under a turret, a rack, or a whole group. A module
  // goes only where it fits (sizes differ); the list says in how many of the slots.
  const MASS = { WEAPONS: ['WeaponGun'], MISSILES: ['Missile', 'Bomb'] };
  const editable = (nodes, types) => {
    const out = [];
    const walk = (list) => list.forEach((child) => (shown(child).length ? walk(shown(child)) : child.port.e && (!types || types.includes(child.port.t?.[0]?.[0])) && out.push(child)));
    walk(nodes);
    return out;
  };
  const mass = (leaves) => {
    const fit = new Map();
    for (const leaf of leaves) for (const [id, part] of options(leaf)) fit.set(id, [part, (fit.get(id)?.[1] ?? 0) + 1]);
    const ids = new Set(leaves.map((leaf) => leaf.id));
    return {
      leaves,
      options: [...fit].map(([id, [part]]) => [id, part]).sort(([, a], [, b]) => (b.size ?? 0) - (a.size ?? 0) || a.text.name.localeCompare(b.text.name)),
      value: ids.size === 1 ? [...ids][0] : null,
      fitted: leaves[0]?.part ?? null,
      note: (id) => (id === '' ? `all ${leaves.length}` : `fits ${fit.get(id)?.[1]} of ${leaves.length}`),
      pick: (id) => leaves.filter((leaf) => id === '' || fit.get(id) && options(leaf).some(([other]) => other === id)).forEach((leaf) => onpick(leaf.path, id)),
    };
  };

  const label = (port) => port.l?.name ?? port.n.replace(/^hardpoint_/i, '').replace(/_/g, ' ');
  // Some ports carry no size in the files.
  const size = (port) => (port.max == null && port.min == null ? '' : port.min == null || port.min === port.max ? `S${port.max ?? port.min}` : `S${port.min}–${port.max}`);
  const options = (node) => choices(parts, node.port, vehicle);
</script>

<!-- The sums go under the ports when both have no room side by side. -->
<Split id="build" start={330} min={270} rest={280} stack={620} end>
  {#snippet first()}<div class="ports">
    {#each groups as [name, nodes] (name)}
      {@const all = MASS[name] && editable(nodes, MASS[name])}
      <div class="group">
        <div class="head">
          <button class="toggle" onclick={() => (folded[name] = !folded[name])}>
            <Tag text={name} color="var(--orange)" size={11} />
            <span class="n">{nodes.length}</span>
            <span class="line"></span>
            <span class="fold">{folded[name] ? '+' : '−'}</span>
          </button>
          {#if all?.length > 1}{@render many(mass(all), `ALL ${all.length} ${name === 'WEAPONS' ? 'GUNS' : 'MISSILES'}`)}{/if}
        </div>
        {#if !folded[name]}
          {#each nodes as node (node.path)}{@render slot(node)}{/each}
        {/if}
      </div>
    {/each}
    {#if wanted.length}
      <div class="shopping">
        <div class="head">
          <Tag text="CAN BE PURCHASED AT" color="var(--green)" size={11} />
          <span class="line"></span>
          {#if shopping?.stops.length}<span class="n">{shopping.stops.length} stop{shopping.stops.length === 1 ? '' : 's'} · {aUEC(shopping.total)}</span>{/if}
        </div>
        {#if !shopping}
          <p class="dim">{shops.failed ? 'Shops unavailable offline.' : 'Loading shops…'}</p>
        {:else}
          {#each shopping.stops as stop, index (stop.where + stop.system)}
            <div class="stop">
              <div class="where">
                <span class="step">{index + 1}</span>
                {#if stop.place}<button class="link" title="Show on the map" onclick={() => openPlace(stop.place)}>{stop.where}</button>{:else}<span>{stop.where}</span>{/if}
                <span class="dim">{stop.system}</span>
                <span class="total">{aUEC(stop.total)}</span>
              </div>
              {#each stop.items as item (item.name)}
                <div class="item"><span>{item.count > 1 ? `${item.count}× ` : ''}{item.name}</span><span class="dim">{item.shop}</span><span>{aUEC(item.price)}</span></div>
              {/each}
            </div>
          {/each}
          {#if shopping.missing.length}
            <div class="stop">
              <div class="where"><span class="none">Cannot be bought</span></div>
              {#each shopping.missing as name (name)}<div class="item"><span>{name}</span></div>{/each}
            </div>
          {/if}
          <p class="note">Fewest stops first, then the cheapest; prices are UEX's, reported by players.</p>
        {/if}
      </div>
    {/if}
  </div>{/snippet}
  {#snippet second()}<div class="sum">
    <div class="head">
      <Tag text={changed ? 'YOUR BUILD' : 'STOCK'} color={changed ? 'var(--cyan)' : 'var(--orange)'} size={11} />
      <span class="line"></span>
      {#if changed}<button class="reset" onclick={onreset}>Reset</button>{/if}
    </div>
    <div class="panels">
      {@render panel('power', 'POWER', power)}
      {@render panel('fire', 'FIREPOWER', fire)}
      {@render panel('defense', 'DEFENSE', defense)}
      {#if vehicle.vital && list}{@render panel('versus', 'VERSUS', versus)}{/if}
      {#if now.flight}{@render panel('flight', 'FLIGHT', flight)}{/if}
      {#if jump}{@render panel('jump', 'QUANTUM JUMP', travel)}{/if}
      {#if vehicle.claim}{@render panel('claim', 'INSURANCE CLAIM', claim)}{/if}
      {@render panel('all', 'ALL NUMBERS', numbers)}
    </div>
  </div>{/snippet}
</Split>

{#snippet panel(id, title, body)}
  <section>
    <button class="toggle head" onclick={() => (shutPanels[id] = !shutPanels[id])}>
      <Tag text={title} color="var(--orange)" size={11} /><span class="line"></span><span class="fold">{shutPanels[id] ? '+' : '−'}</span>
    </button>
    {#if !shutPanels[id]}{@render body()}{/if}
  </section>
{/snippet}
{#snippet power()}<Power sim={now.sim} onpips={setPips} onnav={(on) => (nav = on)} />{/snippet}
{#snippet fire()}<Combat show="fire" sum={now} {stock} {vehicle} {free} onfree={(on) => (free = on)} />{/snippet}
{#snippet defense()}<Combat show="defense" sum={now} {stock} {vehicle} />{/snippet}
{#snippet flight()}<Combat show="flight" sum={now} {stock} {vehicle} />{/snippet}
{#snippet versus()}<Versus sim={now.sim} {vehicle} {list} {parts} />{/snippet}
{#snippet travel()}
  <div class="jump"><input type="number" min="0" step="1" bind:value={far} aria-label="Distance in Gm" /> Gm <b>{time(jump.seconds)}</b>
    {#if jump.share}<b class:none={jump.share > 1}>{jump.share > 1 ? 'too far for one tank' : `${Math.max(1, Math.round(jump.share * 100))}% of the tank`}</b>{/if}</div>
  <p class="note">{now.quantum.text.name}, spool included{jump.range ? `; a full tank goes ${figure(jump.range / 1e9)} Gm` : ''}.</p>
{/snippet}
{#snippet numbers()}
    <table>
      <tbody>
        {#each ROWS as [name, value, unit, better, kind] (name)}
          {#if kind === 'section'}
            <tr class="section"><th colspan="3">{name}</th></tr>
          {:else}
            {@const a = value(now, vehicle)}
            {@const b = value(stock, vehicle)}
            {@const up = a != null && b != null && Math.abs(a - b) > 1e-6 ? a > b : null}
            <tr>
              <td class="label">{name}</td>
              <td class="value">{figure(a, unit)}</td>
              <td class="delta" class:good={up != null && better && (up === (better === 'high'))} class:bad={up != null && better && up !== (better === 'high')}>
                {#if up != null}{up ? '▲' : '▼'} {figure(Math.abs(a - b))}{/if}
              </td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
    <p class="note">Signatures and heat are for the pips above. Rules read from the game's files and checked against erkul.games.</p>
{/snippet}
{#snippet claim()}
      {@const [wait, least, fee] = vehicle.claim}
        <table>
          <tbody>
            <tr><td class="label">Claim</td><td class="value">{wait < 1 ? `${Math.round(wait * 60)} s` : `${Math.round(wait * 10) / 10} min`}</td></tr>
            <tr><td class="label">Expedite</td><td class="value">{aUEC(fee)}</td></tr>
            <tr><td class="label">Expedited wait</td><td class="value">{least < 1 ? `${Math.round(least * 60)} s` : `${Math.round(least * 10) / 10} min`}</td></tr>
          </tbody>
        </table>
        <p class="note">From the ship's insurance record. The files price claims per ship: fitted modules don't change it.</p>
{/snippet}

{#snippet many(set, placeholder)}
  <span class="many" title="Change every one at once">
    <PartPicker options={set.options} value={set.value} fitted={set.fitted} {placeholder} note={set.note} onpick={set.pick} />
  </span>
{/snippet}

{#snippet slot(node)}
  <div class="slot" style:--depth={node.depth}>
    {#if shown(node).length}
      <button class="size fold" title={shut[key(node)] ? 'Show what it holds' : 'Fold'} onclick={() => (shut[key(node)] = !shut[key(node)])}>{shut[key(node)] ? '▸' : '▾'} {size(node.port)}</button>
    {:else}
      <span class="size">{size(node.port)}</span>
    {/if}
    <span class="port" title={node.port.n}>{label(node.port)}{#if node.crew === 'crew' && node.part?.type === 'WeaponGun'} <i>CREW</i>{/if}</span>
    <span class="pick">
      {#if node.port.e}
        <PartPicker options={options(node)} value={node.id} onpick={(id) => onpick(node.path, id)} />
      {:else}
        <span class="fixed">{node.part?.text.name ?? '—'}</span>
      {/if}
    </span>
    {#if shut[key(node)] && editable(shown(node)).length}
      {@render many(mass(editable(shown(node))), holds(node))}
    {:else}
      <span class="brief">{shut[key(node)] ? holds(node) : brief(node.part)}</span>
    {/if}
  </div>
  {#if !shut[key(node)]}
    {#each shown(node) as child (child.path)}{@render slot(child)}{/each}
  {/if}
{/snippet}

<style>
  .ports {
    container-type: inline-size;
  }
  /* Narrow: each slot takes two lines: its name, then the picker and what the module does. */
  @container (width < 440px) {
    .slot {
      grid-template-columns: 44px minmax(0, 1fr) auto;
      grid-template-areas: 'size port brief' '. pick pick';
      row-gap: 1px;
      padding: 3px 4px 3px calc(4px + var(--depth) * 10px);
    }
    .slot > .size {
      grid-area: size;
    }
    .slot > .port {
      grid-area: port;
    }
    .slot > .pick {
      grid-area: pick;
    }
    .slot > .brief {
      grid-area: brief;
      max-width: 180px;
      text-align: right;
      color: var(--grey);
      font-size: 11px;
    }
    /* A folded turret's "all" picker takes the picker's line; its own module moves up beside the name. */
    .slot > .many {
      grid-area: pick;
    }
    .slot:has(> .many) > .pick {
      grid-area: brief;
      max-width: 180px;
    }
    .head .many {
      width: 45%;
    }
  }
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    margin: 6px 0 3px;
    padding: 0;
    border: none;
    background: transparent;
    text-align: left;
  }
  .toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    padding: 0;
    border: none;
    background: transparent;
    text-align: left;
  }
  .head .many {
    width: 260px;
  }
  .many {
    min-width: 0;
    --line: var(--cyan);
  }
  .head .n {
    color: var(--grey);
    font-size: 12px;
  }
  .line {
    flex: 1;
    height: 1px;
    background: var(--line);
  }
  .fold {
    color: var(--orange);
    width: 12px;
  }
  .slot {
    display: grid;
    grid-template-columns: 52px minmax(0, 0.9fr) minmax(0, 1.5fr) minmax(0, 1.1fr);
    align-items: center;
    gap: 8px;
    padding: 2px 4px 2px calc(4px + var(--depth) * 18px);
    font-size: 13px;
    border-left: 2px solid transparent;
  }
  .slot:hover {
    background: rgba(255, 153, 0, 0.06);
    border-left-color: var(--orange);
  }
  .size {
    color: var(--amber);
    font-size: 11px;    white-space: nowrap;
  }
  .fold {
    padding: 0;
    border: none;
    background: transparent;
    text-align: left;
    white-space: nowrap;
  }
  .fold:hover {
    color: var(--white);
  }
  .port {
    color: var(--grey);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .port i {
    margin-left: 4px;
    font-style: normal;
    color: var(--cyan);
    font-size: 10px;
  }
  .pick {
    display: block;
    min-width: 0;
  }
  .fixed {
    color: var(--white);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .brief {
    color: var(--white);
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .reset {
    padding: 1px 8px;
    border: 1px solid var(--orange);
    color: var(--orange);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  .section th {
    padding: 6px 0 1px;
    text-align: left;
    color: var(--orange);
    font-size: 11px;
    font-weight: normal;
    letter-spacing: 0.06em;
    border-bottom: 1px solid var(--line);
  }
  td {
    padding: 1px 0;
  }
  .label {
    color: var(--grey);
  }
  .value {
    color: var(--white);
    text-align: right;
    padding-right: 8px;
  }
  .delta {
    width: 70px;
    font-size: 11px;
    color: var(--grey);
  }
  .delta.good {
    color: var(--green);
  }
  .delta.bad {
    color: var(--red);
  }
  /* As many columns as fit; a panel never breaks across two. */
  .panels {
    columns: 270px;
    column-gap: 14px;
  }
  section {
    break-inside: avoid;
    padding-bottom: 6px;
  }
  .jump {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 13px;
  }
  .jump input {
    width: 76px;
  }
  .shopping {
    margin-top: 10px;
  }
  .stop {
    margin: 4px 0 6px;
    padding-left: 6px;
    border-left: 2px solid var(--green);
    font-size: 13px;
  }
  .where {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .step {
    color: #000;
    background: var(--green);
    padding: 0 5px;
    font-size: 11px;
  }
  .where .total {
    margin-left: auto;
    color: var(--white);
  }
  .item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    gap: 10px;
    padding-left: 22px;
    color: var(--white);
  }
  .item .dim {
    font-size: 11px;
    text-align: right;
  }
  .link {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    text-align: left;
  }
  .none {
    color: var(--amber);
  }
  .dim {
    color: var(--grey);
  }
  .note {
    margin: 6px 0 0;
    font-size: 11px;
    color: var(--grey);
  }
</style>
