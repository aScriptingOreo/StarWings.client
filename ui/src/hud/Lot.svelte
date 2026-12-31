<script>
  import Quality from './Quality.svelte';
  import Sure from './Sure.svelte';
  import { board } from '../lib/board.svelte.js';
  import { lately } from '../lib/marks.js';

  /** One lot of yours: how much, its quality and where it lies, changed in place. Clicks are sent together, once they rest. */
  let { lot, unit = '', steps = [], name = '' } = $props();
  let draft = $state.raw(null); // what was typed and isn't sent yet
  let now = $derived({ qty: lot.qty, quality: lot.quality, place: lot.place, ...draft });
  const send = lately(() => {
    const change = draft;
    if (change?.qty === 0) return; // none left: REMOVE says so, and asks
    if (change) board.edit(lot, change);
    draft = null;
  }, 700);
  function change(next) {
    draft = { ...draft, ...next };
    send();
  }
  const amount = (value) => Math.max(0, Math.min(1_000_000, +(+value || 0).toFixed(3)));
</script>

<div class="lot">
  {#if name}<b>{name}</b>{/if}
  <span class="qty">
    <button type="button" aria-label="Less" onclick={() => change({ qty: amount(now.qty - 1) })}>−</button>
    <input type="number" min="0" step="any" aria-label="Amount" value={now.qty} onchange={(event) => change({ qty: amount(event.currentTarget.value) })} />
    <button type="button" aria-label="More" onclick={() => change({ qty: amount(now.qty + 1) })}>+</button>
    <span class="dim">{unit}</span>
  </span>
  <Quality value={now.quality} {steps} onpick={(quality) => change({ quality })} />
  <input class="place" maxlength="100" placeholder="Where it lies" aria-label="Where it lies" value={now.place ?? ''} onchange={(event) => change({ place: event.currentTarget.value.trim() || null })} />
  {#if now.qty === 0}<span class="gone">NONE LEFT? PRESS REMOVE</span>{/if}
  <Sure title="Take it off the list" onsure={() => ((draft = null), board.remove(lot.id))}>REMOVE</Sure>
</div>

<style>
  .lot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    padding: 3px 4px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
  }
  b {
    min-width: 150px;
    font-weight: 600;
  }
  .qty {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .qty input {
    width: 84px;
  }
  .place {
    flex: 1 1 130px;
    min-width: 110px;
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
  .gone {
    color: var(--red);
    font-size: 12px;
  }
</style>
