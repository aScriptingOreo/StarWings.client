<script>
  import Section from '../hud/Section.svelte';
  import Tag from '../hud/Tag.svelte';
  import Rich from '../hud/Rich.svelte';
  import { SECTIONS, rows, version } from '../lib/patch.js';
  import { plain } from '../lib/markup.js';
  import { endless } from '../lib/reveal.svelte.js';

  /** What the last patch changed in the game files (`changes`: changes.json). */
  let { changes } = $props();
  const COLORS = { NEW: 'var(--green)', GONE: 'var(--red)', CHANGED: 'var(--amber)' };
  let sections = $derived(Object.keys(SECTIONS).filter((id) => changes.sections[id]));
  let picked = $state('');
  let section = $derived(sections.includes(picked) ? picked : sections[0]);
  let query = $state('');
  let all = $derived(section ? rows(changes.sections[section]) : []);
  let found = $derived.by(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((row) => words.every((word) => `${plain(row.name)} ${row.kind} ${row.changes.map((one) => one.field).join(' ')}`.toLowerCase().includes(word)));
  });
  const PAGE = 60;
  let limit = $state(PAGE);
  $effect(() => {
    section, query;
    limit = PAGE;
  });
</script>

<div class="pinned"><Section title="PATCH {version(changes.from)} TO {version(changes.to)}">
  <div class="filters">
    {#each sections as id (id)}
      <button aria-pressed={id === section} onclick={() => (picked = id)}>{SECTIONS[id]} ({rows(changes.sections[id]).length})</button>
    {/each}
    <input bind:value={query} placeholder="Name, new, gone, or a stat" />
    <span class="count">{found.length} of {all.length}</span>
  </div>
  <p class="dim">Compared from the game files of both builds. What the servers decide (mission pay, prices) isn't in them.</p>
</Section></div>

{#each found.slice(0, limit) as row, at (at)}
  <div class="row">
    <span><Tag text={row.kind} color={COLORS[row.kind]} size={10} /></span>
    <span class="name"><Rich text={row.name} />{#if row.times > 1} <span class="dim">× {row.times}</span>{/if}</span>
    <span class="what">
      {#each row.changes as one (one.field)}
        <span class="change">
          <span class="label">{one.field.toUpperCase()}</span>
          {#if one.more}
            {#if one.more.length}<span class="more">+ {one.more.map(plain).join(', ')}</span>{/if}
            {#if one.less.length}<span class="less">− {one.less.map(plain).join(', ')}</span>{/if}
          {:else}
            <span class="dim">{one.from}</span> → <span class="now">{one.to}</span>
          {/if}
        </span>
      {/each}
    </span>
  </div>
{:else}
  <p class="dim">{all.length ? 'No match.' : 'The files we read say nothing changed.'}</p>
{/each}
{#if found.length > limit}<div class="end" use:endless={() => (limit += PAGE)}></div>{/if}

<style>
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
  }
  .filters button[aria-pressed='true'] {
    background: var(--orange);
    color: #000;
  }
  .count {
    margin-left: auto;
    color: var(--grey);
    font-size: 13px;
  }
  .row {
    display: grid;
    grid-template-columns: 74px minmax(200px, 1fr) 2fr;
    align-items: baseline;
    gap: 0 10px;
    padding: 3px 6px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    font-size: 14px;
  }
  .what {
    display: flex;
    flex-wrap: wrap;
    gap: 0 16px;
  }
  .label {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .now {
    color: var(--amber);
  }
  .more {
    color: var(--green);
  }
  .less {
    color: var(--red);
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
  .end {
    height: 1px;
  }
</style>
