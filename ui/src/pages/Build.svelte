<script>
  import Hint from '../hud/Hint.svelte';
  import Tag from '../hud/Tag.svelte';
  import Split from '../hud/Split.svelte';
  import PartPicker from '../hud/PartPicker.svelte';
  import Power from './Power.svelte';
  import Combat from './Combat.svelte';
  import Versus from './Versus.svelte';
  import { GROUPS, ROWS, choices, every, facts, groupOf, shown as figure, slots } from '../lib/loadout.js';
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
  // Folded from the start when it holds several of the same thing: a rack of missiles, a turret's guns.
  const isShut = (node) => {
    if (key(node) in shut) return shut[key(node)];
    const leaves = editable(shown(node));
    return leaves.length > 1 && leaves.every((leaf) => leaf.id === leaves[0].id);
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
  const byCrew = (node) => node.crew === 'crew' && node.part?.type === 'WeaponGun';
  const kind = (part) => [part.size && `S${part.size}`, part.grade, part.cls, part.stats?.track?.replace('CrossSection', 'Cross-section')].filter(Boolean).join(' · ');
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
          <div class="cards">{#each nodes as node (node.path)}{@render slot(node)}{/each}</div>
        {/if}
      </div>
    {/each}
    {#if wanted.length}
      <div class="shopping">
        <div class="head">
          <Tag text="CAN BE PURCHASED AT" color="var(--green)" size={11} />
          <Hint text="Fewest stops first, then the cheapest. Prices were reported by players." />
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
          <p class="note">Prices: UEX</p>
        {/if}
      </div>
    {/if}
  </div>{/snippet}
  {#snippet second()}<div class="sum">
    <div class="head">
      <Tag text={changed ? 'YOUR BUILD' : 'STOCK'} color={changed ? 'var(--cyan)' : 'var(--orange)'} size={11} />
      <span class="line"></span>
      {#if changed}<button class="reset" onclick={onreset}>RESET</button>{/if}
    </div>
    <div class="panels">
      {@render panel('power', 'POWER', power)}
      {@render panel('fire', 'FIREPOWER', fire)}
      {@render panel('defense', 'DEFENSE', defense)}
      {#if vehicle.vital && list}{@render panel('versus', 'VERSUS', versus)}{/if}
      {#if now.flight}{@render panel('flight', 'FLIGHT', flight)}{/if}
      {#if jump}{@render panel('jump', 'QUANTUM JUMP', travel)}{/if}
      {#if vehicle.claim}{@render panel('claim', 'INSURANCE CLAIM', claim, "From the ship's insurance record. The files price claims per ship: fitted modules don't change it.")}{/if}
      {@render panel('all', 'ALL NUMBERS', numbers, "Signatures and heat are for the pips above. Rules read from the game's files and checked against erkul.games.")}
    </div>
  </div>{/snippet}
</Split>

{#snippet panel(id, title, body, hint)}
  <section>
    <div class="bar">
    <button class="toggle head" onclick={() => (shutPanels[id] = !shutPanels[id])}>
      <Tag text={title} color="var(--orange)" size={11} /><span class="line"></span><span class="fold">{shutPanels[id] ? '+' : '−'}</span>
    </button>
    {#if hint}<Hint text={hint} />{/if}
    </div>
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
{/snippet}

{#snippet many(set, placeholder)}
  <span class="many" title="Change every one at once">
    <PartPicker options={set.options} value={set.value} fitted={set.fitted} {placeholder} note={set.note} onpick={set.pick} />
  </span>
{/snippet}

<!-- What sits in a port: its name, what it is, and its main numbers. -->
{#snippet face(part, name, where, crew, each)}
  <span class="face">
    {#if where}<span class="where-in">{where}</span>{/if}
    <span class="title">
      <span class="name">{name}</span>
      {#if crew}<span class="crew">CREW</span>{/if}
      {#if part}<span class="kind">{kind(part)}</span>{/if}
    </span>
    {#if part}
      <span class="facts">
        {#each facts(part) as [label, value] (label)}<span><b>{value}</b> {label}</span>{/each}{#if each}<span>each</span>{/if}
      </span>
    {/if}
  </span>
{/snippet}

{#snippet leaf(node, where)}
  {@const name = node.part?.text.name ?? '— empty —'}
  {@const crew = byCrew(node)}
  {#if node.port.e}
    <PartPicker options={options(node)} value={node.id} onpick={(id) => onpick(node.path, id)}>{@render face(node.part, name, where, crew)}</PartPicker>
  {:else}
    <div class="fixed">{@render face(node.part, name, where, crew)}</div>
  {/if}
{/snippet}

<!-- A turret, mount or rack: its own module on one line, then what it holds (folded: one pick for all of it). -->
{#snippet holder(node)}
  {#if groupOf(node.port) === 'SYSTEMS'}
    {@render leaf(node, '')}
  {:else if node.port.e}
    <PartPicker options={options(node)} value={node.id} onpick={(id) => onpick(node.path, id)} />
  {:else}
    <span class="mount">{node.part?.text.name ?? '—'}</span>
  {/if}
  <div class="holds">
    {#if isShut(node)}
      {@const leaves = editable(shown(node))}
      {#if leaves.length}
        {@const set = mass(leaves)}
        <PartPicker options={set.options} value={set.value} fitted={set.fitted} note={set.note} onpick={set.pick}>{@render face(set.value ? set.fitted : null, holds(node) || '— empty —', '', byCrew(leaves[0]), true)}</PartPicker>
      {:else}
        <div class="fixed">{@render face(null, holds(node))}</div>
      {/if}
    {:else}
      {#each shown(node) as child (child.path)}
        {#if shown(child).length}
          <div class="inner">{@render top(child)}{@render holder(child)}</div>
        {:else}
          {@render leaf(child, shown(node).length > 1 ? label(child.port) : '')}
        {/if}
      {/each}
    {/if}
  </div>
{/snippet}

{#snippet top(node)}
  <div class="top">
    {#if shown(node).length}
      <button class="port open" title={isShut(node) ? 'Show each one' : 'Fold'} aria-expanded={!isShut(node)} onclick={() => (shut[key(node)] = !isShut(node))}><i>{isShut(node) ? '▸' : '▾'}</i> {label(node.port)}</button>
    {:else}
      <span class="port">{label(node.port)}</span>
    {/if}
    <span class="size">{size(node.port)}</span>
  </div>
{/snippet}

{#snippet slot(node)}
  <article class="slot">
    {@render top(node)}
    {#if shown(node).length}{@render holder(node)}{:else}{@render leaf(node, '')}{/if}
  </article>
{/snippet}

<style>
  .bar {
    display: flex;
    align-items: center;
  }
  .bar .toggle {
    flex: 1;
  }
  .ports {
    container-type: inline-size;
  }
  @container (width < 440px) {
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
  /* One card per port, as many beside each other as fit. */
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
    gap: 8px;
    margin: 6px 0 14px;
  }
  .slot,
  .holds,
  .inner {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }
  .slot {
    padding: 6px 8px 8px;
    background: rgba(255, 153, 0, 0.04);
    border: 1px solid var(--line);
    border-left: 3px solid var(--orange);
  }
  .inner {
    padding-left: 8px;
    border-left: 1px solid var(--line);
  }
  .top {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .port {
    flex: 1;
    min-width: 0;
    color: var(--orange);
    font-size: 12px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }
  .port.open {
    padding: 0;
    border: none;
    background: transparent;
    text-align: left;
  }
  .port.open:hover {
    color: var(--white);
  }
  .port i {
    font-style: normal;
  }
  .size {
    color: var(--amber);
    font-size: 12px;
    white-space: nowrap;
  }
  .mount {
    color: var(--grey);
    font-size: 13px;
  }
  .fixed {
    padding: 2px 6px;
    border: 1px solid transparent;
  }
  .face {
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: 3px;
    min-width: 0;
    padding: 3px 2px;
  }
  .where-in {
    color: var(--grey);
    font-size: 11px;
  }
  .title {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 8px;
  }
  .name {
    color: var(--white);
    font-size: 16px;
  }
  .kind {
    color: var(--amber);
    font-size: 12px;
  }
  .crew {
    color: var(--cyan);
    font-size: 11px;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    color: var(--grey);
    font-size: 12px;
  }
  .facts b {
    color: var(--white);
    font-size: 14px;
    font-weight: inherit;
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
