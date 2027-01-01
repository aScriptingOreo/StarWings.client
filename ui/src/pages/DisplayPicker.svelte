<script>
  import Modal from '../hud/Modal.svelte';
  import Notice from '../hud/Notice.svelte';
  import { WIDGETS } from '../overlay/widgets.js';
  import { PANELS } from './panels.js';
  import { FIELDS, actionName, categoryName, readout } from '../lib/displays.js';
  import { game } from '../lib/displays.svelte.js';

  /** What can go on a DISPLAYS page: everything the game lets us press, everything it says, our widgets and the other pages. */
  let { pages, onpick, onclose } = $props();
  let query = $state('');
  let kind = $state('all');
  const OWN = [['shield', 'SHIELD AND HULL'], ['lamps', 'WARNING LIGHTS']];
  // Alerts belong to the overlay, whose radio only shows while someone talks.
  const widgets = [...OWN, ...[...PANELS, ...WIDGETS.filter(({ id }) => id !== 'alerts' && id !== 'radio')].map(({ id, label }) => [id, label])];

  let groups = $derived.by(() => {
    const actions = Map.groupBy(game.actions, ({ category }) => category);
    return [
      ...[...actions].map(([category, list]) => ({
        kind: 'buttons', title: category ? categoryName(category) : 'SHIP',
        items: list.map(({ name }) => ({ key: name, name: game.names.get(name)?.toUpperCase() ?? actionName(name, game.names), terms: `${name} ${actionName(name, game.names)}`, what: { action: name } })),
      })),
      ...Object.entries(FIELDS).map(([title, fields]) => ({
        kind: 'readouts', title,
        items: Object.entries(fields).map(([id, [name]]) => ({ key: id, name, terms: id, now: id, what: { field: id } })),
      })),
      { kind: 'widgets', title: 'STARWING', items: widgets.map(([id, name]) => ({ key: id, name, terms: 'widget', what: { widget: id } })) },
      { kind: 'widgets', title: 'GO TO PAGE', items: pages.map(({ id, name }) => ({ key: id, name, terms: 'page', what: { page: id } })) },
    ];
  });
  let found = $derived.by(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return groups
      .filter((group) => kind === 'all' || group.kind === kind)
      .map((group) => ({ ...group, items: group.items.filter(({ name, terms }) => words.every((word) => `${name} ${terms} ${group.title}`.toLowerCase().includes(word))) }))
      .filter(({ items }) => items.length);
  });
  const now = (id) => {
    const { text, unit } = readout(game.frame, id);
    return `${text} ${unit}`;
  };
</script>

<Modal title="Add to this page" wide {onclose}>
  <div class="bar">
    <label class="framed search"><span>FIND</span><input type="search" bind:value={query} placeholder="gear, shield, fuel…" /></label>
    <label class="framed"><span>SHOW</span><select bind:value={kind}><option value="all">ALL</option><option value="buttons">BUTTONS</option><option value="readouts">READOUTS</option><option value="widgets">WIDGETS, PAGES</option></select></label>
  </div>
  {#if !game.listed}<Notice text="These are only the buttons StarWing knows. Start the game with Game Telemetry Actions on to get all of them here." color="var(--amber)" />{/if}
  {#each found as group (group.kind + group.title)}
    <h3>{group.title} <small>{group.kind === 'buttons' ? 'BUTTONS' : group.kind === 'readouts' ? 'READOUTS' : ''} {group.items.length}</small></h3>
    <div class="items">
      {#each group.items as item (item.key)}
        <button class={group.kind} onclick={() => onpick(item.what)}><span>{item.name}</span>{#if item.now}<em>{now(item.now)}</em>{/if}</button>
      {/each}
    </div>
  {:else}
    <Notice text="Nothing by that name." color="var(--grey)" />
  {/each}
</Modal>

<style>
  .bar {
    position: sticky;
    top: -10px;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 6px 0;
    background: var(--background);
  }
  .search {
    flex: 1;
    min-width: 200px;
  }
  .search input {
    flex: 1;
    min-width: 0;
    border: none;
  }
  h3 {
    margin: 12px 0 4px;
    color: var(--orange);
    font-size: 15px;
    font-weight: 600;
  }
  small {
    color: var(--grey);
  }
  .items {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 3px;
  }
  .items button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 36px;
    text-align: left;
    border-left: 3px solid var(--orange);
  }
  .items button.readouts {
    border-left-color: var(--green);
  }
  .items button.widgets {
    border-left-color: var(--cyan);
  }
  em {
    flex: none;
    max-width: 50%;
    overflow: hidden;
    color: var(--white);
    font-style: normal;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
