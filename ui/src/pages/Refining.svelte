<script>
  import { placeText } from '../lib/hud.js';
  import Section from '../hud/Section.svelte';
  import Sure from '../hud/Sure.svelte';
  import { mines, totals } from '../lib/board.js';
  import { board } from '../lib/board.svelte.js';
  import { clock } from '../lib/clock.svelte.js';
  import { goods } from '../lib/goods.svelte.js';
  import { plain } from '../lib/markup.js';
  import { app } from '../lib/store.svelte.js';
  import { remaining, span } from '../lib/timers.js';
  import { timers } from '../lib/timers.svelte.js';

  // Who's in a mining ship, and the refinery jobs members typed in.
  let mining = $derived(goods().mining);
  const own = board.mine;
  const mayClear = (entry) => own(entry) || board.data.manage;
  const count = (n) => +n.toFixed(2);
  let miners = $derived((app.view.wing?.members ?? []).filter((member) => member.connected && mines(member.hud?.model)));
  let jobs = $derived(board.of('job').sort((a, b) => a.ends - b.ends));
  let job = $state({ item: '', qty: null, place: '', time: '' });
  let ms = $derived(span(job.time));
  function refine(event) {
    event.preventDefault();
    if (!job.item.trim() || !job.qty || !ms) return;
    const { item, qty, place } = job;
    board.post({ kind: 'job', item, qty, place: place || null, ends: Date.now() + ms });
    timers.add(`Refinery: ${item.trim()}${place.trim() ? `, ${place.trim()}` : ''}`, ms);
    job = { item: '', qty: null, place: '', time: '' };
  }
</script>

<Section title="MINING AND REFINING">
  {#snippet stats()}{miners.length} out, {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}{/snippet}
  {#each miners as { memberId, displayName, hud, presence } (memberId)}
    <div class="row"><b>{displayName}</b><span>{hud.model}</span><span class="grow dim">{placeText(presence?.place, presence?.placeCode)}</span></div>
  {/each}
  <form onsubmit={refine}>
    <input class="item" list="ores" maxlength="100" placeholder="Ore" aria-label="Ore" bind:value={job.item} />
    <input class="num" type="number" min="0" max="1000000" step="any" placeholder="SCU" aria-label="SCU" bind:value={job.qty} />
    <input class="item" maxlength="100" placeholder="Refinery, e.g. ARC-L1" aria-label="Refinery" bind:value={job.place} />
    <input class="num" placeholder="1h 20m" aria-label="Time left" bind:value={job.time} />
    <button disabled={!job.item.trim() || !job.qty || !ms} title="Also starts a countdown in TOOLS › TIMERS">ADD REFINERY JOB</button>
  </form>
  <datalist id="ores">{#each new Set((mining?.elements ?? []).map((one) => plain((one.refined ?? one.text)?.name ?? '')).filter(Boolean)) as name (name)}<option value={name}></option>{/each}</datalist>
  {#each jobs as one (one.id)}
    <div class="row">
      <span class="left" class:done={one.ends <= clock.now}>{one.ends <= clock.now ? 'READY' : remaining(one.ends, clock.now)}</span>
      <b>{count(one.qty)} SCU {one.item}</b>
      <span>{one.place ?? ''}</span>
      <span class="grow dim">{own(one) ? 'yours' : one.author}</span>
      {#if mayClear(one)}{#if one.ends <= clock.now}<button onclick={() => board.remove(one.id)}>COLLECTED</button>{:else}<Sure title="Take it off the list, for everyone" onsure={() => board.remove(one.id)}>REMOVE</Sure>{/if}{/if}
    </div>
  {:else}
    <p class="dim">No refinery jobs. Type in what your terminal says; the game doesn't tell StarWing.</p>
  {/each}
  {#if jobs.length > 1}
    <p class="sums">
      {#each totals(jobs, 'item') as [ore, scu] (ore)}<span>{ore} <b>{count(scu)}</b></span>{/each}
      <i></i>
      {#each totals(jobs, 'author') as [name, scu] (name)}<span>{name} <b>{count(scu)}</b></span>{/each}
      <span class="dim">SCU</span>
    </p>
  {/if}
</Section>

<style>
  form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
  }
  .num {
    width: 80px;
  }
  .item {
    width: 220px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 12px;
    padding: 3px 4px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    font-size: 14px;
  }
  .left {
    min-width: 70px;
    color: var(--amber);
    font-variant-numeric: tabular-nums;
  }
  .sums {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 14px;
    margin: 6px 4px 0;
    color: var(--grey);
    font-size: 13px;
  }
  .sums b {
    color: var(--white);
  }
  .sums i {
    border-left: 1px solid var(--orange);
  }
  .done {
    color: var(--green);
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .dim {
    color: var(--grey);
  }
  p.dim {
    margin: 4px;
    font-size: 13px;
  }
</style>
