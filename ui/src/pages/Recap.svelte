<script>
  import Section from '../hud/Section.svelte';
  import Rich from '../hud/Rich.svelte';
  import { app, logHistory } from '../lib/store.svelte.js';
  import { clock } from '../lib/clock.svelte.js';
  import { folded, since, spent, summed } from '../lib/recap.js';

  /** What you did, from Game.log: this session, or further back in the logs the game keeps. Nothing leaves the PC. */
  const SPANS = [
    ['now', 'THIS SESSION'],
    ['1', 'TODAY'],
    ['7', '7 DAYS'],
    ['all', 'ALL LOGS'],
  ];
  let span = $state('now');
  let past = $state.raw(null);
  function pick(next) {
    span = next;
    if (next !== 'now' && !past) logHistory().then((list) => (past = list));
  }
  let running = $derived(app.view.local.tally);
  let minute = $derived(Math.floor(clock.now / 60_000) * 60_000);
  let sum = $derived.by(() => {
    const all = [...(running?.started ? [running] : []), ...(span === 'now' ? [] : (past ?? []))];
    return summed(span === 'now' || span === 'all' ? all : since(all, +span, new Date(minute)), minute);
  });
  let figures = $derived([
    ['CONTRACTS', sum.completed.length, sum.completed],
    ['FAILED', sum.failed],
    ['SHIPS KILLED', sum.kills.length, sum.kills],
    ['SHIPS LOST', sum.losses.length, sum.losses],
    ['DOWN', sum.downs],
    ['QT JUMPS', sum.jumps],
    ['BLUEPRINTS', sum.blueprints.length, sum.blueprints],
    ['aUEC AT SHOPS', sum.spent],
    ['aUEC FROM SALES', sum.sold],
  ]);
  let lists = $derived(figures.filter(([, , names]) => names?.length));
</script>

{#if running?.started}
  <Section title="RECAP">
    <div class="spans">
      {#each SPANS as [id, label] (id)}<button aria-pressed={span === id} onclick={() => pick(id)}>{label}</button>{/each}
      <span class="dim">{#if span !== 'now' && !past}Reading the logs…{:else}{sum.sessions > 1 ? `${sum.sessions} sessions · ` : ''}{spent(sum.minutes)} in game{/if}</span>
    </div>
    <div class="figures">
      {#each figures as [label, value] (label)}
        <div><b class:none={!value}>{value.toLocaleString('en-US')}</b><span>{label}</span></div>
      {/each}
    </div>
    {#each lists as [label, , names] (label)}
      <p><span class="label">{label}</span> {#each folded(names).slice(0, 12) as [name, times], at (name)}{at ? ', ' : ''}<Rich text={name} />{times > 1 ? ` ×${times}` : ''}{/each}{folded(names).length > 12 ? `, ${folded(names).length - 12} more` : ''}</p>
    {/each}
  </Section>
{/if}

<style>
  .spans {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .spans button {
    font-size: 12px;
  }
  .spans button[aria-pressed='true'] {
    background: var(--orange);
    color: #000;
  }
  .figures {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 26px;
    margin: 6px 0;
  }
  .figures div {
    display: grid;
  }
  .figures b {
    font-size: 24px;
    line-height: 1.1;
    font-weight: 600;
    color: var(--white);
  }
  .figures b.none {
    color: var(--grey);
  }
  .figures span,
  .label {
    color: var(--orange);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  p {
    margin: 2px 0;
    font-size: 13px;
  }
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
</style>
