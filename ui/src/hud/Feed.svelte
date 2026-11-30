<script>
  import Panel from './Panel.svelte';
  import Tag from './Tag.svelte';
  import { eventStyle, RED } from '../lib/hud.js';
  import { logIn, fresh } from '../lib/fx.js';
  import Rich from './Rich.svelte';

  /** Wing events, newest first: [{ name, event }]. `times` prefixes the local hh:mm (events carry UTC). */
  let { entries, background, times = false, bare = false } = $props();

  const clock = (at) => {
    const date = new Date(at);
    return isNaN(date) ? null : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  };

  let severe = $derived(entries.some(({ event }) => eventStyle(event.kind)[1] === RED));
</script>

{#snippet lines()}
  {#each entries as { name, event } (event.key)}
    {@const [label, color] = eventStyle(event.kind)}
    <!-- Local transition: only lines that arrive while the feed is on screen print in. -->
    <div class="entry" in:logIn={{ severe: color === RED && fresh(event) }}>
      {#if times && clock(event.at)}<span class="time">{clock(event.at)}</span>{/if}
      <Tag text={label} {color} />
      <span class="who">{name.toUpperCase()}</span>
      <span class="text"><Rich text={event.text} /></span>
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
