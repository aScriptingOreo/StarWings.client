<script>
  import Modal from '../hud/Modal.svelte';
  import PriceLine from '../hud/PriceLine.svelte';
  import { openPlace } from '../lib/missions.svelte.js';
  import { LEVELS, ago } from '../lib/trade.js';
  import { loadPast } from '../lib/uex.js';

  /** One commodity: its price line (today's five best shops each way) and every shop that sells or buys it. */
  let { good, onroute, onclose } = $props();
  let history = $derived(loadPast(good));
  const money = (value) => value.toLocaleString('en-US');
  let sub = $derived([good.code, good.kind, good.illegal && 'ILLEGAL', good.volatile && 'UNSTABLE CARGO'].filter(Boolean).join(' · '));
</script>

{#snippet list(title, offers, price, level)}
  <div class="half">
    <h3>{title} <span class="dim">{offers.length}</span></h3>
    <table>
      <tbody>
        {#each offers as offer, at (at)}
          <tr>
            <td>
              {#if offer.shop.mapId}<button class="link" title="Show on the map" onclick={() => (onclose(), openPlace(offer.shop.mapId))}>{offer.shop.place}</button>{:else}{offer.shop.place}{/if}
              <span class="dim">{offer.shop.system}</span>
              <div class="dim small">{offer.shop.name}{offer.least ? `, boxes of ${offer.least} to ${offer.most} SCU` : ''}</div>
            </td>
            <td class="price">{money(price(offer))}<div class="dim small">{level(offer)}</div></td>
            <td class="dim small">{ago(offer.at)}</td>
          </tr>
        {:else}<tr><td class="dim">No shop known</td></tr>{/each}
      </tbody>
    </table>
  </div>
{/snippet}

<Modal title={good.name} {sub} wide {onclose}>
  {#await history}
    <p class="dim">Loading the price history…</p>
  {:then past}
    <PriceLine {past} />
  {:catch}
    <p class="dim">UEX could not be reached for the price history.</p>
  {/await}
  <div class="both">
    {@render list('WHERE TO BUY', good.sells, (offer) => offer.buy, (offer) => (offer.stock ? `${money(offer.stock)} SCU` : (LEVELS[offer.left] ?? '')))}
    {@render list('WHERE TO SELL', good.buys, (offer) => offer.sell, (offer) => (offer.demand ? `wants ${money(offer.demand)} SCU` : offer.full ? `shelf ${LEVELS[offer.full]}` : ''))}
  </div>
  {#snippet footer()}<button onclick={onroute}>FIND ROUTES WITH IT</button>{/snippet}
</Modal>

<style>
  .both {
    display: flex;
    flex-wrap: wrap;
    gap: 0 24px;
  }
  .half {
    flex: 1 1 320px;
    min-width: 0;
  }
  h3 {
    margin: 10px 0 2px;
    color: var(--orange);
    font-size: 13px;
    font-weight: 600;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  td {
    padding: 2px 0 2px 10px;
    border-top: 1px solid rgba(255, 153, 0, 0.12);
    text-align: right;
    vertical-align: top;
    white-space: nowrap;
  }
  td:first-child {
    width: 100%;
    padding-left: 0;
    text-align: left;
    white-space: normal;
  }
  .price {
    color: var(--amber);
  }
  .small {
    font-size: 12px;
  }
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
</style>
