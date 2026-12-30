<script>
  import { shown } from '../lib/move.js';
  import { openPlace } from '../lib/missions.svelte.js';
  import { length } from '../lib/map.js';
  import { LEVELS, ago } from '../lib/trade.js';

  /** One trade route, its loads at today's prices (`route` = `priced` in lib/trade.js); `head` and `actions` differ by list. */
  let { route, head = '', back = null, actions, onopen } = $props();
  const money = (value) => Math.round(value).toLocaleString('en-US');
  const CAPPED = { money: 'your budget', stock: 'what was in stock', demand: 'what the shop wanted' };
</script>

{#snippet stop(shop, price, level)}
  <div class="stop">
    {#if shop.mapId}<button class="link" title="Show on the map" onclick={() => openPlace(shop.mapId)}>{shop.place}</button>{:else}<span>{shop.place}</span>{/if}
    <span class="dim">{shop.system}{shop.auto ? ' · auto load' : ''}</span>
    <span class="price">{money(price)}{#if level}<i class="dim">{level}</i>{/if}</span>
  </div>
{/snippet}

<article class="tile" data-plate-kind="route" in:shown|global>
  <header>
    <h3>{route.profit > 0 ? `+${money(route.profit)}` : '--'} <small>aUEC</small></h3>
    <div class="meta">
      <span>{route.hour ? `${money(route.hour)} / hour` : 'no time: pick a ship'}</span>
      {#if route.minutes}<span>~{Math.round(route.minutes)} min</span>{/if}
      {#if head}<span class="dim">{head}</span>{/if}
    </div>
  </header>
  <div class="fill">
    {#each route.loads as one, at (at)}
      <div class="load">
        <button class="open" title="Every price" onclick={() => onopen?.(one.name)}>{one.name}</button>
        {#if one.run}
          <span class="scu" title={one.run.capped ? `Limited by ${CAPPED[one.run.capped]}` : 'A full hold'}>{one.run.scu} SCU{one.run.capped ? '*' : ''}</span>
          <span class="dim">costs {money(one.run.cost)}, +{Math.round(one.run.roi * 100)}%{one.metres == null ? '' : one.metres ? `, ${length(one.metres)}` : ', close by'}</span>
        {:else}<span class="gone">{one.sell && one.buy ? 'NO PROFIT NOW' : 'NOT TRADED THERE NOW'}</span>{/if}
      </div>
      {#if one.sell}{@render stop(one.sell.shop, one.sell.buy, `stock ${one.sell.stock || LEVELS[one.sell.left] || '?'}`)}{:else}<div class="stop dim">{one.from}</div>{/if}
      {#if one.buy}{@render stop(one.buy.shop, one.buy.sell, one.buy.demand ? `wants ${one.buy.demand}` : one.buy.full ? `shelf ${LEVELS[one.buy.full]}` : '')}{:else}<div class="stop dim">{one.to}</div>{/if}
      {#if one.sell && one.buy}<div class="dim age">reported {ago(Math.min(one.sell.at, one.buy.at))}</div>{/if}
    {/each}
    {#if back}<div class="age"><span class="dim">Back:</span> {back.good.name}, +{money(back.profit)}</div>{/if}
  </div>
  <footer>{@render actions()}</footer>
</article>

<style>
  h3 {
    color: var(--green);
  }
  small {
    font-size: 11px;
  }
  .fill {
    margin-top: 5px;
    font-size: 13px;
  }
  .load {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 10px;
    padding-top: 3px;
    border-top: 1px solid rgba(255, 153, 0, 0.12);
  }
  .stop {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding-left: 10px;
  }
  .price {
    margin-left: auto;
    padding-right: 4px;
    color: var(--amber);
    white-space: nowrap;
  }
  i {
    margin-left: 8px;
    font-style: normal;
    font-size: 12px;
  }
  .scu {
    color: var(--amber);
  }
  .age {
    padding-left: 10px;
    font-size: 12px;
  }
  .gone {
    color: var(--red);
  }
  .dim {
    color: var(--grey);
  }
  .link,
  .open {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    text-align: left;
    text-decoration: underline dotted;
    text-underline-offset: 2px;
  }
  .open {
    color: var(--white);
    text-decoration-color: var(--orange);
  }
  footer {
    display: flex;
    gap: 6px;
    margin: 0 -10px;
    padding: 4px 10px 5px;
    border-top: 1px solid var(--line);
  }
  footer :global(button) {
    padding: 1px 10px;
    font-size: 13px;
  }
</style>
