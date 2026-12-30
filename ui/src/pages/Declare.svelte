<script>
  import { untrack } from 'svelte';
  import Modal from '../hud/Modal.svelte';
  import Quality from '../hud/Quality.svelte';
  import { board } from '../lib/board.svelte.js';
  import { goods } from '../lib/goods.svelte.js';
  import { known } from '../lib/materials.js';

  /** Type in what you have (`kind` stock) or need, several materials at once. `lines`: `[{ item }]` to start from. */
  let { kind = 'stock', lines = [], onclose } = $props();
  const blank = () => ({ item: '', qty: null, quality: null, place: '' });
  let rows = $state(untrack(() => (lines.length ? lines.map((line) => ({ ...blank(), ...line })) : [blank()])));
  let has = $derived(kind === 'stock');
  let materials = $derived(goods().materials);
  let ready = $derived(rows.filter((row) => row.item.trim() && row.qty > 0));
  const about = (row) => known(materials, row.item);

  function send(event) {
    event.preventDefault();
    if (!ready.length) return;
    const fresh = [];
    for (const { item, qty, quality, place } of ready) {
      const entry = { kind, item: about({ item })?.name ?? item.trim(), qty, quality, place: place.trim() || null };
      const same = (one) => one.item.toLowerCase() === entry.item.toLowerCase() && one.quality === entry.quality && (one.place ?? null) === entry.place;
      const [twin, before] = [fresh.find(same), has && board.of('stock').find((one) => board.mine(one) && same(one))];
      // More of a lot you already have there is one bigger lot.
      if (twin) twin.qty += qty;
      else if (before) board.edit(before, { qty: before.qty + qty });
      else fresh.push(entry);
    }
    if (fresh.length) board.post(...fresh);
    onclose();
  }
</script>

<Modal title={has ? 'What I have' : 'What I need'} sub={has ? 'Everyone in the org sees it, with your name' : 'Members with some can say they bring it'} color={has ? 'var(--green)' : 'var(--amber)'} wide {onclose}>
  <form id="declare" onsubmit={send}>
    {#each rows as row, at (row)}
      {@const one = about(row)}
      <div class="line">
        <!-- svelte-ignore a11y_autofocus -->
        <input class="item" list="goods" maxlength="100" placeholder="Material" aria-label="Material" autofocus={at === rows.length - 1 && !row.item} bind:value={row.item} />
        <input class="qty" type="number" min="0" max="1000000" step="any" placeholder="Amount" aria-label="Amount" bind:value={row.qty} />
        <span class="unit">{one ? (one.unit === '×' ? 'pieces' : 'SCU') : ''}</span>
        <Quality bind:value={row.quality} steps={one?.steps} placeholder={has ? 'Quality' : 'At least'} />
        {#if has}<input class="place" maxlength="100" placeholder="Where it lies (optional)" aria-label="Where it lies" bind:value={row.place} />{/if}
        {#if rows.length > 1}<button type="button" aria-label="Take this line out" onclick={() => rows.splice(at, 1)}>×</button>{/if}
      </div>
    {/each}
    <button type="button" onclick={() => rows.push(blank())}>+ ANOTHER MATERIAL</button>
    <datalist id="goods">{#each materials.values() as { name } (name)}<option value={name}></option>{/each}</datalist>
    <p>Mined materials come in fixed qualities, says the game's own data: those are the buttons. Anything else can be typed. {has ? 'Different qualities of one material are separate lots.' : 'Leave it empty when any will do.'}</p>
  </form>
  {#snippet footer()}
    <button onclick={onclose}>CANCEL</button>
    <button class="main" form="declare" disabled={!ready.length}>{has ? 'DECLARE' : 'ASK FOR'} {ready.length || ''}</button>
  {/snippet}
</Modal>

<style>
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 6px 0;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
  }
  form > button {
    margin-top: 8px;
  }
  .item {
    width: 210px;
  }
  .qty {
    width: 96px;
  }
  .unit {
    width: 42px;
    color: var(--grey);
    font-size: 13px;
  }
  .place {
    flex: 1 1 170px;
  }
  .main:not(:disabled) {
    background: var(--orange);
    color: #000;
  }
  p {
    margin: 8px 0 0;
    color: var(--grey);
    font-size: 13px;
  }
</style>
