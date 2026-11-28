<script>
  import Panel from './Panel.svelte';
  import Tag from './Tag.svelte';
  import { eventStyle, RED } from '../lib/hud.js';

  /** Wing events, newest first: [{ name, event }]. `times` prefixes the log's UTC hh:mm. */
  let { entries, background, times = false, bare = false } = $props();

  let severe = $derived(entries.some(({ event }) => eventStyle(event.kind)[1] === RED));
</script>

{#snippet lines()}
  {#each entries as { name, event } (event.key)}
    {@const [label, color] = eventStyle(event.kind)}
    <div class="entry">
      {#if times && event.at.length >= 16}<span class="time">{event.at.slice(11, 16)}</span>{/if}
      <Tag text={label} {color} />
      <span class="who">{name.toUpperCase()}</span>
      <span class="text">{event.text}</span>
    </div>
  {/each}
{/snippet}

{#if entries.length}
  {#if bare}
    {@render lines()}
  {:else}
    <Panel accent={severe ? 'var(--red)' : 'var(--amber)'} {background}>{@render lines()}</Panel>
  {/if}
{/if}

<style>
  .entry {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 6px;
    font-size: 13px;
  }
  .time {
    color: var(--grey);
    font-size: 12px;
  }
  .text {
    color: var(--amber);
  }
</style>
