<script>
  import Gilly from './Gilly.svelte';
  import OpForm from './OpForm.svelte';
  import OpInfo from './OpInfo.svelte';
  import Section from '../hud/Section.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import Tag from '../hud/Tag.svelte';
  import { clock } from '../lib/clock.svelte.js';
  import { hhmm } from '../lib/hud.js';
  import { nav } from '../lib/nav.svelte.js';
  import { agenda, ANSWERS, colorOf, countdown, seats, STATES } from '../lib/ops.js';
  import { ops } from '../lib/ops.svelte.js';
  import { show } from '../lib/move.js';
  import { remember, remembered, remote } from '../lib/store.svelte.js';

  // OPS: what the org plans to fly, by day. A click opens the plan: briefing, steps, roles and who comes.
  ops.refresh();
  // The book of a run is kept on the PC the game runs on.
  const TABS = [['plan', 'SCHEDULE'], ['gilly', 'GILLY HELPER']];
  const asked = new URLSearchParams(location.search);
  let page = $state(remote ? 'plan' : asked.has('gilly') ? 'gilly' : asked.has('op') ? 'plan' : remembered('opsPage', 'plan'));
  nav('opsPage', () => page, (was) => (show(), (page = was)));
  let strip = $state(0); // the pinned strip's height: the split pins right under it
  const turn = (id) => (show(), remember('opsPage', (page = id)));
  let minute = $derived(Math.floor(clock.now / 60_000) * 60_000);
  let list = $derived(agenda(ops.data.ops, minute));
  let picked = $state(new URLSearchParams(location.search).get('op') ?? '');
  nav('op', () => picked, (was) => (picked = was));
  let open = $derived(ops.data.ops.find((op) => op.id === picked));
  let form = $state(null); // the operation being written: { id? , ... }
  let behind = $state(remembered('opsPast', false));
  $effect(() => remember('opsPast', behind));
  const mine = (op) => op.answers.find((one) => one.id === ops.data.you);
  const wanted = (op) => op.roles.reduce((sum, role) => sum + role.slots, 0);
</script>

{#snippet card(op)}
  {@const { roles, going, maybe } = seats(op)}
  {@const answer = mine(op)}
  <article class="op" style:--c={colorOf(op.kind)}>
    <button class="open" onclick={() => (picked = op.id)} aria-label="Open {op.title}"></button>
    <div class="time"><b>{hhmm(op.starts)}</b><span>{op.state === 'planned' ? countdown(op.starts, minute) : ''}</span></div>
    <div class="what">
      <div class="title">{op.title}</div>
      <div class="line"><Tag text={op.kind} color={colorOf(op.kind)} size={11} />{#if op.state !== 'planned'}<Tag text={STATES[op.state][0]} color={STATES[op.state][1]} size={11} />{/if}{#if op.place}<span>{op.place}</span>{/if}<span class="dim">by {op.authorId === ops.data.you ? 'you' : op.author}</span></div>
      {#if op.roles.length}<div class="line">{#each roles as role (role.name)}<span class:full={!role.left} class="role">{role.name} {role.slots - role.left}/{role.slots}</span>{/each}</div>{/if}
    </div>
    <div class="who"><b>{going.length}{wanted(op) ? `/${wanted(op)}` : ''}</b> going{#if maybe.length}<span class="dim">{maybe.length} maybe</span>{/if}</div>
    {#if op.state === 'planned' || op.state === 'live'}
      <div class="answers">
        {#each Object.entries(ANSWERS) as [id, [text, color]] (id)}
          <button class:on={answer?.answer === id} style:--a={color} aria-pressed={answer?.answer === id} onclick={() => ops.answer(op.id, answer?.answer === id ? null : id, id === 'out' ? null : answer?.role, answer?.note)}>{text}</button>
        {/each}
      </div>
    {/if}
  </article>
{/snippet}

{#if !remote}<div class="pinned subtabs" bind:offsetHeight={strip}><Tabs tabs={TABS} tab={page} size={13} onselect={turn} /></div>{/if}
{#if page === 'gilly'}<div style:--pin="{strip}px"><Gilly /></div>{:else}
<div class="bar">
  {#if ops.data.plans}<button class="main" onclick={() => (form = {})}>+ PLAN AN OPERATION</button>
  {:else}<span class="dim">Commanders and up plan operations. Say below whether you come.</span>{/if}
</div>
{#if ops.error}<p class="error">{ops.error}</p>{/if}
{#each list.days as { day, ops: group } (day)}
  <Section title={day} accent={day === 'NOW' ? 'var(--green)' : 'var(--orange)'}>{#each group as op (op.id)}{@render card(op)}{/each}</Section>
{:else}
  <Section title="SCHEDULE"><p class="dim">Nothing planned.{ops.data.plans ? ' Plan one: when, where, which roles, step by step. Everyone in the org can then sign up.' : ''}</p></Section>
{/each}
{#if list.past.length}
  <Section title="BEHIND US" accent="var(--grey)" open={behind} ontoggle={() => (behind = !behind)}>{#each list.past as op (op.id)}{@render card(op)}{/each}</Section>
{/if}
{/if}

{#if open}<OpInfo op={open} onclose={() => (picked = '')} onedit={(op) => ((picked = ''), (form = op))} />{/if}
{#if form}<OpForm op={form} onclose={() => (form = null)} onsaved={(id) => ((form = null), (picked = id))} />{/if}

<style>
  .bar {
    margin: 4px 0;
  }
  .main {
    background: var(--orange);
    color: #000;
  }
  .op {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 18px;
    padding: 7px 10px;
    margin-bottom: 4px;
    border: 1px solid var(--line);
    border-left: 3px solid var(--c);
  }
  .op:hover {
    background: rgba(255, 153, 0, 0.08);
  }
  /* The whole card opens it; the answers stay above. */
  .open,
  .open:hover:not(:disabled),
  .open:active:not(:disabled) {
    position: absolute;
    inset: 0;
    border: none;
    background: transparent;
  }
  .time {
    display: grid;
    min-width: 108px;
    font-size: 13px;
    color: var(--amber);
  }
  .time b {
    color: var(--white);
    font-size: 22px;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .what {
    flex: 1 1 280px;
    min-width: 0;
    display: grid;
    gap: 2px;
  }
  .title {
    font-size: 18px;
    line-height: 1.15;
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 10px;
    font-size: 13px;
  }
  .role {
    color: var(--amber);
  }
  .full {
    color: var(--green);
  }
  .who {
    display: grid;
    min-width: 80px;
    font-size: 13px;
    color: var(--grey);
  }
  .who b {
    color: var(--white);
    font-size: 18px;
    line-height: 1.1;
  }
  .answers {
    position: relative;
    display: flex;
    gap: 3px;
  }
  .answers .on {
    background: var(--a);
    border-color: var(--a);
    color: #000;
  }
  .dim {
    color: var(--grey);
  }
  .error {
    color: var(--red);
  }
  p {
    margin: 4px;
    font-size: 14px;
  }
</style>
