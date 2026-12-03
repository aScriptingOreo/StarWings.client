<script>
  import { brief, shown, versus } from '../lib/loadout.js';
  import { buyAt, loadShops, shops } from '../lib/shops.svelte.js';

  /**
   * A module picker for BUILD: like a select, but hovering (or arrowing to) a module shows how it compares
   * with the one fitted. `options` are `[id, part]`; '' = empty. Typing filters the list. Mass change (BUILD's
   * "all" pickers): `fitted` is what the hover card compares with, `placeholder` names a mixed value, and
   * `note(id)` replaces a row's stat line.
   */
  let { options, value, onpick, fitted: given = undefined, placeholder = '— empty —', note = null } = $props();

  let open = $state(false);
  let filter = $state('');
  let at = $state(-1); // highlighted row
  let button = $state();
  let place = $state({ left: 0, top: 0, width: 0, flip: false, up: false });

  const label = (part) => `${part.text.name}${part.size ? ` · S${part.size}` : ''}${part.grade ? ` ${part.grade}` : ''}${part.cls ? ` ${part.cls}` : ''}`;
  let fitted = $derived(given !== undefined ? given : (options.find(([id]) => id === value)?.[1] ?? null));
  let rows = $derived([['', null], ...options].filter(([, part]) => !filter.trim() || (part && label(part).toLowerCase().includes(filter.trim().toLowerCase()))));
  let hovered = $derived(rows[at]?.[1] ?? null);
  let compare = $derived(hovered && rows[at][0] !== value ? versus(fitted, hovered) : []);
  // Where the hovered module sells (FINDER's shops), or that it doesn't.
  let sold = $derived(hovered ? buyAt(hovered) : null);
  const SOLD = 4;

  function show() {
    const box = button.getBoundingClientRect();
    // The list is fixed (the slide scrolls and would clip it): below the button, or above when there's no room; the card goes right, or left near the edge.
    place = { left: box.left, top: box.bottom, bottom: innerHeight - box.top, width: box.width, flip: box.right + 300 > innerWidth, up: box.bottom + 340 > innerHeight };
    filter = '';
    loadShops();
    at = rows.findIndex(([id]) => id === value);
    open = true;
  }
  const pick = (id) => ((open = false), id !== value && onpick(id));

  function keydown(event) {
    if (event.key === 'Escape') ((open = false), button?.focus());
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      at = (Math.max(at, 0) + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length;
      document.getElementById(`pick-${at}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && rows[at]) pick(rows[at][0]);
  }
  // The menu lives on <body>: BUILD's container query (layout containment) and the slide's scrolling would
  // otherwise move or clip a fixed box.
  const portal = (node) => {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  };
  let menu = $state();
  // `autofocus` is ignored once the node has moved to <body>.
  const focus = (node) => void queueMicrotask(() => node.focus());
  const better = (row) => {
    if (row.now == null || row.then == null || !row.better || Math.abs(row.now - row.then) < 1e-6) return '';
    return (row.then > row.now) === (row.better === 'high') ? 'good' : 'bad';
  };
</script>

<svelte:window onresize={() => (open = false)} />
<svelte:document onscrollcapture={(event) => open && !menu?.contains(event.target) && (open = false)} />

<button class="current" bind:this={button} onclick={() => (open ? (open = false) : show())} aria-haspopup="listbox" aria-expanded={open}>
  <span>{value && fitted ? label(fitted) : value === '' ? '— empty —' : placeholder}</span><i>▾</i>
</button>

{#if open}
  <div use:portal>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="backdrop" onmousedown={() => (open = false)}></div>
  <div bind:this={menu} class="menu" class:up={place.up} style:left="{place.left}px" style:top={place.up ? null : `${place.top}px`} style:bottom={place.up ? `${place.bottom}px` : null} style:min-width="{place.width}px">
    <input bind:value={filter} placeholder="Filter…" use:focus onkeydown={keydown} oninput={() => (at = 0)} />
    <div class="list" role="listbox">
      {#each rows as [id, part], index (id)}
        <button id="pick-{index}" class="row" class:on={id === value} class:at={index === at} role="option" aria-selected={id === value}
          onmouseenter={() => (at = index)} onclick={() => pick(id)}>
          <span class="name">{part ? label(part) : '— empty —'}</span>
          <span class="brief">{note ? note(id) : brief(part)}</span>
        </button>
      {/each}
    </div>
    {#if hovered && rows[at][0] !== value}
      <div class="card" class:flip={place.flip}>
        <div class="head"><span>{fitted ? fitted.text.name : 'Empty'}</span><span>→</span><span class="then">{hovered.text.name}</span></div>
        <table>
          <tbody>
            {#each compare as row (row.label)}
              <tr>
                <td class="label">{row.label}</td>
                <td>{shown(row.now)}</td>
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
      </div>
    {/if}
  </div>
  </div>
{/if}

<style>
  .current {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
    padding: 2px 6px;
    border: 1px solid var(--line);
    background: rgba(0, 0, 0, 0.5);
    color: var(--white);
    text-align: left;
    font-size: 13px;
  }
  .current span {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .current i {
    font-style: normal;
    color: var(--orange);
  }
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
  }
  .menu {
    position: fixed;
    z-index: 41;
    display: flex;
    flex-direction: column;
    max-width: 460px;
    background: #0b0b0b;
    border: 1px solid var(--orange);
  }
  .menu.up {
    flex-direction: column-reverse;
  }
  .menu input {
    margin: 4px;
  }
  .list {
    max-height: 300px;
    overflow-y: auto;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 12px;
    width: 100%;
    padding: 2px 8px;
    border: none;
    border-left: 2px solid transparent;
    background: transparent;
    text-align: left;
    font-size: 13px;
  }
  .row.at {
    background: rgba(255, 153, 0, 0.14);
    border-left-color: var(--orange);
  }
  .row.on .name {
    color: var(--cyan);
  }
  .name {
    color: var(--white);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .brief {
    color: var(--grey);
    font-size: 11px;
    white-space: nowrap;
  }
  .card {
    position: absolute;
    top: -1px;
    left: calc(100% + 4px);
    width: 290px;
    padding: 6px 8px;
    background: #0b0b0b;
    border: 1px solid var(--cyan);
    border-left-width: 3px;
  }
  .card.flip {
    left: auto;
    right: calc(100% + 4px);
  }
  .menu.up .card {
    top: auto;
    bottom: -1px;
  }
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
