<script>
  import { untrack } from 'svelte';
  import Rich from '../hud/Rich.svelte';
  import Search from '../hud/Search.svelte';
  import Section from '../hud/Section.svelte';
  import Tag from '../hud/Tag.svelte';
  import { hauls, mines, supply, totals } from '../lib/board.js';
  import { board } from '../lib/board.svelte.js';
  import { clock } from '../lib/clock.svelte.js';
  import { craft, needs, totals as materials } from '../lib/crafting.js';
  import { plain } from '../lib/markup.js';
  import { orgMarks, syncMarks } from '../lib/marks.svelte.js';
  import { jump, openBlueprint, openMission, missionPack, missionsFor } from '../lib/missions.svelte.js';
  import { queue } from '../lib/queue.svelte.js';
  import { app, gameData, remember, remembered } from '../lib/store.svelte.js';
  import { remaining, span } from '../lib/timers.js';
  import { timers } from '../lib/timers.svelte.js';

  // OPS: what the org is making, missing, refining and hauling. Everything but the hauls is typed in by members
  // (lib/board.svelte.js); hauls read the contracts wingmates already share.
  board.refresh();
  syncMarks();
  let crafting = $state.raw(null);
  let mining = $state.raw(null);
  $effect(() => {
    app.view.dataVersion;
    gameData('crafting').then((data) => (crafting = data)).catch((error) => console.error('game_data', error));
    gameData('mining').then((data) => (mining = data)).catch((error) => console.error('game_data', error));
  });
  let shut = $state(remembered('opsFolded', {}));
  $effect(() => remember('opsFolded', shut));
  const fold = (id) => (shut[id] = !shut[id]);

  let you = $derived(board.data.you);
  const own = (entry) => entry.authorId === you;
  const mayClear = (entry) => own(entry) || board.data.manage;
  const count = (n) => +n.toFixed(2);

  // Requests: a blueprint, how many, and who's asked (anyone, or one member who owns it).
  let recipes = $derived(new Map((crafting?.blueprints ?? []).map((one) => [one.id, one])));
  let items = $derived([...recipes.values()].map(({ id, text, category }) => ({ id, name: text.name, terms: [category] })));
  const nameOf = (id) => recipes.get(id)?.text.name ?? id;
  let ask = $state({ item: '', qty: 1, targetId: '', note: '' });
  $effect(() => {
    if (!jump.request) return;
    ask.item = jump.request;
    ask.targetId = '';
    untrack(() => (shut.requests = false));
    jump.request = null;
  });
  let makers = $derived((orgMarks().held[ask.item] ?? []).filter((one) => one.how === 'owned' && !one.you));
  $effect(() => {
    if (ask.targetId && !makers.some((one) => one.id === ask.targetId)) ask.targetId = '';
  });
  async function request(event) {
    event.preventDefault();
    if (!ask.item) return;
    if (await board.post({ kind: 'request', item: ask.item, qty: ask.qty || 1, note: ask.note || null, targetId: ask.targetId || null })) ask = { item: '', qty: 1, targetId: '', note: '' };
  }
  const ORDER = { open: 0, taken: 1, declined: 2, done: 3 };
  let requests = $derived(board.of('request').sort((a, b) => (b.targetId === you) - (a.targetId === you) || ORDER[a.state] - ORDER[b.state]));
  const STATE = {
    open: (one) => ['var(--amber)', one.targetId === you ? 'WAITING FOR YOU' : one.target ? `WAITING FOR ${one.target}` : 'OPEN TO ANYONE'],
    taken: (one) => ['var(--cyan)', one.takerId === you ? 'YOU ARE ON IT' : `${one.taker ?? 'SOMEONE'} IS ON IT`],
    declined: () => ['var(--red)', 'DECLINED'],
    done: (one) => ['var(--green)', `DELIVERED${one.taker ? ` BY ${one.taker}` : ''}`],
  };

  // Supply: typed needs and stock, plus what the open requests take.
  let fromRequests = $derived(
    needs(
      requests
        .filter((one) => (one.state === 'open' || one.state === 'taken') && recipes.has(one.item))
        .map((one) => ({ count: one.qty, materials: craft(recipes.get(one.item).cost, {}).materials.map((part) => ({ ...part, quality: part.minQuality })) })),
    ).map(({ text, quantity, quality }) => ({ id: `r:${text.name}`, item: text.name, qty: quantity, quality, author: 'requests', auto: true })),
  );
  let rows = $derived(supply([...board.of('need'), ...board.of('stock')], fromRequests));
  /** Material name -> SCU or pieces, from the recipes; free text has no unit. */
  let units = $derived.by(() => {
    const out = new Map();
    for (const { cost } of recipes.values()) for (const { kind, text } of materials(everything(cost))) out.set(text.name.toLowerCase(), { name: text.name, unit: kind === 'resource' ? ' SCU' : '×' });
    return out;
  });
  /** Every material a recipe can take, whichever options are picked. */
  function everything(cost) {
    if (cost.options) return cost.options.flatMap(everything);
    return [{ kind: cost.kind, text: cost.text, quantity: 0 }];
  }
  const unit = (item) => units.get(item.toLowerCase())?.unit ?? '';
  let line = $state({ kind: 'stock', item: '', qty: null, quality: null });
  async function report(event) {
    event.preventDefault();
    if (!line.item.trim() || line.qty == null) return;
    if (await board.post({ kind: line.kind, item: line.item, qty: line.qty, quality: line.quality })) line = { ...line, item: '', qty: null, quality: null };
  }
  let list = $derived(queue.needs.filter((one) => !one.got));
  const postList = () => board.post(...list.slice(0, 50).map(({ text, quantity, quality }) => ({ kind: 'need', item: text.name, qty: +quantity.toFixed(3), quality: quality || null })));

  // Mining: who's in a mining ship, and the refinery jobs members typed in.
  let miners = $derived((app.view.wing?.members ?? []).filter((member) => member.connected && mines(member.hud?.model)));
  let jobs = $derived(board.of('job').sort((a, b) => a.ends - b.ends));
  let job = $state({ item: '', qty: null, place: '', time: '' });
  let ms = $derived(span(job.time));
  async function refine(event) {
    event.preventDefault();
    if (!job.item.trim() || !job.qty || !ms) return;
    const { item, qty, place } = job;
    if (!(await board.post({ kind: 'job', item, qty, place: place || null, ends: Date.now() + ms }))) return;
    timers.add(`Refinery: ${item.trim()}${place.trim() ? `, ${place.trim()}` : ''}`, ms);
    job = { item: '', qty: null, place: '', time: '' };
  }

  // Hauls: everyone's cargo contracts by where they go.
  let stops = $derived(hauls(app.view.wing?.members ?? []));
  const shipOf = (member) => member.hud?.model ?? (member.connected ? 'on foot' : 'offline');
  /** Nobody else at the same place: an escort would have to come to them. */
  const alone = (member) => !(app.view.wing?.members ?? []).some((other) => other !== member && other.connected && other.presence?.placeCode && other.presence.placeCode === member.presence?.placeCode);
  const found = (title) => missionPack() && missionsFor(missionPack(), title)[0];
</script>

{#if board.error}<p class="error">{board.error}</p>{/if}

<Section title="CRAFT REQUESTS" open={!shut.requests} ontoggle={() => fold('requests')}>
  {#snippet stats()}{requests.filter((one) => one.state !== 'done').length} open{/snippet}
  <form onsubmit={request}>
    <div class="pick"><Search {items} bind:value={ask.item} placeholder="Blueprint you want crafted" /></div>
    <input class="num" type="number" min="1" max="999" aria-label="How many" bind:value={ask.qty} />
    <select bind:value={ask.targetId} aria-label="Who to ask">
      <option value="">Anyone in the org</option>
      {#each makers as { id, name } (id)}<option value={id}>{name} (owns it)</option>{/each}
    </select>
    <input class="note" maxlength="140" placeholder="Note: quality, where to meet…" bind:value={ask.note} />
    <button disabled={!ask.item}>REQUEST</button>
  </form>
  {#each requests as one (one.id)}
    {@const [color, says] = STATE[one.state](one)}
    <div class="row" class:faded={one.state === 'done'}>
      <button class="name" title="Open in CRAFTING" onclick={() => openBlueprint(one.item)}>{#if one.qty > 1}{one.qty}×&nbsp;{/if}<Rich text={nameOf(one.item)} /></button>
      <span>for {own(one) ? 'you' : one.author}</span>
      <span class="grow dim">{one.note ?? ''}</span>
      <Tag text={says} {color} size={11} />
      {#if one.state === 'open' && !own(one) && (!one.targetId || one.targetId === you)}<button onclick={() => board.move(one.id, 'take')}>{one.targetId ? 'ACCEPT' : 'TAKE IT'}</button>{/if}
      {#if (one.state === 'open' && one.targetId === you) || (one.state === 'taken' && one.takerId === you)}<button onclick={() => board.move(one.id, 'drop')}>{one.targetId === you ? 'DECLINE' : 'LET GO'}</button>{/if}
      {#if one.state === 'taken' && (one.takerId === you || own(one))}<button onclick={() => board.move(one.id, 'done')}>DELIVERED</button>{/if}
      {#if mayClear(one)}<button class="x" aria-label="Remove" title="Take it off the board" onclick={() => board.remove(one.id)}>×</button>{/if}
    </div>
  {:else}
    <p class="dim">No requests. DATABASE › BLUEPRINTS shows who owns what, with a REQUEST button.</p>
  {/each}
</Section>

<Section title="SUPPLY" open={!shut.supply} ontoggle={() => fold('supply')}>
  {#snippet stats()}{rows.filter((row) => row.short).length} short{/snippet}
  <form onsubmit={report}>
    <select bind:value={line.kind} aria-label="Have or need"><option value="stock">I have</option><option value="need">I need</option></select>
    <input class="num" type="number" min="0" max="1000000" step="any" placeholder="Amount" aria-label="Amount" bind:value={line.qty} />
    <input class="item" list="materials" maxlength="100" placeholder="Material or anything else" aria-label="What" bind:value={line.item} />
    <input class="num" type="number" min="0" max="1000" placeholder="Quality" aria-label="Quality, 0 to 1000" bind:value={line.quality} />
    <button disabled={!line.item.trim() || line.qty == null}>POST</button>
    {#if list.length}<button type="button" title="Everything unticked on your list in CRAFTING" onclick={postList}>I NEED MY SHOPPING LIST ({list.length})</button>{/if}
  </form>
  <datalist id="materials">{#each units.values() as { name } (name)}<option value={name}></option>{/each}</datalist>
  {#if rows.length}
    <table>
      <thead><tr><th>MATERIAL</th><th>NEED</th><th>HAVE</th><th>SHORT</th><th>NEEDED BY</th><th>HELD BY</th></tr></thead>
      <tbody>
        {#each rows as row (row.item.toLowerCase())}
          <tr>
            <td>{row.item}</td>
            <td>{row.need ? `${count(row.need)}${unit(row.item)}` : '–'}{#if row.quality > 1}<span class="dim">&nbsp;q{row.quality}+</span>{/if}</td>
            <td>{row.have ? `${count(row.have)}${unit(row.item)}` : '–'}</td>
            <td class:short={row.short} class:met={row.need && !row.short}>{row.short ? `${count(row.short)}${unit(row.item)}` : row.need ? 'covered' : '–'}</td>
            <td>
              {#each row.needs as one (one.id)}
                <span class="who">{one.auto ? 'craft requests' : own(one) ? 'you' : one.author} {count(one.qty)}
                  {#if one.state === 'taken'}<i>{one.takerId === you ? 'you bring it' : `${one.taker} brings it`}</i>{/if}
                  {#if !one.auto && one.state === 'open' && !own(one)}<button onclick={() => board.move(one.id, 'take')}>I'LL BRING IT</button>{/if}
                  {#if one.state === 'taken' && one.takerId === you}<button onclick={() => board.move(one.id, 'drop')}>LET GO</button>{/if}
                  {#if one.state === 'taken' && (own(one) || one.takerId === you)}<button onclick={() => board.move(one.id, 'done')}>DELIVERED</button>{/if}
                  {#if !one.auto && mayClear(one)}<button class="x" aria-label="Remove" onclick={() => board.remove(one.id)}>×</button>{/if}</span>
              {/each}
            </td>
            <td>
              {#each row.stock as one (one.id)}
                <span class="who" class:faded={!one.fits} title={one.fits ? '' : 'Below the quality asked for'}>{own(one) ? 'you' : one.author} {count(one.qty)}{#if one.quality != null}<span class="dim"> q{one.quality}</span>{/if}
                  {#if mayClear(one)}<button class="x" aria-label="Remove" onclick={() => board.remove(one.id)}>×</button>{/if}</span>
              {/each}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="dim">Nothing posted. Say what you hold or need: the game shows StarWing no inventories, so this list is only as good as what people type.</p>
  {/if}
</Section>

<Section title="MINING" open={!shut.mining} ontoggle={() => fold('mining')}>
  {#snippet stats()}{miners.length} out, {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}{/snippet}
  {#each miners as { memberId, displayName, hud, presence } (memberId)}
    <div class="row"><b>{displayName}</b><span>{hud.model}</span><span class="grow dim">{presence?.place ?? ''}</span></div>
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
      {#if mayClear(one)}<button onclick={() => board.remove(one.id)}>{one.ends <= clock.now ? 'COLLECTED' : 'REMOVE'}</button>{/if}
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

<Section title="HAULS" open={!shut.hauls} ontoggle={() => fold('hauls')}>
  {#snippet stats()}{stops.reduce((sum, stop) => sum + stop.runs.length, 0)} {app.view.wing?.orgView ? 'in the org' : 'in your wing'}{/snippet}
  {#each stops as { to, runs, carriers } (to)}
    <div class="stop">
      <span>TO <b>{to ?? 'SOMEWHERE THE CONTRACT DOESN\'T SAY'}</b></span>
      {#if to && carriers > 1}<Tag text="{carriers} GOING THERE" color="var(--green)" size={11} />{/if}
    </div>
    {#each runs as { member, mission, from, cargo, done, total } (member.memberId + mission.id)}
      <div class="row">
        <b>{member.memberId === app.view.ownId ? 'You' : member.displayName}</b>
        <span>{shipOf(member)}</span>
        <span class="dim">{from ? `from ${from}` : (member.presence?.place ?? '')}</span>
        {#if cargo}<span>{total != null ? `${done}/${total} SCU ` : ''}{cargo}</span>{/if}
        {#if found(mission.title)}<button class="name grow dim" title="Open in MISSIONS" onclick={() => openMission(found(mission.title))}><Rich text={mission.title} /></button>
        {:else}<span class="grow dim"><Rich text={mission.title} /></span>{/if}
        {#if member.connected && alone(member)}<Tag text="NO ESCORT NEAR" color="var(--amber)" size={11} />{/if}
      </div>
    {/each}
  {:else}
    <p class="dim">Nobody {app.view.wing?.orgView ? 'in the org' : 'in your wing'} has a hauling contract. They show here on their own once accepted in game.</p>
  {/each}
</Section>

<style>
  form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
  }
  .pick {
    flex: 1 1 260px;
    max-width: 380px;
  }
  .num {
    width: 80px;
  }
  .item {
    width: 220px;
  }
  .note {
    flex: 1 1 200px;
  }
  .row,
  .stop {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 12px;
    padding: 3px 4px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    font-size: 14px;
  }
  .stop {
    margin-top: 4px;
    color: var(--orange);
    letter-spacing: 0.04em;
  }
  .stop b {
    color: var(--white);
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .name {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: left;
  }
  .name.dim {
    color: var(--grey);
  }
  .name:hover {
    color: var(--amber);
  }
  .x {
    padding: 0 6px;
  }
  .left {
    min-width: 70px;
    color: var(--amber);
    font-variant-numeric: tabular-nums;
  }
  .done,
  .met {
    color: var(--green);
  }
  .short {
    color: var(--red);
  }
  .faded {
    opacity: 0.5;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  th {
    color: var(--orange);
    font-size: 12px;
    letter-spacing: 0.06em;
    text-align: left;
  }
  th,
  td {
    padding: 3px 10px 3px 4px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    vertical-align: top;
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .who button {
    padding: 0 6px;
    font-size: 11px;
  }
  .who i {
    color: var(--cyan);
    font-style: normal;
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
  .dim {
    color: var(--grey);
  }
  p.dim {
    margin: 4px;
    font-size: 13px;
  }
  .error {
    color: var(--red);
  }
</style>
