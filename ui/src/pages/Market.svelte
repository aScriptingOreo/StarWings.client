<script>
  // TOOLS > MARKET: what players offer each other on UEX's marketplace (market.json, refreshed by our server every
  // hour). Reading only: dealing happens on UEX. Everything in a listing was typed by a stranger, so it's plain text.
  import Section from '../hud/Section.svelte';
  import Notice from '../hud/Notice.svelte';
  import Scanning from '../hud/Scanning.svelte';
  import { liveFile, openUrl, remember, remembered } from '../lib/store.svelte.js';
  import { ago } from '../lib/trade.js';
  import { endless } from '../lib/reveal.svelte.js';
  import { show, shown } from '../lib/move.js';
  import { nav } from '../lib/nav.svelte.js';

  let data = $state.raw(null);
  let loading = $state(true);
  $effect(() => {
    liveFile('market')
      .then((file) => file?.listings && (show(), (data = file)))
      .catch((error) => console.error('market', error))
      .finally(() => (loading = false));
  });
  const PAGE = 24;
  let limit = $state(PAGE);
  const USUAL = { words: '', side: 'offers', kind: '', system: '', sort: 'new' };
  let asks = $state({ ...USUAL, ...remembered('marketAsks', {}) });
  $effect(() => remember('marketAsks', $state.snapshot(asks)));
  nav('market', () => $state.snapshot(asks), (was) => (asks = { ...USUAL, ...was }));
  const all = (field) => [...new Set(data?.listings.map((one) => one[field]).filter(Boolean))].sort();
  let found = $derived.by(() => {
    const words = asks.words.toLowerCase().split(/\s+/).filter(Boolean);
    const now = Date.now() / 1000;
    const list = (data?.listings ?? []).filter((one) => {
      const text = `${one.title} ${one.about} ${one.place} ${one.seller} ${one.kind}`.toLowerCase();
      return one.wants === (asks.side === 'wanted') && !(one.ends && one.ends < now) && (!asks.kind || one.kind === asks.kind) && (!asks.system || one.system === asks.system) && words.every((word) => text.includes(word));
    });
    // A price of 0 is "ask me": last either way.
    if (asks.sort !== 'new') list.sort((a, b) => !a.price - !b.price || (asks.sort === 'cheap' ? a.price - b.price : b.price - a.price));
    return list;
  });
  const link = (slug) => openUrl(`https://uexcorp.space/marketplace/item/info/${encodeURIComponent(slug)}/`);
</script>

{#if data}
  <div class="pinned"><Section title="MARKET">
    {#snippet stats()}listings {ago(data.taken * 1000)}{/snippet}
    <div class="asks">
      <input type="text" placeholder="Item, place or seller" aria-label="Search listings" bind:value={asks.words} oninput={() => (limit = PAGE)} />
      <select aria-label="Offers or wanted" bind:value={asks.side}><option value="offers">For sale</option><option value="wanted">Wanted</option></select>
      <select aria-label="Kind" bind:value={asks.kind}><option value="">Every kind</option>{#each all('kind') as kind (kind)}<option>{kind}</option>{/each}</select>
      <select aria-label="System" bind:value={asks.system}><option value="">Every system</option>{#each all('system') as system (system)}<option>{system}</option>{/each}</select>
      <select aria-label="Order" bind:value={asks.sort}><option value="new">Newest first</option><option value="cheap">Cheapest first</option><option value="dear">Most expensive first</option></select>
      <span class="dim count">{found.length} listings</span>
    </div>
  </Section></div>
  <p class="dim">Players' own listings on <button class="link" onclick={() => openUrl('https://uexcorp.space/marketplace')}>UEX's marketplace</button>. You contact the seller there; StarWing takes no part in a deal and can't vouch for anyone.</p>
  <div class="tile-grid">
    {#each found.slice(0, limit) as one (one.slug)}
      <article class="tile" data-plate-kind="listing" in:shown|global>
        <h3><button class="open" title="Open on UEX" onclick={() => link(one.slug)}>{one.title}</button></h3>
        <div class="meta">
          <span>{one.kind}</span>{#if !['sell', 'buy'].includes(one.how)}<span class="how">{one.how.toUpperCase()}</span>{/if}
          {#if one.quality}<span>Quality {one.quality}</span>{/if}{#if one.from}<span>{one.from}</span>{/if}
        </div>
        <p class="fill about">{one.about}</p>
        <div class="price">
          <b>{one.price ? `${one.price.toLocaleString('en-US')} aUEC` : 'Ask'}</b>
          <span class="dim">{one.unit ? `per ${one.unit}` : ''}{one.stock > 1 ? `, ${one.stock} left` : ''}</span>
        </div>
        <footer><span>{[one.place, one.system].filter((name, at, both) => name && both.indexOf(name) === at).join(', ') || 'No place given'}</span><span class="dim">{one.seller}, {ago(one.added * 1000)}</span></footer>
      </article>
    {/each}
  </div>
  {#if !found.length}<p class="dim">Nothing matches.</p>{/if}
  {#if found.length > limit}<div class="more" use:endless={() => (limit += PAGE)}></div>{/if}
{:else if loading}
  <Scanning text="LOADING" />
{:else}
  <Notice text="The listings could not be downloaded, or the server has none yet. Open this page again to retry." color="var(--amber)" />
{/if}

<style>
  .tile-grid {
    --tall: 1.4;
  }
  .asks {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
  }
  input {
    width: 240px;
  }
  .count {
    margin-left: auto;
  }
  .dim {
    color: var(--grey);
  }
  p {
    margin: 4px 0;
    font-size: 13px;
  }
  .about {
    color: var(--grey);
    overflow-wrap: anywhere;
  }
  .how,
  b {
    color: var(--amber);
  }
  .price {
    font-size: 15px;
  }
  footer {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    padding: 2px 0 5px;
    font-size: 12px;
  }
  footer span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .open,
  .link {
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    text-align: left;
    text-transform: inherit;
    text-decoration: underline dotted var(--orange);
    text-underline-offset: 3px;
  }
  .link {
    color: var(--cyan);
  }
  .more {
    height: 1px;
  }
</style>
