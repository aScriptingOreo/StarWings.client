<script>
  import Declare from './Declare.svelte';
  import Lot from '../hud/Lot.svelte';
  import MaterialInfo from './MaterialInfo.svelte';
  import Section from '../hud/Section.svelte';
  import { supply } from '../lib/board.js';
  import { board } from '../lib/board.svelte.js';
  import { rightClick } from '../lib/dialogs.svelte.js';
  import { goods } from '../lib/goods.svelte.js';
  import { known, requested } from '../lib/materials.js';
  import { nav } from '../lib/nav.svelte.js';
  import { queue } from '../lib/queue.svelte.js';
  import { remember, remembered } from '../lib/store.svelte.js';

  // The org's master list: what members say they hold, against what is needed. A click opens who has how much of one.
  let data = $derived(goods());
  let rows = $derived(supply([...board.of('need'), ...board.of('stock')], requested(board.of('request'), data.recipes)));
  let mine = $derived(board.of('stock').filter(board.mine).sort((a, b) => a.item.localeCompare(b.item) || (b.quality ?? -1) - (a.quality ?? -1)));

  const VIEWS = [['all', 'ALL'], ['short', 'SHORT'], ['mine', 'MINE']];
  let view = $state(remembered('materialsView', 'all'));
  $effect(() => remember('materialsView', view));
  let query = $state('');
  let picked = $state(new URLSearchParams(location.search).get('material') ?? '');
  nav('material', () => ({ view, picked }), (was) => ({ view, picked } = was));
  const has = (name) => query.toLowerCase().split(/\s+/).every((word) => name.toLowerCase().includes(word));
  let shown = $derived(rows.filter((row) => has(row.item) && (view === 'short' ? row.short : row.have || row.need)));
  let declaring = $state(null); // { kind, lines }

  const count = (n) => +n.toFixed(2);
  const unit = (item) => known(data.materials, item)?.unit ?? '';
  const amount = (n, item) => (n ? `${count(n)}${unit(item)}` : '–');
  const own = (row) => row.stock.filter(board.mine).reduce((sum, one) => sum + one.qty, 0);
  const declare = (kind = 'stock', ...lines) => (declaring = { kind, lines });
  let list = $derived(queue.needs.filter((one) => !one.got));
  const needList = () => board.post(...list.slice(0, 50).map(({ text, quantity, quality }) => ({ kind: 'need', item: text.name, qty: +quantity.toFixed(3), quality: quality || null })));
  const menu = (event, item) =>
    rightClick(event, item, [
      { text: 'WHO HAS IT', run: () => (picked = item) },
      { text: 'I HAVE SOME…', color: 'var(--green)', run: () => declare('stock', { item }) },
      { text: 'I NEED SOME…', color: 'var(--amber)', run: () => declare('need', { item }) },
    ]);
</script>

<div class="bar">
  <button class="main" onclick={() => declare()}>+ DECLARE WHAT I HAVE</button>
  <button onclick={() => declare('need')}>+ I NEED…</button>
  {#if list.length}<button title="Everything unticked on your list in CRAFTING" onclick={needList}>I NEED MY SHOPPING LIST ({list.length})</button>{/if}
  <span class="spacer"></span>
  {#each VIEWS as [id, label] (id)}<button aria-pressed={view === id} class:on={view === id} onclick={() => (view = id)}>{label}{id === 'mine' && mine.length ? ` (${mine.length})` : id === 'short' ? ` (${rows.filter((row) => row.short).length})` : ''}</button>{/each}
  <input type="search" bind:value={query} placeholder="Filter materials" />
</div>

{#if view === 'mine'}
  <Section title="WHAT I HAVE">
    {#each mine.filter((lot) => has(lot.item)) as lot (lot.id)}
      <Lot {lot} name={lot.item} unit={unit(lot.item)} steps={known(data.materials, lot.item)?.steps} />
    {:else}
      <p class="dim">Nothing declared yet. The game shows StarWing no inventories: type in what your org may count on.</p>
    {/each}
  </Section>
{:else}
  <Section title="MASTER LIST">
    {#snippet stats()}{rows.filter((row) => row.have).length} in stock{/snippet}
    {#if shown.length}
      <table>
        <thead><tr><th>MATERIAL</th><th>IN STOCK</th><th>BEST QUALITY</th><th>HELD BY</th><th>YOURS</th><th>NEEDED</th><th>SHORT</th></tr></thead>
        <tbody>
          {#each shown as row (row.item.toLowerCase())}
            <tr onclick={() => (picked = row.item)} oncontextmenu={(event) => menu(event, row.item)}>
              <td><button class="name" title="Who has how much">{row.item}</button></td>
              <td>{amount(row.have, row.item)}</td>
              <td>{row.best ?? '–'}</td>
              <td>{row.holders ? `${row.holders} ${row.holders === 1 ? 'member' : 'members'}` : '–'}</td>
              <td class:yours={own(row)}>{amount(own(row), row.item)}</td>
              <td>{amount(row.need, row.item)}{#if row.need && row.quality}<span class="dim">&nbsp;at {row.quality}+</span>{/if}</td>
              <td class:short={row.short} class:met={row.need && !row.short}>{row.short ? amount(row.short, row.item) : row.need ? 'covered' : '–'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="dim">Click a material for who has it. Right-click to add yours. SHORT counts only stock good enough for whoever needs it.</p>
    {:else}
      <p class="dim">{query ? 'No match.' : view === 'short' ? 'Nothing is short.' : 'Nothing declared yet. Start with what you have: the more members do, the more this is worth.'}</p>
    {/if}
  </Section>
{/if}

{#if picked}
  <MaterialInfo item={picked} row={rows.find((row) => row.item.toLowerCase() === picked.toLowerCase())} onclose={() => (picked = '')} ondeclare={(kind) => declare(kind, { item: picked })} />
{/if}
{#if declaring}<Declare {...declaring} onclose={() => (declaring = null)} />{/if}

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin: 4px 0;
  }
  .main,
  .on {
    background: var(--orange);
    color: #000;
  }
  .spacer {
    flex: 1;
  }
  input {
    width: 200px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 15px;
  }
  th {
    color: var(--orange);
    font-size: 12px;
    letter-spacing: 0.06em;
    text-align: left;
  }
  th,
  td {
    padding: 3px 10px 3px 4px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
  }
  tbody tr {
    cursor: pointer;
  }
  tbody tr:hover {
    background: rgba(255, 153, 0, 0.1);
  }
  .name,
  .name:hover:not(:disabled),
  .name:active:not(:disabled) {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: left;
  }
  .yours {
    color: var(--cyan);
  }
  .met {
    color: var(--green);
  }
  .short {
    color: var(--red);
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
  p {
    margin: 4px;
  }
</style>
