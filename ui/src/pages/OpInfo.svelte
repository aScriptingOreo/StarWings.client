<script>
  import Modal from '../hud/Modal.svelte';
  import Tag from '../hud/Tag.svelte';
  import { clock } from '../lib/clock.svelte.js';
  import { hhmm } from '../lib/hud.js';
  import { again, ANSWERS, colorOf, countdown, day, seats, STATES } from '../lib/ops.js';
  import { ops } from '../lib/ops.svelte.js';

  /** One operation: the plan, who flies what, your answer, and for its planners the controls. */
  let { op, onclose, onedit } = $props();
  let you = $derived(ops.data.you);
  let mayEdit = $derived(ops.mayEdit(op));
  let crew = $derived(seats(op));
  let me = $derived(op.answers.find((one) => one.id === you));
  let running = $derived(op.state === 'planned' || op.state === 'live');
  let wingOf = $derived(new Map(ops.data.wings.map((wing) => [wing.id, wing])));
  let deleting = $state(false);
  const answer = (id, role = null) => ops.answer(op.id, id, role, me?.note ?? null);
  const turn = (state) => ops.save({ ...op, state });
  const tick = (at) => ops.save({ ...op, steps: op.steps.map((step, index) => (index === at ? { ...step, done: !step.done } : step)) });
  const length = (minutes) => (minutes % 60 ? `${minutes >= 60 ? `${Math.floor(minutes / 60)}h ` : ''}${minutes % 60}m` : `${minutes / 60}h`);
</script>

{#snippet person(one)}<span class="person" class:maybe={one.answer === 'maybe'} class:you={one.id === you} title={one.answer === 'maybe' ? 'Maybe' : ''}>{one.id === you ? 'You' : one.name}{one.answer === 'maybe' ? '?' : ''}{#if one.note}<small>{one.note}</small>{/if}</span>{/snippet}

<Modal title={op.title} color={colorOf(op.kind)} wide {onclose}
  sub="{day(op.starts, clock.now)} {hhmm(op.starts)}, {countdown(op.starts, clock.now)}{op.minutes ? ` · about ${length(op.minutes)}` : ''}{op.place ? ` · ${op.place}` : ''} · planned by {op.authorId === you ? 'you' : op.author}">
  <p class="tags"><Tag text={op.kind} color={colorOf(op.kind)} size={12} /><Tag text={STATES[op.state][0]} color={STATES[op.state][1]} size={12} /></p>
  <div class="columns">
    <section>
      {#if op.brief}<h3>BRIEFING</h3><p class="brief">{op.brief}</p>{/if}
      <h3>STEPS{#if op.steps.length}<span class="dim"> {op.steps.filter((step) => step.done).length} of {op.steps.length} done</span>{/if}</h3>
      {#each op.steps as step, at (at)}
        {@const wing = wingOf.get(step.wingId)}
        <label class="step bare" class:done={step.done}>
          <input type="checkbox" checked={step.done} disabled={!mayEdit || !running} onchange={() => tick(at)} />
          <span class="n">{at + 1}</span><span class="text">{step.text}</span>
          {#if wing}<span class="wing" style:color={wing.color ?? 'var(--orange)'}>{wing.name.toUpperCase()}</span>{/if}
        </label>
      {:else}<p class="dim">No steps written down.</p>{/each}
    </section>
    <section>
      <h3>CREW<span class="dim"> {crew.going.length} going{crew.maybe.length ? `, ${crew.maybe.length} maybe` : ''}</span></h3>
      {#each crew.roles as role (role.name)}
        <div class="role">
          <b class:full={!role.left}>{role.name} {role.people.length}/{role.slots}</b>
          <span class="people">{#each role.people as one (one.id)}{@render person(one)}{/each}</span>
          {#if running}
            {#if me?.role === role.name}<button onclick={() => answer(me.answer)}>LEAVE</button>
            {:else if role.left}<button onclick={() => answer(me?.answer === 'maybe' ? 'maybe' : 'going', role.name)}>TAKE IT</button>{/if}
          {/if}
        </div>
      {/each}
      {#if crew.free.length || !op.roles.length}
        <div class="role"><b>{op.roles.length ? 'Any role' : 'Going'}</b><span class="people">{#each crew.free as one (one.id)}{@render person(one)}{:else}<span class="dim">nobody yet</span>{/each}</span></div>
      {/if}
      {#if crew.maybe.some((one) => !one.role)}<div class="role"><b>Maybe</b><span class="people">{#each crew.maybe.filter((one) => !one.role) as one (one.id)}{@render person(one)}{/each}</span></div>{/if}
      {#if crew.out.length}<div class="role dim"><b>Can't</b><span class="people">{#each crew.out as one (one.id)}{@render person(one)}{/each}</span></div>{/if}
      {#if running}
        <div class="mine">
          <span class="label">YOU</span>
          {#each Object.entries(ANSWERS) as [id, [text, color]] (id)}
            <button class:on={me?.answer === id} style:--a={color} aria-pressed={me?.answer === id} onclick={() => answer(me?.answer === id ? null : id, id === 'out' ? null : me?.role)}>{text}</button>
          {/each}
          {#if me}<input maxlength="100" placeholder="Note, e.g. 10 minutes late" aria-label="Your note" value={me.note ?? ''} onchange={(event) => ops.answer(op.id, me.answer, me.role, event.currentTarget.value.trim() || null)} />{/if}
        </div>
      {/if}
    </section>
  </div>
  {#if ops.error}<p class="error">{ops.error}</p>{/if}
  {#snippet footer()}
    {#if mayEdit}
      {#if deleting}<span class="error">Gone for everyone.</span><button onclick={() => (onclose(), ops.remove(op.id))}>REALLY DELETE</button><button onclick={() => (deleting = false)}>KEEP IT</button>
      {:else}<button onclick={() => (deleting = true)}>DELETE</button>{/if}
    {/if}
    {#if ops.data.plans}<button title="A copy one week later, to change and save" onclick={() => onedit(again(op, clock.now))}>AGAIN NEXT WEEK</button>{/if}
    {#if mayEdit}
      {#if op.state === 'planned'}<button onclick={() => turn('cancelled')}>CANCEL IT</button>{/if}
      <button onclick={() => onedit(op)}>EDIT</button>
      {#if op.state === 'planned'}<button class="main" onclick={() => turn('live')}>START</button>
      {:else if op.state === 'live'}<button class="main" onclick={() => turn('done')}>DONE</button>
      {:else}<button onclick={() => turn('planned')}>REOPEN</button>{/if}
    {/if}
  {/snippet}
</Modal>

<style>
  .tags {
    display: flex;
    gap: 4px;
  }
  .columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr));
    gap: 4px 26px;
  }
  h3 .dim {
    margin-left: 6px;
  }
  h3 {
    margin: 8px 0 4px;
    color: var(--orange);
    font-size: 13px;
    font-weight: 600;
  }
  p {
    margin: 0;
  }
  .brief {
    white-space: pre-wrap;
    user-select: text;
    -webkit-user-select: text;
  }
  .step {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 3px 0;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
  }
  .step .text {
    flex: 1;
  }
  .step.done .text {
    color: var(--grey);
    text-decoration: line-through;
  }
  .n {
    color: var(--amber);
  }
  .wing {
    font-size: 12px;
  }
  .role {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 28px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
  }
  .role b {
    min-width: 110px;
    color: var(--amber);
    font-weight: 600;
  }
  .role b.full {
    color: var(--green);
  }
  .role button {
    padding: 0 8px;
    font-size: 12px;
  }
  .people {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 0 12px;
  }
  .maybe {
    color: var(--amber);
  }
  .you {
    color: var(--green);
  }
  small {
    margin-left: 5px;
    color: var(--grey);
  }
  .mine {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    margin-top: 10px;
  }
  .mine .label {
    margin-right: 4px;
    color: var(--orange);
    font-size: 12px;
  }
  .mine .on {
    background: var(--a);
    border-color: var(--a);
    color: #000;
  }
  .mine input {
    flex: 1 1 160px;
  }
  .dim {
    color: var(--grey);
  }
  .error {
    color: var(--red);
  }
  .main {
    background: var(--orange);
    color: #000;
  }
</style>
