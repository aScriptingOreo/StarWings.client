<script module>
  /** Moves a node to <body>, where nothing clips a fixed box or shifts it. */
  export const portal = (node) => {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  };
</script>

<script>
  import { shown, versus } from '../lib/loadout.js';
  import { buyAt, loadShops, shops } from '../lib/shops.svelte.js';

  /** Two modules side by side: the fitted one (`now`, null = empty) against another (`then`), and where that one sells. */
  let { now, then } = $props();

  loadShops();
  let compare = $derived(versus(now, then));
  let sold = $derived(buyAt(then)); // FINDER's shops; empty when nobody sells it
  const SOLD = 4;
  const better = (row) => {
    if (row.now == null || row.then == null || !row.better || Math.abs(row.now - row.then) < 1e-6) return '';
    return (row.then > row.now) === (row.better === 'high') ? 'good' : 'bad';
  };
</script>

<div class="head"><span>{now ? now.text.name : 'Empty'}</span><span>→</span><span class="then">{then.text.name}</span></div>
<table>
  <tbody>
    {#each compare as row (row.label)}
      <tr>
        <td class="label">{row.label}</td>
        <td>{shown(row.now, row.unit)}</td>
        <td class="then {better(row)}">{shown(row.then, row.unit)}</td>
      </tr>
    {/each}
  </tbody>
</table>
<div class="buy">
  <span class="label">BUY</span>
  {#if sold?.length}
    {#each sold.slice(0, SOLD) as offer, index (index)}
      <div class="offer"><span>{offer.where} <i>{offer.system}</i></span><span>{offer.buy.toLocaleString('en-US')} aUEC</span></div>
    {/each}
    {#if sold.length > SOLD}<div class="more">+{sold.length - SOLD} more in FINDER</div>{/if}
  {:else if sold}
    <span class="none">Cannot be bought</span>
  {:else}
    <span class="none">{shops.failed ? 'Shops unavailable offline' : 'Loading shops…'}</span>
  {/if}
</div>

<style>
  .head {
    display: flex;
    gap: 6px;
    margin-bottom: 4px;
    font-size: 12px;
    color: var(--grey);
  }
  .head .then {
    color: var(--cyan);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  td {
    padding: 1px 0;
    color: var(--grey);
    text-align: right;
  }
  td.label {
    text-align: left;
    color: var(--orange);
  }
  td.then {
    color: var(--white);
    padding-left: 10px;
  }
  .buy {
    margin-top: 6px;
    padding-top: 4px;
    border-top: 1px solid var(--line);
    font-size: 12px;
  }
  .buy .label {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .offer {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    color: var(--white);
  }
  .offer i {
    font-style: normal;
    color: var(--grey);
    font-size: 11px;
  }
  .none {
    margin-left: 6px;
    color: var(--amber);
  }
  .more {
    color: var(--grey);
    font-size: 11px;
  }
  td.good {
    color: var(--green);
  }
  td.bad {
    color: var(--red);
  }
</style>
