<script>
  import { tick } from 'svelte';
  import Rich from './Rich.svelte';
  import { plain } from '../lib/markup.js';
  /**
   * Omnisearch box with matches floating under it, over the content below.
   * `items` are `{ id, name, kind?, terms? }`: every typed word must appear in the name or the
   * terms (other fields: category, materials, ores…). Name matches rank first, the very name and
   * those starting with the query on top; a match found through its terms shows which one. `kind` labels the row.
   * `value` is the picked id. With `free`, typing is a filter of its own (`query`): nothing is
   * highlighted until the arrows move, so Enter keeps the text; `onpick` gets picks and the box
   * clears. `onenter` runs on Enter and on every pick (pages replay their results). Arrows move,
   * Enter/Tab pick, Esc closes.
   * `ontype` runs a moment after the typing stops, so results follow it without Enter. Names may carry game markup (lib/markup.js): matched without it, drawn coloured.
   */
  let { items, value = $bindable(''), query = $bindable(''), placeholder = 'Search', limit = 8, free = false, onpick, onenter, ontype } = $props();

  let box;
  let open = $state(false);
  let picked = $state(0);
  const reset = () => ((open = true), (picked = free ? -1 : 0));
  let pause;
  function type() {
    reset();
    clearTimeout(pause);
    if (ontype) pause = setTimeout(ontype, 250);
  }

  // The picked name shows in the box, also when the items arrive after the value (data loads late).
  $effect(() => {
    if (free) return;
    const name = items.find((item) => item.id === value)?.name;
    if (name && !open) query = plain(name);
  });

  // "Nyx 1" finds Nyx I, "mk 2" Mk II.
  const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix'];
  const numbered = (name) => name.replace(/\b[ivx]+\b/g, (word) => ROMAN.indexOf(word) + 1 || word);
  let plainItems = $derived(items.map((item) => plain(item.name).toLowerCase()).map((name, i) => ({ item: items[i], name, counted: numbered(name) })));
  let matches = $derived.by(() => {
    const text = query.trim().toLowerCase();
    const words = text.split(/\s+/).filter(Boolean);
    if (free && !words.length) return [];
    const found = [];
    const starts = (name) => (name === text ? -1 : name.startsWith(text) ? 0 : 1);
    for (const { item, name, counted } of plainItems) {
      if (words.every((word) => name.includes(word) || counted.includes(word))) {
        found.push({ item, rank: Math.min(starts(name), starts(counted)) });
        continue;
      }
      const terms = item.terms ?? [];
      const all = `${name} ${terms.join(' ').toLowerCase()}`;
      if (!words.every((word) => all.includes(word))) continue;
      // The term that brought it in: the first one holding a word the name lacks.
      const missing = words.filter((word) => !name.includes(word));
      const via = terms.find((term) => missing.some((word) => term.toLowerCase().includes(word)));
      found.push({ item, rank: 2, via });
    }
    return found.sort((a, b) => a.rank - b.rank).slice(0, limit);
  });

  function pick({ item }) {
    open = false;
    clearTimeout(pause);
    if (onpick) onpick(item);
    if (free) query = '';
    else {
      value = item.id;
      query = plain(item.name);
      tick().then(() => document.activeElement === box && box.select()); // typing on starts a new search
    }
    onenter?.();
  }

  function keydown(event) {
    if (event.key === 'Enter') clearTimeout(pause);
    if (event.key === 'Enter' && (!open || !matches.length || picked < 0)) {
      open = false;
      return void onenter?.();
    }
    if (event.key === 'Escape') {
      open = false;
      return;
    }
    if (!open || !matches.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      picked = (Math.max(picked, step > 0 ? -1 : 0) + step + matches.length) % matches.length;
    } else if (event.key === 'Enter' || (event.key === 'Tab' && query.trim())) {
      event.preventDefault();
      pick(matches[picked]);
    }
  }
</script>

<div class="search">
  <input
    bind:this={box}
    type="search"
    {placeholder}
    bind:value={query}
    onfocus={(event) => (event.currentTarget.select(), reset())}
    oninput={type}
    onblur={() => (open = false)}
    onkeydown={keydown}
  />
  {#if open && matches.length}
    <div class="matches">
      {#each matches as match, index (match.item.id)}
        <!-- mousedown, not click: it lands before the input's blur closes the list. -->
        <div class="match" class:picked={index === picked} role="option" aria-selected={index === picked} tabindex="-1"
          onmousedown={(event) => (event.preventDefault(), pick(match))}
          onmouseenter={() => (picked = index)}>
          <span class="name"><Rich text={match.item.name} />{#if match.via}<span class="via">· {match.via}</span>{/if}</span>
          {#if match.item.kind}<span class="kind">{match.item.kind}</span>{/if}
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .search {
    position: relative;
    width: 320px;
    max-width: 100%;
    margin-bottom: 4px;
  }
  input {
    width: 100%;
  }
  /* Floats over what's below instead of pushing it down. */
  .matches {
    position: absolute;
    top: 100%;
    left: 0;
    min-width: 100%;
    width: max-content;
    max-width: 520px;
    z-index: 10;
    display: flex;
    flex-direction: column;
    background: #0e0900;
    border: 1px solid rgba(255, 153, 0, 0.6);
    border-top: none;
    border-left: 2px solid var(--amber);
  }
  .match {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 1px 6px;
    cursor: pointer;
    font-size: 14px;
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .via {
    margin-left: 5px;
    color: var(--grey);
  }
  .kind {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .match.picked {
    background: rgba(255, 196, 0, 0.18);
    color: var(--white);
  }
</style>
