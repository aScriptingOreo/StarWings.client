<script module>
  import { mapFile } from '../lib/store.svelte.js';

  // items.json, fetched when the first item opens and kept while the data version stands.
  let loaded = { version: -1, file: null };
  const load = (version) => {
    if (loaded.version !== version) loaded = { version, file: mapFile('items') };
    return loaded.file;
  };
</script>

<script>
  import CrateView from './CrateView.svelte';
  import Rich from '../hud/Rich.svelte';
  import Hint from '../hud/Hint.svelte';
  import Tag from '../hud/Tag.svelte';
  import Mark from '../hud/Mark.svelte';
  import { app } from '../lib/store.svelte.js';
  import { totals } from '../lib/crafting.js';
  import { described, kills, numbers } from '../lib/iteminfo.js';
  import { cratesOf, lootOf } from '../lib/finder.js';
  import { dropsOf, openBlueprint, openDrop, openPlace, percent } from '../lib/missions.svelte.js';
  import { plain } from '../lib/markup.js';

  /**
   * Everything known about one FINDER item, over the page: its numbers, the game's own text, every shop,
   * every loot spot, its recipe and the missions that give it. `item` is an entry of lib/finder.js `index`.
   */
  let { item, data, crafting, missions, meta, onclose } = $props();

  let file = $state.raw(null);
  let failed = $state(false);
  $effect(() => {
    load(app.view.dataVersion)
      .then((got) => ((file = got), (failed = !got)))
      .catch(() => (failed = true));
  });
  let entry = $derived(file?.items[item.text.key] ?? null);
  let game = $derived(described(file?.texts[entry?.about]?.name));
  let stats = $derived(entry ? numbers(entry, entry.part) : []);
  let deadly = $derived(kills(entry?.gun));
  let loot = $derived(lootOf(data, item));
  let crates = $derived(cratesOf(data, item));

  let key = $derived(item.name.toLowerCase());
  let recipe = $derived(crafting?.blueprints.find((blueprint) => plain(blueprint.text.name).toLowerCase() === key));
  /** What one costs: the first option of every slot, as the crafting screen starts. */
  const materials = (node) => (node.options ? node.options.slice(0, node.count).flatMap(materials) : [node]);
  let cost = $derived(recipe ? totals(materials(recipe.cost)) : []);
  let gives = $derived(
    (missions?.missions ?? []).flatMap((mission) => {
      const drop = dropsOf(missions, mission).find((one) => plain(one.name).toLowerCase() === key);
      return drop ? [{ mission, drop }] : [];
    }),
  );
  const price = (value) => (value ? value.toLocaleString('en-US') : '–');
  const go = (then) => (onclose(), then());

  /** The native dialog: focus stays inside, Esc closes, the page behind can't be reached. */
  const modal = (node) => node.showModal();
</script>

<dialog {@attach modal} {onclose} onclick={(event) => event.target === event.currentTarget && event.currentTarget.close()}>
  <div class="inside">
    <header>
      <div>
        <h2><Rich text={item.text.name} /></h2>
        <div class="meta">{#each meta as part, at (at)}<span>{part}</span>{/each}</div>
      </div>
      <button onclick={onclose}>CLOSE</button>
    </header>
    <div class="columns">
      <section>
        {#if stats.length}
          <Tag text="NUMBERS" size={12} color="var(--orange)" />
          <dl>{#each stats as [label, value] (label)}<dt>{label}</dt><dd>{value}</dd>{/each}</dl>
        {/if}
        {#if deadly}
          <div class="heading"><Tag text="SHOTS TO KILL" size={12} color="var(--red)" /><Hint text="For 100 health, all pellets hitting, up close. Body and armor numbers are the game's own; the health isn't in the files." /></div>
          <table class="kills">
            <thead><tr><th></th>{#each deadly.parts as part (part)}<th>{part}</th>{/each}</tr></thead>
            <tbody>
              {#each deadly.rows as [armor, cells] (armor)}
                <tr><td>{armor}</td>{#each cells as { shots, seconds }, at (at)}<td>{shots}{#if seconds}<span class="dim"> {seconds.toFixed(1)} s</span>{/if}</td>{/each}</tr>
              {/each}
            </tbody>
          </table>
        {/if}
        {#if game.facts.length}
          <Tag text="IN THE GAME'S WORDS" size={12} color="var(--amber)" />
          <dl class="said">{#each game.facts as [label, value], at (at)}<dt>{label}</dt><dd>{value}</dd>{/each}</dl>
        {/if}
        {#each game.prose as line, at (at)}<p><Rich text={line} /></p>{/each}
        {#if !file && !failed}<p class="dim">Loading…</p>{:else if !stats.length && !game.facts.length && !game.prose.length}<p class="dim">The game files say nothing more about it.</p>{/if}
      </section>
      <section>
        <Tag text="SHOPS" size={12} color="var(--green)" />
        {#if item.offers.length}
          <table>
            <tbody>
              {#each item.offers as offer, at (at)}
                <tr>
                  <td>
                    {#if offer.place}<button class="link" onclick={() => go(() => openPlace(offer.place))}>{offer.where}</button>{:else}{offer.where}{/if}
                    <span class="dim">{offer.system} · {offer.name}</span>
                  </td>
                  <td>{offer.buy ? `buy ${price(offer.buy)}` : ''}</td>
                  <td class="dim">{offer.rent ? `rent ${price(offer.rent)}` : offer.sell ? `sell ${price(offer.sell)}` : ''}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}<p class="dim">No shop sells it.</p>{/if}
        {#if loot.length}
          <Tag text="LOOT, BEST ODDS FIRST" size={12} color="var(--cyan)" />
          {#if crates.length}<CrateView ids={crates} />{/if}
          <table>
            <tbody>
              {#each loot as spot (spot.place)}
                <tr>
                  <td><button class="link" onclick={() => go(() => openPlace(spot.place))}>{spot.where}</button> <span class="dim">{spot.count > 1 ? `× ${spot.count} ` : ''}{spot.system}</span></td>
                  <td class="dim">{spot.spots} {spot.spots === 1 ? 'spot' : 'spots'}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
        {#if recipe}
          <Tag text="CRAFTED FROM" size={12} color="var(--amber)" />
          <p>{cost.map((part) => `${plain(part.text.name)} ${part.kind === 'resource' ? `${+part.quantity.toFixed(3)} SCU` : `× ${part.quantity}`}`).join(', ')}
            <button class="link" onclick={() => go(() => openBlueprint(recipe.id))}>Open in CRAFTING</button> <Mark id={recipe.id} /></p>
        {/if}
        {#if gives.length}
          <Tag text={gives[0].drop.bp ? 'MISSIONS THAT CAN DROP THE BLUEPRINT' : 'MISSIONS THAT GIVE IT'} size={12} color="var(--orange)" />
          <table>
            <tbody>
              {#each gives as { mission, drop } (mission.id)}
                <tr><td><Rich text={mission.text.name} /></td><td class="dim">{drop.bp ? percent(drop.share) : `× ${drop.amount ?? 1}`}</td></tr>
              {/each}
            </tbody>
          </table>
          <p><button class="link" onclick={() => go(() => openDrop(gives[0].drop.bp ? { kind: 'BP', value: gives[0].drop.id, name: gives[0].drop.name } : { kind: 'ITEM', value: gives[0].drop.name, name: gives[0].drop.name }))}>Show them in MISSIONS</button></p>
        {/if}
      </section>
    </div>
  </div>
</dialog>

<style>
  .heading {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  dialog {
    width: min(980px, calc(100vw - 42px));
    max-width: none;
    height: fit-content;
    max-height: calc(100vh - 60px);
    padding: 0;
    overflow: hidden;
    color: var(--white);
    background: var(--background);
    border: 1px solid var(--orange);
    border-left-width: 3px;
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.7);
  }
  .inside {
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - 62px);
    padding: 10px 14px;
  }
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 600;
    text-transform: uppercase;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 12px;
    color: var(--orange);
    font-size: 13px;
  }
  .columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 0 22px;
    overflow-y: auto;
  }
  section {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    padding: 10px 6px 4px 0;
    gap: 4px;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    align-self: stretch;
    margin: 0 0 8px;
    font-size: 14px;
  }
  dt,
  dd {
    margin: 0;
    padding: 2px 0;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
  }
  dt {
    color: var(--orange);
    padding-right: 14px;
  }
  dd {
    text-align: right;
    color: var(--amber);
  }
  .said dd {
    color: var(--white);
  }
  p {
    margin: 0 0 8px;
    font-size: 14px;
    line-height: 1.35;
    user-select: text;
  }
  table {
    align-self: stretch;
    border-collapse: collapse;
    margin-bottom: 8px;
    font-size: 14px;
  }
  td {
    padding: 2px 0 2px 10px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    text-align: right;
    white-space: nowrap;
    color: var(--amber);
  }
  .kills td .dim {
    display: inline-block;
    min-width: 42px;
  }
  .kills td:first-child {
    width: auto;
    color: var(--orange);
  }
  th {
    padding-left: 10px;
    color: var(--orange);
    font-weight: 600;
    text-align: right;
  }
  td:first-child {
    width: 100%;
    padding-left: 0;
    text-align: left;
    white-space: normal;
    color: var(--white);
  }
  td.dim,
  .dim {
    color: var(--grey);
  }
  .link {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    text-align: left;
    text-decoration: underline dotted;
    text-underline-offset: 2px;
  }
  .link:hover {
    color: var(--white);
  }
</style>
