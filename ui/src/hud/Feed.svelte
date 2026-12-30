<script>
  import Panel from './Panel.svelte';
  import Tag from './Tag.svelte';
  import { eventStyle, hhmm, RED } from '../lib/hud.js';
  import { logIn, fresh } from '../lib/fx.js';
  import Rich from './Rich.svelte';

  /** Wing events, newest first: [{ names, event }], by `feedLine`. `short`: one line each, cut with "…". */
  let { entries, background, bare = false, short = false } = $props();

  let severe = $derived(entries.some(({ event }) => eventStyle(event.kind)[1] === RED));
</script>

{#snippet lines()}
  {#each entries as { names, event } (event.key)}
    {@const [label, color] = eventStyle(event.kind)}
    <!-- Local transition: only lines that arrive while the feed is on screen print in. -->
    <div class="entry" class:short in:logIn={{ severe: color === RED && fresh(event) }}>
      {#if hhmm(event.at)}<span class="stamp">{hhmm(event.at)}</span>{/if}
      <Tag text={label} {color} />
      <span class="who" title={names.join(', ')}>{names[0].toUpperCase()}{names.length > 1 ? ` +${names.length - 1}` : ''}</span>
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
  .text {
    color: var(--amber);
  }
  .short {
    flex-wrap: nowrap;
    white-space: nowrap;
  }
  .short > :global(*) {
    flex: none;
  }
  .short > .who,
  .short > .text {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .short > .who {
    max-width: 90px;
  }
  .short > .text {
    flex: 0 1 auto;
    min-width: 0;
  }
</style>
