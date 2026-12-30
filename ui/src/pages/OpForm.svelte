<script>
  import { untrack } from 'svelte';
  import Modal from '../hud/Modal.svelte';
  import { fromLocal, KINDS, plain, toLocal } from '../lib/ops.js';
  import { ops } from '../lib/ops.svelte.js';

  /** Write an operation, a new one or another version. `op` without `id` is new; its fields fill the form. */
  let { op = {}, onclose, onsaved } = $props();
  // A new one starts at the next full hour, a day from now.
  const start = Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 86_400_000;
  let draft = $state(untrack(() => {
    const { title = '', kind = 'COMBAT', starts = start, minutes = 120, place = '', brief = '', state = 'planned', roles = [], steps = [] } = op;
    return { title, kind, when: toLocal(starts), minutes, place: place ?? '', brief: brief ?? '', state, roles: roles.map((role) => ({ ...role })), steps: steps.map((step) => ({ ...step })) };
  }));
  const LENGTHS = [30, 60, 90, 120, 180, 240, 360];
  const PRESETS = ['Pilot', 'Gunner', 'Assault', 'Medic', 'Miner', 'Hauler', 'Escort'];
  let starts = $derived(fromLocal(draft.when));
  let roles = $derived(draft.roles.filter((role) => role.name.trim()));
  let twice = $derived(new Set(roles.map((role) => role.name.trim())).size !== roles.length);
  let problem = $derived(!draft.title.trim() ? 'Give it a name' : !starts ? 'Say when' : twice ? 'Two roles have the same name' : '');

  function save(event) {
    event.preventDefault();
    if (problem) return;
    onsaved(ops.save({
      ...plain(draft), id: op.id, title: draft.title.trim(), starts, place: draft.place.trim() || null, brief: draft.brief.trim() || null,
      roles: roles.map(({ name, slots }) => ({ name: name.trim(), slots: Math.max(1, Math.min(99, Math.round(slots) || 1)) })),
      steps: draft.steps.filter((step) => step.text.trim()).map(({ text, wingId, done }) => ({ text: text.trim(), wingId: wingId || null, done })),
    }));
  }
  function move(at, by) {
    const [step] = draft.steps.splice(at, 1);
    draft.steps.splice(at + by, 0, step);
  }
</script>

<Modal title={op.id ? 'Change the plan' : 'Plan an operation'} sub="Everyone in the org sees it and can sign up" wide {onclose}>
  <form id="op" onsubmit={save}>
    <div class="fields">
      <!-- svelte-ignore a11y_autofocus -->
      <label class="grow">NAME <input maxlength="80" placeholder="Onyx facility run" autofocus bind:value={draft.title} /></label>
      <label>KIND <select bind:value={draft.kind}>{#each Object.keys(KINDS) as kind (kind)}<option>{kind}</option>{/each}</select></label>
      <label>STARTS, YOUR TIME <input type="datetime-local" bind:value={draft.when} /></label>
      <label>ABOUT <select bind:value={draft.minutes}>{#each LENGTHS as minutes (minutes)}<option value={minutes}>{minutes < 60 ? `${minutes} min` : `${minutes / 60} h`}</option>{/each}{#if !LENGTHS.includes(draft.minutes)}<option value={draft.minutes}>{draft.minutes == null ? 'open end' : `${draft.minutes} min`}</option>{/if}</select></label>
      <label class="grow">MEET AT <input maxlength="100" placeholder="Everus Harbor, hangars" bind:value={draft.place} /></label>
    </div>
    <label class="tall">BRIEFING <textarea rows="4" maxlength="2000" placeholder="What it's about, what to bring, how we talk" bind:value={draft.brief}></textarea></label>
    <div class="columns">
      <section>
        <h3>ROLES</h3>
        {#each draft.roles as role, at (role)}
          <div class="line"><input class="grow" maxlength="40" placeholder="Role" aria-label="Role" bind:value={role.name} />
            <input class="num" type="number" min="1" max="99" aria-label="How many" bind:value={role.slots} />
            <button type="button" aria-label="Take the role out" onclick={() => draft.roles.splice(at, 1)}>×</button></div>
        {/each}
        {#if draft.roles.length < 12}
          <div class="presets">{#each PRESETS.filter((name) => !draft.roles.some((role) => role.name === name)) as name (name)}<button type="button" onclick={() => draft.roles.push({ name, slots: 1 })}>+ {name}</button>{/each}<button type="button" onclick={() => draft.roles.push({ name: '', slots: 1 })}>+ OTHER</button></div>
        {/if}
      </section>
      <section>
        <h3>STEPS</h3>
        {#each draft.steps as step, at (step)}
          <div class="line"><span class="n">{at + 1}</span><input class="grow" maxlength="140" placeholder="What happens" aria-label="Step" bind:value={step.text} />
            <select aria-label="Which wing" value={step.wingId ?? ''} onchange={(event) => (step.wingId = event.currentTarget.value || null)}><option value="">Everyone</option>{#each ops.data.wings as wing (wing.id)}<option value={wing.id}>{wing.name}</option>{/each}</select>
            <button type="button" aria-label="Earlier" disabled={!at} onclick={() => move(at, -1)}>▲</button>
            <button type="button" aria-label="Take the step out" onclick={() => draft.steps.splice(at, 1)}>×</button></div>
        {/each}
        {#if draft.steps.length < 30}<button type="button" onclick={() => draft.steps.push({ text: '', wingId: null, done: false })}>+ STEP</button>{/if}
      </section>
    </div>
  </form>
  {#snippet footer()}
    <span class="problem">{problem}</span>
    <button onclick={onclose}>CANCEL</button>
    <button class="main" form="op" disabled={Boolean(problem)}>{op.id ? 'SAVE' : 'PLAN IT'}</button>
  {/snippet}
</Modal>

<style>
  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  label {
    display: grid;
    gap: 2px;
    color: var(--orange);
    font-size: 12px;
  }
  label input,
  label select,
  textarea {
    font-size: 15px;
  }
  .grow {
    flex: 1 1 220px;
    min-width: 0;
  }
  .tall {
    margin-top: 8px;
  }
  textarea {
    padding: 5px 10px;
    font-family: inherit;
    font-weight: inherit;
    color: var(--white);
    background: var(--field);
    border: 1px solid rgba(255, 153, 0, 0.6);
    resize: vertical;
    user-select: text;
    -webkit-user-select: text;
  }
  .columns {
    display: grid;
    grid-template-columns: minmax(260px, 2fr) minmax(320px, 3fr);
    gap: 4px 24px;
  }
  h3 {
    margin: 10px 0 4px;
    color: var(--orange);
    font-size: 13px;
    font-weight: 600;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-bottom: 4px;
  }
  .line .grow {
    flex: 1 1 60px;
  }
  .line button {
    padding: 3px 7px;
  }
  .num {
    width: 60px;
  }
  .n {
    width: 16px;
    color: var(--amber);
  }
  .presets {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .presets button {
    padding: 0 7px;
    font-size: 12px;
  }
  .problem {
    flex: 1;
    color: var(--amber);
    font-size: 13px;
  }
  .main:not(:disabled) {
    background: var(--orange);
    color: #000;
  }
  @media (max-width: 760px) {
    .columns {
      grid-template-columns: 1fr;
    }
  }
</style>
