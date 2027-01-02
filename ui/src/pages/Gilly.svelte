<script module>
  // The crew of the next run, before it starts: id -> `{ name, on }`. Kept while other tabs are open.
  let draft = $state({});
  let picked = $state(null);
</script>

<script>
  import Rich from '../hud/Rich.svelte';
  import Search from '../hud/Search.svelte';
  import Section from '../hud/Section.svelte';
  import Sure from '../hud/Sure.svelte';
  import Tag from '../hud/Tag.svelte';
  import { clock } from '../lib/clock.svelte.js';
  import { FEE, divided, even, flying, spareCopies, split, stateOf, turns, weight } from '../lib/gilly.js';
  import { gilly } from '../lib/gilly.svelte.js';
  import { spent } from '../lib/recap.js';
  import { app } from '../lib/store.svelte.js';

  // GILLY HELPER: who flies, what became of every contract, and who gets what (lib/gilly.js).
  const COLORS = { done: 'var(--green)', failed: 'var(--red)', pilot: 'var(--cyan)', gunner: 'var(--amber)', dropped: 'var(--grey)' };
  const ORDER = ['gunner', 'pilot', 'done', 'failed', 'dropped'];
  const money = (sum) => sum.toLocaleString('en-US');

  let run = $derived(gilly.run);
  let view = $derived(app.view);
  // Your own wing, also when you see the whole org: only its apps say what they hold.
  let wing = $derived((view.wing?.members ?? []).filter((one) => view.activeOrg?.wingId && one.wingId === view.activeOrg.wingId));
  let online = $derived(new Set(wing.filter((one) => one.connected).map((one) => one.memberId)));

  // Nobody is in until added by name; the first one in flies until someone else is picked.
  let crew = $derived(run?.crew ?? draft);
  let people = $derived(Object.entries(crew));
  let pilot = $derived(run?.pilot ?? (draft[picked] ? picked : Object.keys(draft)[0]));
  const on = (id) => id === pilot || crew[id].on;
  const flip = (id) => (run ? gilly.toggle(id) : (draft[id].on = !on(id)));
  const lead = (id) => (run ? gilly.fly(id) : (picked = id));
  const remove = (id) => (run ? gilly.remove(id) : delete draft[id]);
  function begin() {
    gilly.start(pilot, Object.fromEntries(people.map(([id, { name }]) => [id, { name, on: on(id) }])));
    draft = {};
    picked = null;
  }

  let others = $derived(wing.filter((one) => !crew[one.memberId]).map((one) => ({ id: one.memberId, name: one.displayName, kind: one.connected ? '' : 'OFFLINE' })));
  let [chosen, query, missed] = $state(['', '', '']);
  function add() {
    const one = others.find((other) => other.id === chosen);
    missed = one ? '' : query.trim();
    if (!one) return;
    if (run) gilly.add(one.id, one.name);
    else draft[one.id] = { name: one.name, on: true };
    chosen = query = '';
  }

  let now = $derived(Math.floor(clock.now / 1000) * 1000);
  let list = $derived(
    Object.values(run?.missions ?? {})
      .map((mission) => ({ mission, state: stateOf(run, mission, run.stopped ?? now), spare: run.stopped ? [] : spareCopies(run, mission, now) }))
      .sort((a, b) => ORDER.indexOf(a.state[1]) - ORDER.indexOf(b.state[1]) || (b.mission.done ?? b.mission.at) - (a.mission.done ?? a.mission.at)),
  );
  let waiting = $derived(run ? turns(run).filter(({ line }) => line.length) : []);
  let sums = $derived(run && split(run));
  let minutes = $derived(run ? ((run.stopped ?? now) - run.started) / 60_000 : 0);
  const name = (id) => run.crew[id]?.name ?? '?';
  const typed = (event, id) => {
    const text = event.currentTarget.value.replace(/[^0-9]/g, '');
    gilly.pay(id, text ? Math.min(Number(text), 1e12) : null);
  };
  // The pilot's book is the one that counts: the money comes in there, and they set the parts.
  let mine = $derived(run?.pilot === view.ownId);
  const weigh = (event, id) => {
    const part = Number(event.currentTarget.value.replace(',', '.'));
    if (event.currentTarget.value.trim() && part >= 0 && part <= 100) gilly.part(id, Math.round(part * 100) / 100);
    event.currentTarget.value = run.crew[id].part ?? 1;
  };
  let sent = $state(false);
  let error = $state('');
  async function share() {
    error = '';
    try {
      await gilly.share();
      sent = true;
      setTimeout(() => (sent = false), 3000);
    } catch (reason) {
      error = String(reason);
    }
  }
</script>

{#if run}
  <div class="pinned"><Section title="SPLIT" accent="var(--amber)" hint="Every mission is split between the pilot and the gunners who were on when it was completed; under each mission it says who gets what of it. Everyone has one part, so it is equal, until the pilot changes the parts: someone with 2 gets twice as much as someone with 1, in every mission of this run. The game's service fee on sending money comes off first, so everyone ends up with the same for the same parts and the pilot doesn't pay it alone: send exactly the amount shown, the game adds the fee. Nothing of this is sent anywhere until the pilot presses SEND TO WING CHAT, which also says how it was split. COUNT IN ALL gives someone who was added late a share of every mission completed so far. Tick a gunner off once you've paid them in the game; if more comes in after that, it says how much is still to pay.">
    {#snippet stats()}{#if sums.open}<span class="warn">{sums.open} WITHOUT AN AMOUNT · </span>{/if}{even(run) ? 'EQUAL SPLIT' : 'SPLIT BY PARTS'}{/snippet}
    <div class="sums">
      <div><span class="label">TOTAL</span><b class="total">{money(sums.total)}</b></div>
      <div><span class="label">FEES {FEE * 100}%</span><b>{money(sums.fee)}</b></div>
      <div><span class="label">aUEC / HOUR</span><b>{minutes >= 5 ? money(Math.round((sums.total / minutes) * 60)) : '--'}</b></div>
      <div><span class="label">COMPLETED</span><b>{sums.done}</b></div>
    </div>
    <div class="shares">
    {#each sums.shares as [id, sum, count] (id)}
      {@const paid = Number(run.crew[id].paid)}
      <div class="share">
        <b>{name(id)}</b><span class="dim">{id === run.pilot ? 'PILOT' : 'GUNNER'} · {count} {count === 1 ? 'MISSION' : 'MISSIONS'}{flying(run).includes(id) ? ` · ${Math.round(weight(run, id) * 100)}%` : ''}</span>
        {#if count < sums.done}<button onclick={() => gilly.count(id, true)}>COUNT IN ALL</button>{/if}
        {#if mine}<label class="framed part"><span>PARTS</span><input inputmode="decimal" aria-label="Parts for {name(id)}" value={run.crew[id].part ?? 1} onchange={(event) => weigh(event, id)} /></label>{/if}
        <b class="sum" class:paid={paid > 0 && paid >= sum && id !== run.pilot}>{money(sum)}</b>
        {#if id === run.pilot}<span class="keeps">KEEPS</span>{:else}<label><input type="checkbox" checked={paid > 0 && paid >= sum} disabled={!sum && !paid} onchange={() => gilly.paid(id, paid > 0 && paid >= sum ? 0 : sum)} /> PAID</label>{/if}
        {#if paid > 0 && paid !== sum && id !== run.pilot}<span class="rest">PAID {money(paid)}, {money(Math.abs(sum - paid))} {sum > paid ? 'TO GO' : 'TOO MUCH'}</span>{/if}
      </div>
    {/each}
    </div>
    {#if mine}
      <div class="row"><button disabled={!sums.done || sent} onclick={share}>{sent ? 'SENT' : 'SEND TO WING CHAT'}</button><label><input type="checkbox" checked={even(run)} disabled={even(run)} onchange={gilly.equal} /> EQUAL SPLIT</label></div>
    {:else}<p class="warn">Your own copy. The amounts come in on {name(run.pilot)}'s PC, who also sets the parts: SEND TO WING CHAT there shows everyone the real split.</p>{/if}
    {#if error}<p class="warn">{error}</p>{/if}
  </Section></div>
{/if}

<Section title="CREW" hint="Add everyone who flies along by name and pick the pilot, who keeps the missions and the money. Gunners fetch contracts, share them, and abandon their own copy once the pilot has it, so their cooldown starts sooner. Everyone needs StarWing running and has to be in your wing. Whoever you add or switch on later shares only in what is completed from then on, and whoever you switch off keeps their share of what was completed before. × is for someone added by mistake: it takes them out of the whole run, as if they had never been in it.">
  {#snippet stats()}{#if run}{run.stopped ? 'ENDED' : 'RUNNING'} {spent(minutes)}{/if}{/snippet}
  {#if !wing.length && !run}
    <p class="dim">You need a wing for this: ask an admin to put you in one.</p>
  {:else}
    <div class="add">
      <Search items={others} bind:value={chosen} bind:query placeholder="Add someone from your wing" onenter={add} />
      {#if missed}<span class="warn">Nobody else in your wing is called "{missed}".</span>{/if}
    </div>
    <div class="crew">
      {#each people as [id, { name: who, paid }] (id)}
        <label class="seat" class:on={on(id)} class:pilot={id === pilot}><input type="checkbox" checked={on(id)} disabled={id === pilot || Boolean(run?.stopped)} onchange={() => flip(id)} /> {who}{#if !online.has(id)}<small>OFFLINE</small>{/if}
          <button type="button" aria-label="{who} flies" aria-pressed={id === pilot} disabled={Boolean(run?.stopped)} onclick={() => lead(id)}>{id === pilot ? 'PILOT' : on(id) ? 'GUNNER' : 'OUT'}</button>
          {#if !run || id !== pilot}<Sure onsure={() => remove(id)} ask={paid > 0 ? `PAID ${money(paid)}, REMOVE?` : 'REMOVE?'} label="Remove {who}" title="Added by mistake: take {who} out of the whole run">×</Sure>{/if}
        </label>
      {/each}
    </div>
    <div class="row">
      <label><input type="checkbox" checked={Boolean(run && !run.stopped)} disabled={!people.length} onchange={() => (!run ? begin() : run.stopped ? gilly.resume() : gilly.stop())} /> {!run ? 'START THE RUN' : run.stopped ? 'GO ON' : 'RUNNING'}</label>
      {#if run?.stopped}<Sure onsure={gilly.forget} ask="FORGET THIS RUN?">NEW RUN</Sure>{/if}
    </div>
  {/if}
</Section>

{#if run}
  {#if !run.stopped && waiting.length}
    <Section title="NEXT UP" hint="Who should fetch each mission next, so nobody waits on a cooldown: whoever hasn't had it in this run, then whoever's copy has been gone longest, with the time since. It goes by what really happened, so taking one out of turn only changes the line. Whoever still holds a copy isn't in it. The game doesn't tell how long a cooldown is.">
      {#each waiting as { title, line } (title)}
        <div class="mission">
          <span class="title"><Rich text={title} /></span>
          <span>{#each line as [id, since], place (id)}<span class:first={!place} class="turn">{name(id)}{since ? ` ${spent((now - since) / 60_000)}` : ''}</span>{/each}</span>
        </div>
      {/each}
    </Section>
  {/if}

  <Section title="MISSIONS" accent="var(--green)" hint="ACQUIRED: a gunner has it, the pilot doesn't yet. ACCEPTED: the pilot has it. DROPPED: nobody has it any more and it wasn't completed. The amount is read off the pilot's balance as a mission ends, on the pilot's own PC only. It is an estimate: several ending at once share what came in, and buying something at that moment blurs it. Type over it to correct it.">
    {#snippet stats()}{list.length} · {sums.done} DONE{/snippet}
    {#each list as { mission, state: [word, kind], spare } (mission.id)}
      <div class="mission" style:--c={COLORS[kind]}>
        <span class="state"><Tag text={word} color={COLORS[kind]} size={12} /></span>
        <span class="title"><Rich text={mission.title} /></span>
        <span class="by">by {name(mission.by)}</span>
        {#if kind === 'done'}
          <label class="framed pay"><span>aUEC</span><input inputmode="numeric" placeholder="AMOUNT" aria-label="Paid for {mission.title}" value={mission.pay == null ? '' : money(mission.pay)} onchange={(event) => typed(event, mission.id)} /></label>
          {@const sharing = new Map(divided(run, mission))}
          <div class="each">
            {#each Object.entries(run.crew) as [id, { name: who }] (id)}
              <label title="Whether {who} shares in this mission"><input type="checkbox" checked={sharing.has(id)} disabled={sharing.size === 1 && sharing.has(id)} onchange={() => gilly.count(id, !sharing.has(id), [mission.id])} /> {who}{#if sharing.has(id) && mission.pay != null}<b>{money(Math.floor(sharing.get(id) + 1e-6))}</b>{/if}</label>
            {/each}
          </div>
        {:else if spare.length}<span class="next">{spare.map(name).join(', ')}: ABANDON YOURS</span>
        {:else if kind === 'gunner' && !run.stopped}<span class="next">SHARE WITH {name(run.pilot)}</span>{/if}
      </div>
    {:else}
      <p class="dim">No missions yet. They show up here as soon as someone in the crew accepts one.</p>
    {/each}
  </Section>
{/if}

<style>
  .crew {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
  }
  .seat {
    padding-right: 0;
  }
  .seat.pilot {
    opacity: 1;
  }
  .seat small {
    margin-left: 6px;
    color: var(--grey);
  }
  /* The plate's right end, slanted like a Hint's in app.css: who flies. */
  .seat :global(button),
  .seat :global(button:hover:not(:disabled)),
  .seat :global(button:active:not(:disabled)) {
    align-self: stretch;
    position: relative;
    isolation: isolate;
    min-width: 72px;
    padding: 0 12px;
    border: none;
    background: transparent;
    color: var(--amber);
    font-size: 13px;
  }
  .seat :global(button)::before {
    content: '';
    position: absolute;
    inset: 1px 1px 1px 0;
    z-index: -1;
    border-left: 1px solid var(--edge);
    background: rgba(255, 153, 0, 0.14);
    transform: skewX(-23.6deg);
  }
  .seat :global(button[aria-label^='Remove']),
  .seat :global(button.asking) {
    min-width: 0;
  }
  .seat :global(button.asking),
  .seat :global(button.asking:hover:not(:disabled)) {
    color: #000;
  }
  .seat :global(button.asking)::before,
  .seat :global(button.asking:hover:not(:disabled))::before {
    background: var(--red);
  }
  .seat:not(.on) :global(button) {
    color: var(--grey);
  }
  .seat.pilot button,
  .seat :global(button:hover:not(:disabled)),
  .seat :global(button:focus-visible) {
    color: #000;
  }
  .seat.pilot button::before,
  .seat :global(button:hover:not(:disabled))::before,
  .seat :global(button:focus-visible)::before {
    background: var(--orange);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
  }
  .mission,
  .share {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 12px;
    min-height: 34px;
    padding: 3px 8px;
    margin-bottom: 3px;
    border: 1px solid var(--line);
    border-left: 3px solid var(--c, var(--amber));
  }
  .state {
    width: 104px;
  }
  .title {
    flex: 1 1 240px;
    min-width: 0;
    font-size: 16px;
  }
  .by,
  .dim {
    color: var(--grey);
    font-size: 13px;
  }
  .next {
    color: var(--c);
    font-size: 14px;
  }
  .pay input {
    width: 110px;
    text-align: right;
  }
  .part input {
    width: 44px;
    text-align: right;
  }
  .each {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 8px;
    flex-basis: 100%;
  }
  .each b {
    margin-left: 8px;
    color: var(--amber);
  }
  .add {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 10px;
    margin-bottom: 4px;
    font-size: 14px;
  }
  .rest {
    flex-basis: 100%;
    color: var(--amber);
    font-size: 13px;
  }
  .rest {
    text-align: right;
  }
  .turn {
    margin-left: 12px;
    color: var(--grey);
    font-size: 14px;
  }
  .turn.first {
    color: var(--green);
    font-size: 16px;
  }
  .sums {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 30px;
    margin-bottom: 8px;
  }
  .sums div {
    display: grid;
  }
  .sums b {
    font-size: 24px;
    line-height: 1.1;
  }
  .sums .total {
    color: var(--green);
  }
  /* Side by side and never more than a part of the window: this stays on top while the missions scroll. */
  .shares {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(480px, 100%), 1fr));
    gap: 0 6px;
    max-height: 34vh;
    overflow-y: auto;
  }
  .sum {
    margin-left: auto;
    font-size: 18px;
    font-variant-numeric: tabular-nums;
  }
  .sum.paid {
    color: var(--green);
  }
  .keeps {
    width: 87px;
    text-align: center;
    color: var(--grey);
    font-size: 13px;
  }
  .warn {
    color: var(--amber);
  }
  p {
    margin: 4px;
    font-size: 14px;
  }
</style>
