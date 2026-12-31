<script>
  import Section from '../hud/Section.svelte';
  import NoData from './NoData.svelte';
  import Search from '../hud/Search.svelte';
  import Tag from '../hud/Tag.svelte';
  import Mark from '../hud/Mark.svelte';
  import Rich from '../hud/Rich.svelte';
  import { plain } from '../lib/markup.js';
  import Scanning from '../hud/Scanning.svelte';
  import { shown } from '../lib/move.js';
  import { revealer, endless } from '../lib/reveal.svelte.js';
  import { untrack } from 'svelte';
  import { mapFile, remembered, remember } from '../lib/store.svelte.js';
  import { missionPack, dropsOf, percent, jump } from '../lib/missions.svelte.js';
  import { enemies, chance, groupsOf } from '../lib/fleet.js';
  import { ladder, merged, open, spanText } from '../lib/contracts.js';
  import { nav } from '../lib/nav.svelte.js';

  // Contracts (missions.json, from the server), reloaded after each sync.
  let data = $derived(missionPack());
  let cards = $derived(data ? merged(data.missions) : []);

  // One omnisearch: typed words filter every field; a pick from its list becomes a chip
  // (`{ kind, value, name }`), and chips narrow together.
  const preset = new URLSearchParams(location.search);
  let text = $state(preset.get('q') ?? '');
  let chips = $state(
    preset.has('bp') ? [{ kind: 'BP', value: preset.get('bp'), name: preset.get('bp') }]
    : preset.has('ship') ? [{ kind: 'SHIP', value: preset.get('ship'), name: preset.get('ship') }]
    : remembered('missionChips', []),
  );
  $effect(() => remember('missionChips', chips));
  // The searched blueprint, lit on the cards and sorted first.
  // Sent here from a contract line (that mission alone) or FINDER (the missions dropping an item).
  $effect(() => {
    const { mission, chip } = jump;
    if (!mission && !chip) return;
    jump.mission = jump.chip = null;
    text = '';
    chips = [chip ?? { kind: 'MISSION', value: plain(mission.text.name), name: mission.text.name }];
    search();
  });
  let blueprint = $derived(chips.find((chip) => chip.kind === 'BP')?.value ?? '');
  let onlyBlueprints = $state(remembered('missionOnlyBp', false));
  $effect(() => remember('missionOnlyBp', onlyBlueprints));
  // A searched ship: cards show its chance to spawn and sort by it.
  let ship = $derived(chips.find((chip) => chip.kind === 'SHIP')?.value ?? '');
  let faction = $derived(chips.find((chip) => chip.kind === 'FACTION')?.value ?? '');
  let order = $state(remembered('missionSort', ''));
  $effect(() => remember('missionSort', order));
  // Your rank with the searched faction (a standing id): keeps what that rank is offered.
  let ranks = $derived(data && faction ? ladder(data, data.missions, faction) : []);
  let rank = $state('');
  let myRank = $derived(ranks.find((one) => one.id === rank));

  // The game's own briefings, from a file of their own. A contract without drops shows its briefing
  // unasked, or its card would be empty.
  let briefings = $state.raw(null);
  let briefed = $state({});
  const loadBriefings = async () => (briefings ??= await mapFile('briefings').catch(() => null));
  loadBriefings();
  const reading = (mission, drops) => briefed[mission.id] ?? taste(mission, drops);
  const taste = (mission, drops) => briefed[mission.id] === undefined && Boolean(briefings && mission.about !== undefined && !drops.length); // its first lines, unasked
  function brief(mission, drops) {
    briefed[mission.id] = taste(mission, drops) || !reading(mission, drops);
    loadBriefings();
  }
  // Cards drawn so far: more print in as the list scrolls (waterfall).
  const PAGE = 24;
  let limit = $state(PAGE);

  // Typing filters what is there in place. Enter (or a chip added or removed) shows it anew: a short MATCHING
  // plate, then the cards reveal one by one under status plates, like pilot cards (lib/move.js).
  let query = $state(untrack(() => text));
  nav('missions', () => ({ query, chips, onlyBlueprints, order }), (was) => (({ query, chips, onlyBlueprints, order } = was), (text = query), (limit = PAGE)));
  const reveal = revealer();
  const apply = () => ((query = text), (limit = PAGE));
  const search = () => reveal.run(apply);
  // The pack arriving after the page opened gets the same reveal.
  let arrived = untrack(() => Boolean(data));
  $effect(() => {
    if (data && !arrived) {
      arrived = true;
      search();
    }
  });
  const bpName = (id) => data.blueprints[id]?.name ?? id;
  const aUEC = (value) => `${value.toLocaleString('en-US')} aUEC`;

  const factions = (mission) => mission.rep.map((rep) => rep.faction.name);
  /** What a chip of each kind asks of a mission. */
  const CHIP = {
    BP: (mission, value) => drops(mission).some((drop) => drop.id === value),
    ITEM: (mission, value) => mission.drops.some((drop) => drop.item?.name === value),
    MISSION: (mission, value) => plain(mission.text.name) === value,
    GIVER: (mission, value) => mission.giver === value,
    SYSTEM: (mission, value) => mission.system === value,
    FACTION: (mission, value) => factions(mission).includes(value),
    DIFFICULTY: (mission, value) => mission.difficulty === value,
    SHIP: (mission, value) => chance(data, mission, value) > 0,
  };

  /** Rep a mission gives: the searched faction's, else its largest. */
  const repOf = (mission) => Math.max(0, ...mission.rep.filter((rep) => !faction || rep.faction.name === faction).map((rep) => rep.amount));
  /** Sort keys, largest first. Missions without the number go last. */
  const ORDER = {
    rep: repOf,
    pace: (mission) => (mission.minutes ? repOf(mission) / mission.minutes : -1),
    pay: (mission) => mission.aUEC ?? -1,
    few: (mission) => -(enemies(mission) ?? Infinity),
    many: (mission) => enemies(mission) ?? -1,
  };
  /** The lowest rank that can take it, when that isn't the first one. */
  const rankOf = (mission) => {
    const standing = mission.rank && data.standings?.[mission.rank[0]];
    return standing?.rep > 0 ? standing.text.name : '';
  };
  const ROLE = { enemy: 'var(--red)', ally: 'var(--green)', other: 'var(--cyan)' };
  const groupTitle = (group) =>
    [`${group.role.toUpperCase()}: ${group.name}`, ...group.ships.map(([name, n]) => `${name} ×${+n.toFixed(1)}`)].join('\n');
  const about = (n) => (Number.isInteger(n) ? n : `~${Math.round(n)}`);

  // The search list: every blueprint some mission drops, plus each mission, giver, system… once.
  let suggestions = $derived.by(() => {
    if (!data) return [];
    const list = new Map();
    const add = (kind, value, name = value, terms) => value && list.set(`${kind}:${value}`, { id: `${kind}:${value}`, kind, value, name, terms });
    for (const [id, text] of Object.entries(data.blueprints)) add('BP', id, text.name);
    for (const mission of data.missions) {
      add('MISSION', plain(mission.text.name), mission.text.name, [mission.giver, mission.system].filter(Boolean));
      add('GIVER', mission.giver);
      add('SYSTEM', mission.system);
      add('DIFFICULTY', mission.difficulty);
      for (const faction of factions(mission)) add('FACTION', faction);
      for (const drop of mission.drops) if (drop.item) add('ITEM', drop.item.name);
    }
    for (const [id, text] of Object.entries(data.ships ?? {})) add('SHIP', id, text.name, ['ship']);
    return [...list.values()];
  });
  const addChip = ({ kind, value, name }) => {
    if (!chips.some((chip) => chip.kind === kind && chip.value === value)) chips = [...chips, { kind, value, name }];
  };
  const dropChip = (index) => ((chips = chips.filter((_, at) => at !== index)), search());

  /** A card's drops (lib/missions.svelte.js), the searched blueprint first so it never hides under "+N more". */
  const drops = (mission) => dropsOf(data, mission).sort((a, b) => Number(b.id === blueprint) - Number(a.id === blueprint));

  let matches = $derived.by(() => {
    if (!data) return [];
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found = cards.filter((mission) => {
      const list = drops(mission);
      if (onlyBlueprints && !list.some((drop) => drop.bp)) return false;
      if (myRank && !open(data, mission, myRank.rep)) return false;
      if (!chips.every((chip) => CHIP[chip.kind]?.(mission, chip.value) ?? true)) return false;
      const haystack = [plain(mission.text.name), mission.variant, mission.giver, mission.system, mission.difficulty, ...factions(mission), ...list.map((drop) => plain(drop.name))]
        .join(' ')
        .toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
    const key = ship ? (mission) => chance(data, mission, ship) : (ORDER[order] ?? ((mission) => Number(mission.drops.length > 0)));
    return found.map((mission) => [key(mission), mission]).sort((a, b) => b[0] - a[0]).map(([, mission]) => mission);
  });
</script>

{#if !data}
  <NoData />
{:else}
  <div class="pinned"><Section title="MISSIONS" hint="The game's servers work out what most contracts pay, so a card only names aUEC where the game files do. Missions with drops come first unless you sort them.">
    {#snippet stats()}{matches.length} of {cards.length}{/snippet}
    <div class="filters">
      <Search items={suggestions} bind:query={text} free limit={10} onpick={addChip} onenter={search} ontype={apply}
        placeholder="Mission, blueprint, giver, system, faction…" />
      {#each chips as chip, index (chip.kind + chip.value)}
        <button class="chip" title="Remove" onclick={() => dropChip(index)}>
          <span class="kind">{chip.kind}</span><Rich text={chip.kind === 'BP' ? bpName(chip.value) : chip.kind === 'SHIP' ? (data.ships?.[chip.value]?.name ?? chip.name) : chip.name} /><span class="x">×</span>
        </button>
      {/each}
      <label><input type="checkbox" bind:checked={onlyBlueprints} onchange={search} /> Blueprint drops only</label>
      <label class="framed"><span>SORT</span>
        <select bind:value={order} onchange={search} disabled={Boolean(ship)} title={ship ? 'Sorted by chance of the searched ship' : ''}>
          <option value="">With drops first</option>
          <option value="rep">Most rep</option>
          <option value="pace">Most rep per minute</option>
          <option value="pay">Most aUEC (where the files say)</option>
          <option value="few">Fewest enemy ships</option>
          <option value="many">Most enemy ships</option>
        </select>
      </label>
      {#if ranks.length}
        <label class="framed"><span>MY RANK</span>
          <select bind:value={rank} onchange={search}>
            <option value="">Any</option>
            {#each ranks as one (one.id)}<option value={one.id}>{one.name} ({one.rep.toLocaleString('en-US')})</option>{/each}
          </select>
        </label>
      {/if}
    </div>
  </Section></div>

  {#if reveal.busy}
    <Scanning />
  {:else}
  {#key reveal.round}
  <div class="tile-grid">
    {#each matches.slice(0, limit) as mission, index (mission.id)}
      {@const list = drops(mission)}
      <!-- Status plate while it reveals (lib/fx.js PLATES): BLUEPRINT when it drops the searched one.
        Each card starts after the one before it, reading order (lib/move.js). -->
      <article class="tile" data-plate-kind={blueprint && list.some((drop) => drop.id === blueprint) ? 'blueprint' : 'contract'}
        in:shown|global>
        <header>
          <h3><Rich text={mission.text.name} /></h3>
          {#if mission.variant}<div class="variant" title="What sets it apart from others with this title (the game's own name for it)">{mission.variant}</div>{/if}
          <div class="meta">
            <span>{mission.giver}</span>
            {#if mission.system}<span>{mission.system}</span>{/if}
            {#if mission.difficulty}<span>{mission.difficulty}</span>{/if}
            {#if mission.span}<span>{spanText(mission.span)}</span>{/if}
            {#if rankOf(mission)}<span class="rank" title="Lowest rank that can take it">{rankOf(mission)}+</span>{/if}
            {#if mission.times > 1}<span class="dim" title="Contracts in the game files that differ in nothing listed here">× {mission.times} alike</span>{/if}
          </div>
        </header>
        <!-- The briefing takes the drops' place, so the card keeps its size. -->
        {#if reading(mission, list)}
          <p class="briefing" class:fill={!taste(mission, list)} class:taste={taste(mission, list)}>{#if briefings}<Rich text={briefings.texts[mission.about]?.name ?? ''} />{:else}Loading…{/if}</p>
        {:else}
        <div class="drops fill">
          {#each list as drop, index (index)}
            <div class="drop" class:wanted={drop.id && drop.id === blueprint}>
              {#if drop.bp}
                <Tag text="BP" color="var(--amber)" size={10} />
                <span class="name"><Rich text={drop.name} /></span>
                <span class="share">{drop.chance < 1 ? `${percent(drop.chance)} × ` : ''}{percent(drop.share)}</span>
                <Mark id={drop.id} />
              {:else}
                <span class="item">ITEM</span>
                <span class="name"><Rich text={drop.name} /></span>
                <span class="share">× {drop.amount}</span>
              {/if}
            </div>
          {:else}
            <div class="none">No drops</div>
          {/each}
        </div>
        {/if}
        {#if mission.waves}
          {@const foes = enemies(mission)}
          <div class="ships">
            <span class="label">SHIPS</span>
            {#if foes !== null}<span class="value">{about(foes)}</span><span class="dim">enemy</span>{/if}
            {#each groupsOf(data, mission) as group (group.role + group.name)}
              <span class="wave" style:--role={ROLE[group.role]} title={groupTitle(group)}>{group.name} <b>{about(+group.n.toFixed(1))}</b></span>
            {/each}
            {#if ship}<span class="chance" title="Estimate: each ship that fits a spawn is taken as equally likely">{data.ships[ship]?.name} ~{percent(chance(data, mission, ship))}</span>{/if}
          </div>
        {/if}
        {#if mission.about !== undefined}
          <button class="brief" aria-expanded={reading(mission, list) && !taste(mission, list)} onclick={() => brief(mission, list)}>{reading(mission, list) && !taste(mission, list) ? '▾' : '▸'} BRIEFING{#if !list.length}<span class="dim">{' · NO DROPS'}</span>{/if}</button>
        {/if}
        <footer>
          {#if mission.aUEC}<div><span class="label">aUEC</span><span class="value">{aUEC(mission.aUEC)}</span></div>{/if}
          {#if mission.rep.some((rep) => rep.amount)}
            <div class="rep">
              <span class="label">REP</span>
              {#each mission.rep.filter((rep) => rep.amount) as { faction, amount } (faction.name)}
                <span class="value">+{amount}</span><span class="dim"><Rich text={faction.name} /></span>
              {/each}
            </div>
          {/if}
        </footer>
      </article>
    {/each}
  </div>
  {/key}
  {/if}
  {#if !reveal.busy && matches.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
{/if}

<style>
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 6px 10px;
  }
  .chip {
    display: flex;
    align-items: baseline;
    gap: 6px;
    padding: 2px 8px;
    border: 1px solid var(--amber);
    color: var(--white);
  }
  .chip .kind {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .chip .x {
    color: var(--grey);
  }
  .chip:hover .x {
    color: var(--red);
  }
  .variant {
    margin: -2px 14px 2px 0;
    font-size: 13px;
    color: var(--amber);
  }
  .brief {
    align-self: flex-start;
    margin-bottom: 4px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .briefing {
    margin: 6px 0;
    white-space: pre-line;
    font-size: 13px;
    line-height: 1.35;
    user-select: text;
  }
  .briefing.taste {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    flex: 1 1 0;
    max-height: 68px;
    margin-bottom: auto;
    overflow: hidden;
    white-space: normal;
    color: #a0a0a0;
  }
  .tile-grid {
    --tall: 2;
  }
  .drops {
    margin: 6px 0;
  }
  .drop {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    padding: 1px 0;
  }
  .drop.wanted {
    background: rgba(255, 196, 0, 0.14);
    box-shadow: inset 2px 0 var(--amber);
  }
  .drop .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .share {
    color: var(--grey);
    font-size: 12px;
  }
  .item {
    color: var(--green);
    font-size: 10px;
    border: 1px solid var(--green);
    padding: 0 3px;
  }
  .none {
    color: var(--grey);
    font-size: 12px;
  }
  footer {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    border-top: 1px solid var(--line);
    /* Two lines, so every card's rule sits at the same height. */
    flex: none;
    height: 42px;
    overflow-y: auto;
    margin: 0 -10px;
    padding: 4px 10px 5px;
    font-size: 13px;
  }
  footer > div {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 0 6px;
  }
  .rep {
    margin-left: auto;
    justify-content: flex-end;
    text-align: right;
  }
  .label {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .value {
    color: var(--amber);
  }
  .dim {
    color: var(--grey);
  }
  .more {
    height: 1px;
  }
  .rank {
    color: var(--amber);
  }
  /* Ship waves: one tag per group, coloured by role; hover lists the likeliest ships. */
  .ships {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
    flex: none;
    max-height: 34px;
    overflow-y: auto;
    margin: 0 0 6px;
    font-size: 12px;
  }
  .wave {
    border-left: 2px solid var(--role);
    padding: 0 4px;
    color: var(--grey);
    white-space: nowrap;
  }
  .wave b {
    color: var(--white);
    font-weight: 600;
  }
  .chance {
    margin-left: auto;
    color: var(--amber);
  }
</style>
