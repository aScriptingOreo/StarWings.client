<script>
  import Section from '../hud/Section.svelte';
  import NoData from './NoData.svelte';
  import Mark from '../hud/Mark.svelte';
  import Rich from '../hud/Rich.svelte';
  import { plain } from '../lib/markup.js';
  import { KEEP } from '../lib/marks.js';
  import { marks, orgMarks, own, syncMarks } from '../lib/marks.svelte.js';
  import { dropsOf, missionPack, openBlueprint, openDrop, percent } from '../lib/missions.svelte.js';
  import { askFor, blueprintMenu } from '../lib/dialogs.svelte.js';
  import { endless } from '../lib/reveal.svelte.js';
  import { app, gameData, logHistory, remember, remembered } from '../lib/store.svelte.js';

  // Every craftable blueprint (crafting.json) with your mark, who in the org owns or wants it, and what drops it.
  let data = $state.raw(null);
  $effect(() => {
    app.view.dataVersion;
    gameData('crafting')
      .then((pack) => (data = pack))
      .catch((error) => console.error('game_data', error));
  });
  let missions = $derived(missionPack());

  let org = $derived(app.view?.session && app.view?.activeOrg ? app.view.activeOrg : null);
  let shared = $derived(orgMarks());
  $effect(() => {
    if (org?.orgId) syncMarks();
  });

  let query = $state(new URLSearchParams(location.search).get('q') ?? '');
  let only = $state(remembered('blueprintsOnly', ''));
  let category = $state(remembered('blueprintsCategory', ''));
  $effect(() => remember('blueprintsOnly', only));
  $effect(() => remember('blueprintsCategory', category));

  /** Blueprint id -> how many missions drop it, and its best share of a pool. */
  let sources = $derived.by(() => {
    const out = {};
    for (const mission of missions?.missions ?? []) {
      for (const drop of dropsOf(missions, mission)) {
        if (!drop.bp) continue;
        const seen = (out[drop.id] ??= { count: 0, best: 0 });
        seen.count++;
        seen.best = Math.max(seen.best, drop.share * (drop.chance ?? 1));
      }
    }
    return out;
  });
  let categories = $derived([...new Set((data?.blueprints ?? []).map((blueprint) => blueprint.category))].sort());
  let mine = $derived(marks());
  const tally = (how) => Object.values(mine).filter((mark) => mark === how).length;
  const keeps = (id, filter = only) => KEEP[filter]?.(mine[id], shared.held[id] ?? []) ?? true;
  let found = $derived.by(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return (data?.blueprints ?? [])
      .filter((blueprint) => (!category || blueprint.category === category) && keeps(blueprint.id))
      .map((blueprint) => ({ ...blueprint, name: plain(blueprint.text.name) }))
      .filter(({ name, category }) => words.every((word) => `${name} ${category}`.toLowerCase().includes(word)))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  const PAGE = 60;
  let limit = $state(PAGE);
  $effect(() => {
    query, only, category;
    limit = PAGE;
  });
  // The old Game.logs name every blueprint received since the game last cleared them.
  let logged = $state('');
  async function fromLogs() {
    logged = 'Reading the logs…';
    const all = [app.view.local.tally, ...(await logHistory())].flatMap((tally) => tally?.blueprints ?? []);
    const { marked, unknown } = await own(all);
    logged = `${all.length} received in your logs, ${marked} newly marked${unknown.length ? `. Not in the recipe list: ${unknown.join(', ')}` : ''}.`;
  }
  const names = (held, how) => held.filter((one) => one.how === how && !one.you).map((one) => one.name).join(', ');
  const EMPTY = {
    owned: 'Nothing marked as owned yet. Click + on a blueprint twice.',
    want: 'Nothing marked as wanted yet. Click + on a blueprint.',
    org: 'Nobody in the org shared one yet.',
    trade: 'No match yet: nobody owns what you want, or wants what you own.',
  };
</script>

{#if !data}
  <NoData />
{:else}
  <div class="pinned"><Section title="BLUEPRINTS">
    <div class="filters">
      <input bind:value={query} placeholder="Blueprint, e.g. arrowhead" />
      <select bind:value={only} aria-label="Which blueprints">
        <option value="">All blueprints</option>
        <option value="want">Wanted ({tally('want')})</option>
        <option value="owned">Owned ({tally('owned')})</option>
        {#if org}
          <option value="org">Marked in the org ({Object.keys(shared.held).length})</option>
          <option value="trade">Org matches ({Object.keys(shared.held).filter((id) => keeps(id, 'trade')).length})</option>
        {/if}
      </select>
      <select bind:value={category} aria-label="Category">
        <option value="">Every category</option>
        {#each categories as name (name)}<option>{name}</option>{/each}
      </select>
      {#if org}
        <label class="check" title="Members of {org.name} see what you marked as owned or wanted. Untick to take it back.">
          <input type="checkbox" checked={shared.sharing} disabled={!shared.sharing && !Object.keys(mine).length}
            onchange={(event) => syncMarks(event.currentTarget.checked ? { ...mine } : {})} />
          Share my marks with {org.name}
        </label>
      {/if}
      <button title="Read which blueprints your saved Game.logs say you received" onclick={fromLogs}>MARK FROM GAME LOGS</button>
      <span class="count">{found.length} of {data.blueprints.length}</span>
    </div>
    {#if logged}<p class="dim">{logged} New ones are marked as you get them.</p>{/if}
    {#if org && shared.error}<p class="error">{shared.error}</p>{/if}
  </Section></div>

  <div class="list">
    {#each found.slice(0, limit) as blueprint (blueprint.id)}
      {@const held = shared.held[blueprint.id] ?? []}
      {@const source = sources[blueprint.id]}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="row" oncontextmenu={(event) => blueprintMenu(event, blueprint)}>
        <Mark id={blueprint.id} />
        <button class="name" title="Open in CRAFTING" onclick={() => openBlueprint(blueprint.id)}><Rich text={blueprint.text.name} /></button>
        <span class="dim">{blueprint.category}</span>
        <span class="org">
          {#if names(held, 'owned')}<span class="owns">OWNED BY</span> {names(held, 'owned')}{/if}
          {#if org && mine[blueprint.id] !== 'owned'}<button class="ask" title="Ask {names(held, 'owned') || 'the org'} to craft it for you" onclick={() => askFor(blueprint.id)}>REQUEST</button>{/if}
          {#if names(held, 'want')}<span class="wants">WANTED BY</span> {names(held, 'want')}{/if}
        </span>
        {#if source}
          <button class="link" title="Show them in MISSIONS" onclick={() => openDrop({ kind: 'BP', value: blueprint.id, name: blueprint.text.name })}>
            {source.count} {source.count === 1 ? 'mission' : 'missions'}, up to {percent(source.best)}
          </button>
        {:else}<span class="dim">no mission drops it</span>{/if}
      </div>
    {:else}
      <p class="dim">{(!query && !category && EMPTY[only]) || 'No match.'}</p>
    {/each}
  </div>
  {#if found.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
{/if}

<style>
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .count {
    margin-left: auto;
    color: var(--grey);
    font-size: 13px;
  }
  .list {
    margin-top: 4px;
  }
  .row {
    display: grid;
    grid-template-columns: 52px minmax(160px, 2fr) minmax(110px, 1fr) minmax(120px, 2fr) 170px;
    align-items: center;
    gap: 0 10px;
    padding: 2px 6px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    font-size: 14px;
  }
  .row:hover {
    background: rgba(255, 153, 0, 0.07);
  }
  .name,
  .link {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name:hover {
    color: var(--amber);
  }
  .link {
    color: var(--cyan);
    font-size: 13px;
    text-align: right;
  }
  .row > :last-child {
    text-align: right;
  }
  .org {
    font-size: 13px;
  }
  .ask {
    padding: 0 6px;
    font-size: 11px;
  }
  .owns,
  .wants {
    color: var(--green);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .wants {
    color: var(--cyan);
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
  .error {
    color: var(--red);
    font-size: 12px;
  }
  .more {
    height: 1px;
  }
</style>
