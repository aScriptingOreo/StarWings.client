<script>
  import Section from '../hud/Section.svelte';
  import NoData from './NoData.svelte';
  import Search from '../hud/Search.svelte';
  import Kills from '../hud/Kills.svelte';
  import { load as loadItems } from './ItemInfo.svelte';
  import { forged, kills } from '../lib/iteminfo.js';
  import Mark from '../hud/Mark.svelte';
  import Sure from '../hud/Sure.svelte';
  import Scanning from '../hud/Scanning.svelte';
  import { revealer } from '../lib/reveal.svelte.js';
  import { app, gameData, remembered, remember } from '../lib/store.svelte.js';
  import { amount, applied, blended, craft, everywhere, totals, DEFAULT_QUALITY } from '../lib/crafting.js';
  import { queue } from '../lib/queue.svelte.js';
  import { nav } from '../lib/nav.svelte.js';
  import { askFor, blueprintMenu } from '../lib/dialogs.svelte.js';
  import { jump, openOre } from '../lib/missions.svelte.js';
  import Starters from '../hud/Starters.svelte';
  import { looked } from '../lib/recent.js';

  // Material name -> ore id, for those that can be mined. Recipes ask for refined materials: both names lead to the ore.
  let mined = $state.raw(new Map());

  // Blueprints from the game files (crafting.json); the math lives in lib/crafting.js.
  let data = $state(null);
  let build = $derived(app.view.dataVersion); // bumped by every sync that wrote files
  $effect(() => {
    build;
    gameData('crafting')
      .then((pack) => (data = pack))
      .catch((error) => console.error('game_data', error));
    gameData('mining')
      .then((pack) => (mined = new Map((pack?.elements ?? []).flatMap((ore) => [ore.refined?.name, ore.text?.name].filter(Boolean).map((name) => [name, ore.id])))))
      .catch((error) => console.error('game_data', error));
  });

  // `?blueprint=<id>` picks one (previews).
  let id = $state(new URLSearchParams(location.search).get('blueprint') ?? remembered('craftBlueprint', ''));
  $effect(() => remember('craftBlueprint', id));

  // Same item name twice (paint variants share names): the category tells them apart.
  // Also found by category, any material it takes and any stat quality moves ("quantainium", "damage").
  let items = $derived.by(() => {
    const blueprints = data?.blueprints ?? [];
    const count = {};
    for (const { text } of blueprints) count[text.name] = (count[text.name] ?? 0) + 1;
    return blueprints.map(({ id, text, category, cost }) => ({
      id,
      name: count[text.name] > 1 ? `${text.name} · ${category}` : text.name,
      kind: category,
      terms: [...new Set([category, ...termsOf(cost)])],
    }));
  });
  /** Material and stat names anywhere in a recipe tree. */
  function termsOf(node) {
    if (node.kind) return [node.text.name];
    return [...node.modifiers.map((m) => name(m.property)), ...node.options.flatMap(termsOf)];
  }
  let blueprint = $derived(data?.blueprints.find((entry) => entry.id === id));

  // Typed qualities per blueprint, by material path (lib/crafting.js); unset means 500.
  nav('blueprint', () => id, (was) => (id = was));
  let typed = $state({});
  $effect(() => {
    if (!jump.blueprint) return;
    id = jump.blueprint;
    jump.blueprint = null;
  });
  // Opened from a request: in the qualities it asks for.
  $effect(() => {
    if (!jump.qualities) return;
    typed[jump.qualities.id] = jump.qualities.parts;
    delete mixes[jump.qualities.id];
    jump.qualities = null;
  });
  let qualities = $derived(typed[id] ?? {});
  // Several lots in one slot, by blueprint and material path: what they average out to is that material's typed quality.
  let mixes = $state({});
  let mixed = $derived(mixes[id] ?? {});
  function mix(path, lots) {
    mixes[id] = { ...mixed, [path]: lots };
    const { quality } = blended(lots ?? []);
    if (quality != null) setQuality(path, quality);
  }
  const tidy = (quantity) => +Math.max(0, quantity || 0).toFixed(4);
  /** One more lot, with what is still missing. */
  const another = (material, lots) => mix(material.path, [...lots, { quantity: tidy(material.quantity - blended(lots).quantity), quality: material.quality }]);
  const setLot = (path, lots, at, next) => mix(path, lots.map((lot, index) => (index === at ? { ...lot, ...next } : lot)));
  /** How far the lots are from what the recipe takes: `0.02 SCU MISSING`, or nothing. */
  function off(material, lots) {
    const gap = tidy(Math.abs(material.quantity - blended(lots).quantity));
    return gap ? `${amount({ kind: material.kind, quantity: gap })} ${blended(lots).quantity < material.quantity ? 'MISSING' : 'TOO MUCH'}` : '';
  }
  const setQuality = (path, value) => (typed[id] = { ...qualities, [path]: value });
  let out = $derived(blueprint && craft(blueprint.cost, qualities));
  let sum = $derived(out ? totals(out.materials) : []);
  let choice = $derived(blueprint && hasChoice(blueprint.cost));
  // Every stat at quality 0 and 1000 everywhere: the ends of its quality bar.
  let worst = $derived(blueprint && craft(blueprint.cost, everywhere(blueprint.cost, 0)));
  let best = $derived(blueprint && craft(blueprint.cost, everywhere(blueprint.cost, 1000)));
  // Personal weapons: shots to kill, as crafted and stock. Their numbers are in the lazy items.json.
  let armory = $state.raw(null);
  let weapon = $derived(!!blueprint?.category.startsWith('FPS Weapons'));
  $effect(() => {
    if (weapon) loadItems(build).then((file) => (armory = file)).catch((error) => console.error('items', error));
  });
  let gun = $derived(weapon ? armory?.items[blueprint.text.key]?.gun : null);
  let stock = $derived(kills(gun));
  let deadly = $derived(stock && kills(forged(gun, out.result)));
  // Enter or a pick re-prints the tables below (lib/move.js `show`).
  const reveal = revealer(350);
  const replay = () => {
    if (blueprint) looked('crafting', { label: blueprint.text.name, id });
    reveal.run();
  };
  const TRY = ['Gallant', 'P4-AR', 'Arclight', 'Karna', 'Pembroke'];
  let examples = $derived(TRY.map((word) => items.filter((item) => item.name.includes(word)).sort((a, b) => a.name.length - b.name.length)[0]).filter(Boolean).map(({ id, name }) => ({ id, label: name })));
  // Hovering a material lights the stats its slot drives (and back).
  let lit = $state(null);

  /** One stat's row: base, crafted value and where it sits between quality 0 and 1000. */
  function row(stat) {
    const base = blueprint.base?.[stat.property];
    const at = (outcome) => outcome.result.find((r) => r.property === stat.property && r.kind === stat.kind);
    const [low, high] = [at(worst), at(best)];
    const span = high.value - low.value;
    return {
      base,
      crafted: applied(base, stat),
      low: applied(base, low),
      high: applied(base, high),
      lowChange: low,
      highChange: high,
      position: span ? ((stat.value - low.value) / span) * 100 : 50,
      slots: out.slots.filter((slot) => slot.effects.some((e) => e.property === stat.property && e.kind === stat.kind)),
    };
  }
  /** A value in the property's unit: `585.72 Mm/s`, `40 %`. */
  function value(property, number) {
    if (number == null) return '–';
    const { unit = '', scale = 1 } = data.properties[property] ?? {};
    const shown = number * scale;
    const digits = Math.abs(shown) >= 100 ? 0 : Math.abs(shown) >= 10 ? 1 : 2;
    return `${shown.toLocaleString('en-US', { maximumFractionDigits: digits })} ${blueprint.units?.[property] ?? unit}`.trim();
  }
  const affects = (slotPath) => out.slots.find((slot) => slot.path === slotPath)?.effects.map((e) => name(e.property)).join(', ') ?? '';

  function setAll(value) {
    delete mixes[id];
    typed[id] = Object.fromEntries(out.materials.map((material) => [material.path, value]));
  }
  function hasChoice(node) {
    return !node.kind && (node.count < node.options.length || node.options.some(hasChoice));
  }
  const clampQuality = (value) => Math.max(0, Math.min(1000, Math.round(Number(value) || 0)));
  const name = (property) => data.properties[property]?.text.name ?? property;
  const time = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
  /** `×1.075` → `+7.5%`; whole-number steps as `+1`. */
  function change({ kind, value }) {
    if (kind === 'add') return value > 0 ? `+${value}` : `${value}`;
    const percent = +((value - 1) * 100).toFixed(1);
    return percent > 0 ? `+${percent}%` : `${percent}%`;
  }
</script>

{#if !data}
  <NoData />
{:else}
  <Section title="CRAFTING" hint="Right-click a blueprint, here or anywhere else, to ask your org for one or to put its materials on your shopping list.">
    <Search {items} bind:value={id} onenter={replay} placeholder="Item, material or stat, e.g. gallant" />
    {#if blueprint}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <p class="dim" oncontextmenu={(event) => blueprintMenu(event, blueprint, typed[id] ?? null)}>{blueprint.category} · {time(blueprint.seconds)} to craft <Mark id={blueprint.id} />
        {#if app.view.session && app.view.activeOrg}<button class="add ask" title="In the qualities set below" onclick={() => askFor(blueprint.id, typed[id] ?? null)}>REQUEST FROM THE ORG</button>{/if}
        <button class="add" onclick={() => queue.add(blueprint.id, blueprint.text.name, out.materials)}>ADD TO SHOPPING LIST</button></p>
    {/if}
  </Section>

  {#if queue.list.length}
    <Section title="SHOPPING LIST" hint="Quality is the highest any item on the list was set to. Turn on the MATERIALS widget in SETTINGS to tick these off over the game.">
      <div class="queue">
        <div>
          {#each queue.list as one (one.id)}
            <div class="item">
              <input type="number" min="0" max="99" aria-label="How many" value={one.count} onchange={(event) => queue.set(one.id, Math.min(99, Math.round(+event.currentTarget.value) || 0))} />
              <button class="open" title="Open the recipe" onclick={() => ((id = one.id), replay())}>{one.name}</button>
              <button class="open" title="Take it off the list" onclick={() => queue.set(one.id, 0)}>×</button>
            </div>
          {/each}
          <Sure onsure={() => queue.clear()}>CLEAR</Sure>
        </div>
        <table>
          <thead><tr><th></th><th>MATERIAL</th><th>AMOUNT</th><th>QUALITY</th><th></th></tr></thead>
          <tbody>
            {#each queue.needs as need (need.key)}
              <tr class:got={need.got}>
                <td><input type="checkbox" aria-label="Got it" checked={need.got} onchange={() => queue.tick(need.key)} /></td>
                <td>{need.text.name}</td>
                <td>{amount(need)}</td>
                <td class="dim">{need.quality ? `${need.quality}+` : '–'}</td>
                <td>{#if mined.has(need.text.name)}<button class="open find" onclick={() => openOre(mined.get(need.text.name))}>Find ore</button>{/if}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </Section>
  {/if}

  {#if reveal.busy}
    <Scanning height={90} />
  {:else}
  {#key reveal.round}
  {#if blueprint && out}
    <Section title="MATERIALS" hint="MIX puts several lots in one slot. They average by quantity: 0.06 SCU at 900 and 0.02 SCU at 500 count as 800.">
      <table>
        <thead>
          <tr><th>SLOT</th><th>MATERIAL</th><th>AMOUNT</th><th>MIN QUALITY</th><th>QUALITY</th><th>AFFECTS</th></tr>
        </thead>
        <tbody>
          {#each out.materials as material (material.path)}
            {@const lots = mixed[material.path]}
            <tr class:lit={lit === material.slotPath} onmouseenter={() => (lit = material.slotPath)} onmouseleave={() => (lit = null)}>
              <td class="dim">{material.slot?.name ?? ''}</td>
              <td>{material.text.name}</td>
              <td>{amount(material)}</td>
              <td class="dim">{material.minQuality || '–'}</td>
              <td>
                <span class="framed">
                  <input class="quality" class:low={material.quality < material.minQuality} type="number" min="0" max="1000" step="1" aria-label="Quality" readonly={!!lots} title={lots ? 'The average of the lots below' : null}
                    value={material.quality} onchange={(event) => setQuality(material.path, clampQuality(event.currentTarget.value))} />
                  <button class="mix" class:on={lots} aria-pressed={!!lots} title="Several lots of different quality in this slot" onclick={() => (lots ? mix(material.path, undefined) : another(material, []))}>MIX</button>
                </span>
              </td>
              <td class="dim">{affects(material.slotPath)}</td>
            </tr>
            {#if lots}
              <tr class:lit={lit === material.slotPath}>
                <td></td>
                <td colspan="5">
                  <div class="lots">
                    {#each lots as lot, at (at)}
                      <span class="framed">
                        <span>{material.kind === 'resource' ? 'SCU' : '×'}</span>
                        <input class="quality" type="number" min="0" step={material.kind === 'resource' ? 'any' : 1} aria-label="Amount" value={lot.quantity} onchange={(event) => setLot(material.path, lots, at, { quantity: tidy(+event.currentTarget.value) })} />
                        <span>QUALITY</span>
                        <input class="quality" class:low={lot.quality < material.minQuality} type="number" min="0" max="1000" step="1" aria-label="Quality" value={lot.quality} onchange={(event) => setLot(material.path, lots, at, { quality: clampQuality(event.currentTarget.value) })} />
                        {#if lots.length > 1}<button class="mix" aria-label="Take this lot out" onclick={() => mix(material.path, lots.filter((_, index) => index !== at))}>×</button>{/if}
                      </span>
                    {/each}
                    <button class="mix" onclick={() => another(material, lots)}>+ LOT</button>
                    {#if off(material, lots)}<span class="value">{off(material, lots)}</span>{/if}
                  </div>
                </td>
              </tr>
            {/if}
          {/each}
          <tr>
            <td></td><td class="dim">All materials</td><td></td><td></td>
            <td><input class="quality" type="number" min="0" max="1000" step="1" placeholder={String(DEFAULT_QUALITY)}
              onchange={(event) => setAll(clampQuality(event.currentTarget.value))} /></td>
            <td></td>
          </tr>
        </tbody>
      </table>
      {#if choice}<p class="dim">This recipe lets you pick materials in a slot; the first ones are shown.</p>{/if}
      {#if sum.length < out.materials.length}
        <p class="total"><span class="label">TOTAL</span>
          {#each sum as material}<span>{material.text.name} {amount(material)}</span>{/each}
        </p>
      {/if}
    </Section>

    <Section title="RESULT" hint={"Base is the item's own stat. The bar runs from every material at quality 0 to every material at 1000; the mark is your mix. Hover a material or slot to see what it drives. Recoil has no single base number, so the game (and this page) shows it as a change only."}>
      <table>
        <thead><tr><th>STAT</th><th>BASE</th><th>CRAFTED</th><th>CHANGE</th><th class="bar">QUALITY 0 ⟶ 1000</th></tr></thead>
        <tbody>
          {#each out.result as stat (stat.property + stat.kind)}
            {@const info = row(stat)}
            <tr class:lit={info.slots.some((slot) => slot.path === lit)}>
              <td>
                {name(stat.property)}
                <div class="from">
                  {#each info.slots as slot (slot.path)}
                    {@const effect = slot.effects.find((e) => e.property === stat.property && e.kind === stat.kind)}
                    <span role="note" onmouseenter={() => (lit = slot.path)} onmouseleave={() => (lit = null)}>{slot.text.name} @ {Math.round(slot.quality)}: {change(effect)}</span>
                  {/each}
                </div>
              </td>
              <td class="dim">{value(stat.property, info.base)}</td>
              <td class="crafted">{info.base == null ? '–' : value(stat.property, info.crafted)}</td>
              <td class="value">{change(stat)}</td>
              <td class="bar">
                <div class="scale">
                  <span class="end">{info.base == null ? change(info.lowChange) : value(stat.property, info.low)}</span>
                  <span class="track"><span class="mark" style:left="{info.position}%"></span></span>
                  <span class="end">{info.base == null ? change(info.highChange) : value(stat.property, info.high)}</span>
                </div>
              </td>
            </tr>
          {:else}
            <tr><td class="dim" colspan="5">Quality doesn't change this item's stats.</td></tr>
          {/each}
        </tbody>
      </table>
    </Section>

    {#if deadly}
      <Section title="TIME TO KILL" hint="Shots, then seconds from the first to the last, in the qualities set above. For 100 health, every shot and pellet hitting, up close, without reloading. Body and armor numbers are the game's own; the health isn't in the files.">
        <Kills {deadly} {stock} />
      </Section>
    {/if}
  {:else}
    <Starters id="crafting" text="Pick a blueprint to see what it takes, and how much better each material's quality makes it." {examples} onpick={(one) => ((id = one.id), replay())} />
  {/if}
  {/key}
    {/if}
{/if}

<style>
  .label {
    color: var(--orange);
    font-size: 13px;
  }
  .dim {
    color: var(--grey);
  }
  .value {
    color: var(--amber);
  }
  .ask {
    border-color: var(--green);
    color: var(--green);
  }
  .add {
    margin-left: 8px;
    font-size: 12px;
  }
  .queue {
    display: grid;
    grid-template-columns: minmax(220px, 1fr) 2fr;
    gap: 0 24px;
    align-items: start;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 3px;
  }
  .item input {
    width: 54px;
    padding: 1px 6px;
  }
  .open {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: left;
  }
  .open:hover {
    color: var(--amber);
  }
  .find {
    color: var(--cyan);
  }
  .got td {
    color: var(--grey);
    text-decoration: line-through;
  }
  .quality {
    width: 80px;
    padding: 1px 6px;
  }
  .lots {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .mix {
    padding: 1px 9px;
    font-size: 12px;
  }
  .mix.on {
    color: #000;
    background: var(--orange);
  }
  .framed .low {
    background: rgba(255, 48, 48, 0.18);
  }
  .quality.low {
    border-color: var(--red);
    color: var(--red);
  }
  .total {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
  }
  .from {
    display: flex;
    flex-wrap: wrap;
    gap: 0 10px;
    color: var(--grey);
    font-size: 12px;
  }
  .from span {
    cursor: default;
  }
  .crafted {
    color: var(--white);
  }
  tr.lit td {
    background: rgba(255, 196, 0, 0.12);
  }
  tr.lit td:first-child {
    box-shadow: inset 2px 0 var(--amber);
  }
  th.bar,
  td.bar {
    width: 330px;
  }
  .scale {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
  }
  .end {
    width: 74px;
    color: var(--grey);
    white-space: nowrap;
  }
  .end:last-child {
    text-align: right;
  }
  /* Quality axis: solid track, a square mark at the current mix (no gradients). */
  .track {
    position: relative;
    flex: 1;
    height: 6px;
    background: var(--off);
  }
  .mark {
    position: absolute;
    top: -3px;
    width: 4px;
    height: 12px;
    margin-left: -2px;
    background: var(--amber);
  }
  table {
    border-collapse: collapse;
    width: 100%;
    font-size: 14px;
  }
  th {
    color: var(--orange);
    font-size: 12px;
    text-align: left;
    border-bottom: 1px solid var(--line);
    padding: 2px 8px 2px 0;
  }
  td {
    padding: 2px 8px 2px 0;
    border-bottom: 1px solid rgba(255, 153, 0, 0.08);
  }
  p {
    margin: 4px 0;
    font-size: 13px;
  }
</style>
