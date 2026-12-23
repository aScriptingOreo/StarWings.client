<script>
  // TOOLS > BREAK ROCK: your ship, its lasers and what else you own, against a rock's mass and
  // resistance (typed from the scan: the game shares neither). Rules in lib/mining.js.
  import Section from '../hud/Section.svelte';
  import Search from '../hud/Search.svelte';
  import Notice from '../hud/Notice.svelte';
  import PartPicker from '../hud/PartPicker.svelte';
  import PartCard, { portal } from '../hud/PartCard.svelte';
  import { asPart, baseOf, best, craftedId, describe, firing, gearOf, owned, refit, stockRig, usableRig, verdict, worst } from '../lib/mining.js';
  import { DEFAULT_QUALITY } from '../lib/crafting.js';
  import { openBlueprint } from '../lib/missions.svelte.js';
  import { recall, keep, remembered, remember } from '../lib/store.svelte.js';

  /** `mining` = the indexed pack, `items` = the ores for the search, `ore` = the picked one's id. */
  let { mining, items, ore = $bindable('') } = $props();

  const preset = new URLSearchParams(location.search); // `?tool=break&ore=…&mass=8000&resist=40` (previews)
  let ready = $derived(Boolean(mining.rigs?.length));
  let rig = $state(null);
  $effect(() => {
    if (ready && !rig) rig = usableRig(mining, remembered('miningRig', null)) ?? stockRig(mining, 'misc-prospector');
  });
  $effect(() => {
    if (rig) remember('miningRig', $state.snapshot(rig));
  });

  let mass = $state(preset.get('mass') ?? recall('rockMass', ''));
  let scanned = $state(preset.get('resist') ?? recall('rockResistance', '')); // percent, '' = not scanned
  $effect(() => (keep('rockMass', mass), keep('rockResistance', scanned)));
  let name = $derived(mining.byElement.get(ore)?.text.name);
  let guess = $derived(name ? worst(mining, name) : null);
  // Number inputs hold null once emptied.
  let typed = $derived(scanned !== '' && scanned != null && !Number.isNaN(Number(scanned)));
  let resistance = $derived(typed ? Math.min(1, Number(scanned) / 100) : guess);
  // An ore only hand tools or a ROC can mine has no ship rock, unless the scan says otherwise.
  let result = $derived(rig && resistance != null ? verdict(mining, rig, resistance, Number(mass) || null) : null);

  let ship = $derived(mining.rigs?.find((one) => one.id === rig?.ship));
  const label = (item) => item.text.name.replace(/ (Mining Laser|Module)$/, '');
  const options = (list) => list.map((item) => [item.id, asPart(item)]);
  let modules = $derived(options(mining.modules ?? []));
  let gadgets = $derived(options(mining.gadgets ?? []));

  // Pointing at spare gear shows it against what's fitted: the first laser that's on, its first module, the gadget.
  let peek = $state(null); // { item, left, top | bottom }
  function look(event, item) {
    const box = event.currentTarget.getBoundingClientRect();
    const low = box.bottom + 260 > innerHeight;
    peek = { item, left: Math.min(box.left, innerWidth - 310), top: low ? null : box.bottom + 4, bottom: low ? innerHeight - box.top + 4 : null };
  }
  let against = $derived.by(() => {
    if (!peek) return null;
    const [head] = firing(rig);
    const id = peek.item.slots != null ? head.laser : mining.modules.includes(peek.item) ? head.modules.find(Boolean) : rig.gadget;
    return id ? asPart(gearOf(mining, id)) : null;
  });
  const percentOf = (laser) => {
    const change = Math.round((laser.power / mining.byGear.get(baseOf(laser.id)).power - 1) * 100);
    return `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}%`;
  };
  const kg = (value) => `${(Math.floor(value / 10) * 10).toLocaleString('en-US')} kg`;

  /** Crafted lasers among the spares that fit one of these. */
  const craftedSpares = (fits) => [...new Set(rig.own)].filter((id) => id.includes('@') && fits.includes(baseOf(id))).map((id) => gearOf(mining, id));
  // Gear that could matter for this ship; what's already fitted needs no switch.
  let spare = $derived.by(() => {
    if (!ship) return [];
    const fits = new Set(ship.heads.flatMap((head) => head.fits));
    return [
      ['LASERS', [...mining.lasers.filter((laser) => fits.has(laser.id)), ...craftedSpares([...fits])]],
      ['MODULES', mining.modules.filter((module) => (module.power ?? 1) > 1 || (module.resist ?? 1) < 1)],
      ['GADGETS', mining.gadgets.filter((gadget) => (gadget.resist ?? 1) < 1)],
    ].filter(([, list]) => list.length > 1 || !fits.has(list[0]?.id));
  });
  let on = $derived(rig ? firing(rig).length : 0);
  const spares = (id) => rig.own.filter((one) => one === id).length;
  /** One more spare of an item; past what the ship could carry, back to none. */
  function add(item) {
    const slots = (head) => Math.max(...head.fits.map((id) => mining.byGear.get(id)?.slots ?? 0));
    const most = item.slots != null ? ship.heads.length : mining.modules.includes(item) ? ship.heads.reduce((sum, head) => sum + slots(head), 0) : 1;
    rig.own = spares(item.id) < most ? [...rig.own, item.id] : rig.own.filter((one) => one !== item.id);
  }
  function change(next) {
    rig = { ...stockRig(mining, next), own: [...rig.own, ...rig.heads.map((head) => head.laser).filter((id) => id.includes('@'))] };
  }
  const slotsOf = (head) => gearOf(mining, head.laser)?.slots ?? 0;
  function swap(head, laser) {
    // Crafted ones are one of a kind: what comes off is kept as a spare, what goes on is taken from there.
    const at = laser.includes('@') ? rig.own.indexOf(laser) : -1;
    rig.own = [...rig.own.filter((_, index) => index !== at), ...(head.laser.includes('@') ? [head.laser] : [])];
    head.laser = laser;
    head.modules = head.modules.slice(0, slotsOf(head));
  }
  const lasersFor = (head, fits) => {
    const spare = craftedSpares(fits);
    const current = head.laser.includes('@') && !spare.some((laser) => laser.id === head.laser) ? [gearOf(mining, head.laser)] : [];
    return options([...current, ...spare, ...fits.map((id) => mining.byGear.get(id))]);
  };
  /** A crafted laser's quality in one material, as typed; half-typed or out of range waits for the field to settle. */
  function quality(head, index, input, settle = false) {
    const { qualities } = gearOf(mining, head.laser);
    const typed = Math.round(Number(input.value));
    const value = input.value === '' || !Number.isFinite(typed) ? qualities[index] : Math.min(1000, Math.max(1, typed));
    head.laser = craftedId(gearOf(mining, head.laser), qualities.map((old, at) => (at === index ? value : old)));
    if (settle) input.value = value;
  }
  let before = $state(null); // the rig as it was, for UNDO
  function fit(next) {
    before = $state.snapshot(rig);
    rig = refit(mining, before, next);
  }
  /** The strongest fit for this resistance on the lasers that are on, out of a pool of gear, or everything sold, or made at `quality`. */
  const optimize = (pool, quality) => fit(best(mining, rig.ship, resistance, pool, on, quality).rig);
  // Under a kilo more isn't worth a refit.
  const gains = (limit) => limit > result.limits.fitted + 1;

  const SAYS = {
    yes: ['CAN BREAK', 'var(--green)'],
    tight: ['CAN BREAK, BARELY', 'var(--amber)'],
    timed: ['CAN BREAK WITH MODULES RUNNING', 'var(--amber)'],
    crew: ['CAN BREAK WITH MORE LASERS', 'var(--amber)'],
    swap: ['CAN BREAK WITH YOUR OTHER GEAR', 'var(--amber)'],
    buy: ['CANNOT BREAK', 'var(--red)'],
    craft: ['CANNOT BREAK', 'var(--red)'],
    no: ['CANNOT BREAK', 'var(--red)'],
  };
  let says = $derived(result && (SAYS[result.state] ?? [result.limits.fitted > 0 ? `BREAKS UP TO ${kg(result.limits.fitted)}` : typed ? 'NO POWER GETS THROUGH' : 'NEEDS A SCAN', result.limits.fitted > 0 ? 'var(--orange)' : typed ? 'var(--red)' : 'var(--amber)']));
</script>

{#if !ready}
  <Notice text="Mining gear comes with the next game data update." color="var(--amber)" />
{:else if rig && ship}
  <div class="pinned">
    <Section title="BREAK ROCK">
      <div class="wrap">
        <Search {items} bind:value={ore} placeholder="Target ore, e.g. quanta" />
        <label><span class="label">MASS</span> <input type="number" min="0" step="1" placeholder="kg, from the scan" bind:value={mass} /></label>
        <label><span class="label">RESISTANCE</span> <input type="number" min="-100" max="100" step="1" placeholder={guess != null ? `up to ${Math.round(guess * 100)}` : '%'} bind:value={scanned} /> %</label>
      </div>
      {#if says}
        <div class="verdict" style:--c={says[1]} role="status">
          <b>{says[0]}</b>
          {#if result.state === 'yes' || result.state === 'tight'}
            <span>Your lasers handle {kg(result.limits.steady)} at this resistance.</span>
          {:else if result.state === 'timed'}
            <span>{kg(result.limits.fitted)} with your timed modules on, {kg(result.limits.steady)} without.</span>
          {:else if result.state === 'crew'}
            <span>Turn on laser {result.more.map((index) => index + 1).join(' and ')} too. Now: {kg(result.limits.fitted)}.</span>
          {:else if result.state === 'craft'}
            <span>Too heavy for bought lasers. You would need crafted ones, quality {result.quality} or better: {describe(mining, result.fix)}.</span>
          {:else if result.fix}
            <span>{result.state === 'buy' ? 'You would need' : 'Fit'}: {describe(mining, result.fix)}.</span>
            {#if result.state === 'swap'}<button onclick={() => fit(result.fix)}>FIT IT</button>{/if}
          {:else if result.state === 'no'}
            <span>Too heavy for {on < rig.heads.length ? `${on} of its lasers` : 'this ship'} with any gear, crafted at top quality too: {kg(result.limits.crafted)} at most. {on < rig.heads.length ? 'Turn on more.' : 'Bring another ship.'}</span>
          {:else if result.limits.fitted > 0}
            <span>Type the scanned mass for a yes or no.</span>
          {:else}
            <span>{typed ? 'Your lasers get no power through this resistance.' : 'At its worst this ore lets none of your power through. Most rocks read lower: type what the scan says.'}</span>
          {/if}
        </div>
        <dl>
          <dt>AS FITTED</dt><dd>{kg(result.limits.steady)}</dd>
          {#if result.limits.fitted > result.limits.steady}<dt>MODULES RUNNING</dt><dd>{kg(result.limits.fitted)}</dd>{/if}
          {#if on < rig.heads.length}<dt>ALL {rig.heads.length} LASERS</dt><dd>{kg(result.limits.all)}</dd>{/if}
          <dt>BEST OF WHAT YOU OWN</dt><dd>{kg(result.limits.owned)}</dd>
          <dt>BEST SOLD</dt><dd>{kg(result.limits.any)}</dd>
          {#if result.limits.crafted > result.limits.any}<dt>BEST CRAFTED</dt><dd>{kg(result.limits.crafted)}</dd>{/if}
        </dl>
        <div class="wrap optimize">
          <span class="label">OPTIMIZE</span>
          <button disabled={!gains(result.limits.owned)} title={gains(result.limits.owned) ? 'Fits the strongest of what you own' : 'Nothing you own does better'} onclick={() => optimize(owned(rig))}>MY GEAR</button>
          <button disabled={!gains(result.limits.any)} title={gains(result.limits.any) ? 'Fits the strongest sold, owned or not' : 'Nothing sold does better'} onclick={() => optimize(null)}>SHOP GEAR</button>
          {#if result.limits.crafted > result.limits.any}<button disabled={!gains(result.limits.crafted)} title={gains(result.limits.crafted) ? 'Fits the strongest lasers made at quality 1000; type yours after' : 'Nothing does better'} onclick={() => optimize(null, 1000)}>CRAFTED</button>{/if}
          {#if before}<button title="Back to your rig before the last fit" onclick={() => ((rig = before), (before = null))}>UNDO</button>{/if}
        </div>
        <p class="dim">
          Heaviest rock at {Math.round(resistance * 100)}% resistance{typed ? ' (your scan)' : `, the worst ${name} can be`}. Uses the game's power loss per kg and the rule players' calculators share; not confirmed by CIG.
        </p>
      {:else if name}
        <p class="dim">{name} isn't in rocks for ship lasers. Mine it by hand or with a ROC.</p>
      {:else}
        <p class="dim">Pick an ore, or type what your scan says.</p>
      {/if}
    </Section>
  </div>

  <Section title="MY RIG">
    <div class="rig">
      <label class="line"><span class="label">SHIP</span>
        <select value={rig.ship} onchange={(event) => change(event.currentTarget.value)}>
          {#each mining.rigs as one (one.id)}<option value={one.id}>{one.text.name}</option>{/each}
        </select>
      </label>
      {#if rig.heads.length > 1}<p class="dim">Turn on the lasers shooting at the rock: one person each, and they add up.</p>{/if}
      {#each rig.heads as head, index (index)}
        {@const laser = gearOf(mining, head.laser)}
        <div class="line" class:off={head.off}>
          <span class="label">{rig.heads.length > 1 ? `LASER ${index + 1}` : 'LASER'}</span>
          {#if rig.heads.length > 1}
            <button class="chip fire" aria-label="Laser {index + 1} is shooting" aria-pressed={!head.off} disabled={!head.off && on === 1} title={!head.off && on === 1 ? 'At least one laser has to shoot' : ''} onclick={() => (head.off = !head.off)}>{head.off ? 'OFF' : 'ON'}</button>
          {/if}
          <span class="pick"><PartPicker options={lasersFor(head, ship.heads[index].fits)} value={head.laser} empty={false} onpick={(id) => swap(head, id)} /></span>
          {#each { length: slotsOf(head) }, slot (slot)}
            <span class="pick"><PartPicker options={modules} value={head.modules[slot] ?? ''} onpick={(id) => (head.modules = Array.from({ length: slotsOf(head) }, (_, at) => (at === slot ? id : (head.modules[at] ?? ''))))} /></span>
          {/each}
          {#if laser.craft}
            <button class="chip" aria-pressed={Boolean(laser.qualities)} title="Crafted: its materials' quality changes its power" onclick={() => (head.laser = laser.qualities ? baseOf(head.laser) : craftedId(laser, DEFAULT_QUALITY))}>CRAFTED</button>
          {/if}
        </div>
        {#if laser.qualities}
          <div class="line made" class:off={head.off}>
            <span class="label">QUALITY</span>
            {#each laser.craft.slots as slot, at (at)}
              <label><span class="label">{slot.text.name}</span> <input type="number" min="1" max="1000" step="1" value={laser.qualities[at]} oninput={(event) => quality(head, at, event.currentTarget)} onchange={(event) => quality(head, at, event.currentTarget, true)} /></label>
            {/each}
            <span>{Math.round(laser.power).toLocaleString('en-US')} power, {percentOf(laser)} against a bought one</span>
            <button onclick={() => openBlueprint(laser.craft.id)}>RECIPE</button>
          </div>
        {/if}
      {/each}
      <div class="line"><span class="label">GADGET</span>
        <span class="pick"><PartPicker options={gadgets} value={rig.gadget} onpick={(id) => (rig.gadget = id)} /></span>
        <span class="dim">One per rock.</span>
      </div>
    </div>
  </Section>

  <Section title="ALSO OWN">
    <p class="dim">Gear you have but don't have fitted. Click once per piece you have; past what your ship can carry it goes back to none.</p>
    {#each spare as [kind, list] (kind)}
      <div class="line">
        <span class="label">{kind}</span>
        <span class="wrap">
          {#each list as item (item.id)}
            <button class="chip" aria-pressed={spares(item.id) > 0} onclick={() => add(item)}
              onmouseenter={(event) => look(event, item)} onmouseleave={() => (peek = null)} onfocus={(event) => look(event, item)} onblur={() => (peek = null)}>{label(item)}{spares(item.id) > 1 ? ` × ${spares(item.id)}` : ''}</button>
          {/each}
        </span>
      </div>
    {/each}
  </Section>
  {#if peek}
    <div class="peek" use:portal style:left="{peek.left}px" style:top={peek.top == null ? null : `${peek.top}px`} style:bottom={peek.bottom == null ? null : `${peek.bottom}px`}>
      <PartCard now={against} then={asPart(peek.item)} />
    </div>
  {/if}
{/if}

<style>
  .pick {
    width: 210px;
  }
  .optimize {
    align-items: center;
    margin-top: 6px;
  }
  .peek {
    position: fixed;
    z-index: 41;
    width: 290px;
    padding: 6px 8px;
    background: #0b0b0b;
    border: 1px solid var(--cyan);
    border-left-width: 3px;
    pointer-events: none;
  }
  .verdict {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 12px;
    margin-top: 6px;
    padding: 5px 10px;
    border: 1px solid var(--c);
    border-left-width: 6px;
  }
  .verdict b {
    color: var(--c);
    font-size: 26px;
    line-height: 1.1;
  }
  .rig {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .line {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    margin-bottom: 4px;
  }
  .line > .label {
    width: 62px;
  }
  .line > .wrap {
    flex: 1;
  }
  .chip {
    padding: 1px 8px;
    border-color: var(--off);
    background: transparent;
    color: var(--white);
  }
  .fire {
    width: 42px;
  }
  .fire:disabled {
    opacity: 1;
  }
  .made input[type='number'] {
    width: 80px;
  }
  .off .pick,
  .off.made {
    opacity: 0.5;
  }
  .chip[aria-pressed='true'] {
    border-color: var(--green);
    color: var(--green);
  }
  input[type='number'] {
    width: 130px;
  }
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 8px;
    margin: 6px 0 0;
  }
  dt {
    align-self: center;
    color: var(--orange);
    font-size: 12px;
  }
  dd {
    margin: 0 12px 0 0;
    color: var(--amber);
  }
  p {
    margin: 4px 0;
    font-size: 13px;
  }
  .dim {
    color: var(--grey);
  }
</style>
