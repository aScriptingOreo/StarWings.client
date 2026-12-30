<script>
  import Modal from '../hud/Modal.svelte';
  import { elsewhere } from '../lib/board.js';
  import { board } from '../lib/board.svelte.js';
  import { day, matcher } from '../lib/days.js';
  import { hhmm, shortShard } from '../lib/hud.js';
  import { called } from '../lib/map.js';
  import { plain } from '../lib/markup.js';
  import { goal } from '../lib/goal.svelte.js';

  /** MAP > NOTES: everything the org wrote on the map. `shard` = the server you're on; `onvisit(id)` flies to a note's place. */
  let { map, shard, org, onvisit, onclose } = $props();
  let query = $state('');
  let here = $state(false);
  let sort = $state('at');
  let asking = $state(null); // the note about to be deleted: they are kept for good, so it takes a second press
  const COLUMNS = { text: 'NOTE', where: 'PLACE', server: 'SERVER', author: 'BY', at: 'WRITTEN' };
  let match = $derived(matcher(query));
  let rows = $derived(
    board
      .of('note')
      .map((entry) => ({ ...entry, text: entry.note, where: plain(called(map, entry.item) ?? 'Unknown place'), server: entry.place ? shortShard(entry.place) : 'Every server', written: day(entry.at), away: elsewhere(entry, shard) }))
      .filter((row) => (!here || !row.away) && match(`${row.text} ${row.where} ${row.server} ${row.author} ${row.written}`))
      .sort((a, b) => (sort === 'at' ? b.at - a.at : a[sort].localeCompare(b[sort], undefined, { numeric: true }) || b.at - a.at)),
  );
</script>

<Modal title="MAP NOTES" sub="{org}, {board.of('note').length} in all. They stay until someone deletes them." wide {onclose}>
  <div class="bar">
    <input placeholder="Note, place, server or name" aria-label="Filter notes" bind:value={query} />
    {#if shard}<label><input type="checkbox" bind:checked={here} /> My server only</label>{/if}
  </div>
  {#if board.error}<p class="error">{board.error}</p>{/if}
  {#if rows.length}
    <table>
      <thead><tr>{#each Object.entries(COLUMNS) as [id, label] (id)}<th aria-sort={sort === id ? (id === 'at' ? 'descending' : 'ascending') : 'none'}><button class:on={sort === id} title="Sort by this" onclick={() => (sort = id)}>{label}</button></th>{/each}<th></th></tr></thead>
      <tbody>
        {#each rows as row (row.id)}
          <tr class:away={row.away} title={row.away ? "You're not on its server" : null}>
            <td class="text">{row.text}</td>
            <td><button class="go" title="Show on the map" disabled={!map || !called(map, row.item)} onclick={() => onvisit(row.item)}>{row.where}</button></td>
            <td title={row.place}>{row.server}</td>
            <td>{row.author}</td>
            <td class="when">{row.written} {hhmm(row.at)}</td>
            <td class="end">
              <button disabled={!map || !called(map, row.item)} title="The compass on the overlay leads you there" onclick={() => goal.set(row.item, row.text)}>{goal.target?.id === row.item ? 'ON THE WAY' : 'NAVIGATE'}</button>
              {#if board.mine(row) || board.data.manage}
                {#if asking === row.id}<button class="sure" onclick={() => board.remove(row.id)} onblur={() => (asking = null)}>DELETE?</button>
                {:else}<button aria-label="Delete note" title="Delete it for everyone" onclick={() => (asking = row.id)}>×</button>{/if}
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="dim">{board.of('note').length ? 'No match.' : 'No notes yet. Pick a place on the map, write one and press NOTE.'}</p>
  {/if}
</Modal>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
  }
  .bar > input {
    width: 280px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 15px;
  }
  th,
  td {
    padding: 4px 12px 4px 4px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    text-align: left;
    vertical-align: top;
    white-space: nowrap;
  }
  th button,
  th button:is(:hover, :active):not(:disabled) {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--orange);
    font-size: 12px;
    letter-spacing: 0.06em;
  }
  th .on {
    color: var(--white);
  }
  .text {
    width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .go,
  .go:is(:hover, :active):not(:disabled) {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    text-align: left;
  }
  td button:not(.go) {
    padding: 0 6px;
    font-size: 12px;
  }
  .sure {
    border-color: var(--red);
    color: var(--red);
  }
  .away {
    opacity: 0.5;
  }
  .when,
  .dim {
    color: var(--grey);
  }
  .error {
    color: var(--amber);
  }
</style>
