<script>
  import Lot from '../hud/Lot.svelte';
  import Modal from '../hud/Modal.svelte';
  import Hint from '../hud/Hint.svelte';
  import Sure from '../hud/Sure.svelte';
  import Tag from '../hud/Tag.svelte';
  import { board } from '../lib/board.svelte.js';
  import { clock } from '../lib/clock.svelte.js';
  import { goods } from '../lib/goods.svelte.js';
  import { atLeast, known, uses } from '../lib/materials.js';
  import { openBlueprint, percent } from '../lib/missions.svelte.js';
  import { countdown } from '../lib/ops.js';

  /** One material: who has how much in which quality, who needs it, what its qualities mean. `row`: its line on the master list. */
  let { item, row = null, onclose, ondeclare } = $props();
  let data = $derived(goods());
  let one = $derived(known(data.materials, item));
  let unit = $derived(one?.unit ?? '');
  const count = (n) => +n.toFixed(2);
  /** `[{ who, id, qty, lots }]`, most first. */
  let holders = $derived.by(() => {
    const out = new Map();
    for (const lot of row?.stock ?? []) {
      if (!out.has(lot.authorId)) out.set(lot.authorId, { id: lot.authorId, who: lot.author, qty: 0, lots: [] });
      out.get(lot.authorId).qty += lot.qty;
      out.get(lot.authorId).lots.push(lot);
    }
    return [...out.values()].sort((a, b) => b.qty - a.qty);
  });
  let taken = $derived(uses(data.crafting, item));
  let most = $state(8);
  const nameOf = (property) => data.crafting?.properties[property]?.text.name ?? property;
  let stats = $derived([...new Set(taken.flatMap((use) => use.stats))].map(nameOf));
  const age = (at) => countdown(at, Math.max(clock.now, at + 1)).replace('started ', '');
  const open = (id) => (onclose(), openBlueprint(id));
</script>

<Modal title={item} wide {onclose} sub={row?.have ? `${count(row.have)}${unit} in the org, held by ${row.holders}${row.best == null ? '' : `, best quality ${row.best}`}` : 'Nobody in the org has declared any'}>
  <div class="columns">
    <section>
      <Tag text="WHO HAS IT" color="var(--green)" size={12} />
      {#each holders as { id, who, qty, lots } (id)}
        <div class="holder">
          <div class="who"><b>{id === board.data.you ? 'You' : who}</b><span>{count(qty)}{unit}</span></div>
          {#each lots as lot (lot.id)}
            {#if id === board.data.you}<Lot {lot} {unit} steps={one?.steps} />
            {:else}
              <div class="lot" class:low={!lot.fits} title={lot.fits ? '' : `Below ${row.quality}, the highest quality somebody needs`}>
                <span>{count(lot.qty)}{unit}</span><span>{lot.quality == null ? 'quality not said' : `quality ${lot.quality}`}</span><span>{lot.place ?? ''}</span><span class="dim">{age(lot.at)}</span>
                {#if board.data.manage}<Sure label="Remove" title="Take it off the list, for everyone" onsure={() => board.remove(lot.id)}>×</Sure>{/if}
              </div>
            {/if}
          {/each}
        </div>
      {:else}<p class="dim">Nobody yet.</p>{/each}

      {#if row?.needs.length}
        <Tag text="WHO NEEDS IT" color="var(--amber)" size={12} />
        {#each row.needs as need (need.id)}
          <div class="lot">
            <b>{need.authorId === board.data.you ? 'You' : need.author}</b><span>{count(need.qty)}{unit}</span><span>{need.quality ? `at ${need.quality}+` : ''}</span>
            {#if need.auto}<span class="dim">for a craft request</span>
            {:else}
              {#if need.state === 'taken'}<span class="cyan">{need.takerId === board.data.you ? 'you bring it' : `${need.taker} brings it`}</span>{/if}
              {#if need.state === 'open' && !board.mine(need)}<button onclick={() => board.move(need.id, 'take')}>I'LL BRING IT</button>{/if}
              {#if need.state === 'taken' && need.takerId === board.data.you}<button onclick={() => board.move(need.id, 'drop')}>LET GO</button>{/if}
              {#if need.state === 'taken' && (board.mine(need) || need.takerId === board.data.you)}<button onclick={() => board.move(need.id, 'done')}>DELIVERED</button>{/if}
              {#if board.mine(need) || board.data.manage}<Sure label="Remove" title="Take it off the list, for everyone" onsure={() => board.remove(need.id)}>×</Sure>{/if}
            {/if}
          </div>
        {/each}
        {#if row.short}<p class="short">Still short of {count(row.short)}{unit} good enough for them.</p>{/if}
      {/if}
    </section>

    <section>
      <div class="heading"><Tag text="ITS QUALITIES" color="var(--orange)" size={12} />{#if one?.odds}<Hint text="How often mining gives each. From the game files, not measured in game; a rich rock shifts it." />{/if}</div>
      {#if one?.odds}
        <table>
          <thead><tr><th>QUALITY</th><th>STANTON</th>{#if one.odds.pyro}<th>PYRO</th>{/if}<th>THIS OR BETTER</th></tr></thead>
          <tbody>
            {#each one.steps.toReversed() as step (step)}
              {@const chance = one.odds.stanton.find((odd) => odd.value === step)?.chance ?? 0}
              <tr>
                <td><b>{step}</b></td>
                <td><i style:width="{Math.max(1, chance * 90)}px"></i>{chance ? percent(chance) : '–'}</td>
                {#if one.odds.pyro}<td>{percent(one.odds.pyro.find((odd) => odd.value === step)?.chance ?? 0)}</td>{/if}
                <td class="dim">{percent(atLeast(one.odds.stanton, step))}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}<p class="dim">The game files don't say which qualities it comes in.</p>{/if}
      {#if stats.length}<p>Better quality raises: {stats.join(', ')}.</p>{/if}
      {#if one?.asks}<p>Some recipes won't take it under quality <b>{one.asks}</b>.</p>{/if}

      {#if taken.length}
        <Tag text="USED IN {taken.length} {taken.length === 1 ? 'BLUEPRINT' : 'BLUEPRINTS'}" color="var(--cyan)" size={12} />
        {#each taken.slice(0, most) as use (use.id)}
          <div class="lot"><button class="link" title="Open in CRAFTING" onclick={() => open(use.id)}>{use.name}</button><span class="dim">{count(use.quantity)}{unit}{use.minQuality > 1 ? `, at ${use.minQuality}+` : ''}</span></div>
        {/each}
        {#if taken.length > most}<button onclick={() => (most += 30)}>SHOW MORE</button>{/if}
      {/if}
    </section>
  </div>
  {#snippet footer()}
    <button onclick={() => ondeclare('need')}>I NEED SOME</button>
    <button class="main" onclick={() => ondeclare('stock')}>I HAVE SOME</button>
  {/snippet}
</Modal>

<style>
  .heading {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr));
    gap: 10px 26px;
  }
  section {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 5px;
    min-width: 0;
  }
  .holder {
    align-self: stretch;
    padding: 4px 0 4px 8px;
    border-left: 2px solid var(--line);
  }
  .who {
    display: flex;
    justify-content: space-between;
    font-size: 16px;
  }
  .lot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    align-self: stretch;
    gap: 2px 14px;
    padding: 2px 0;
    font-size: 14px;
  }
  .low {
    opacity: 0.55;
  }
  .lot button {
    padding: 0 7px;
    font-size: 12px;
  }
  .lot .link,
  .lot .link:hover {
    flex: 1;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    font-size: 14px;
    text-align: left;
  }
  table {
    border-collapse: collapse;
    font-size: 14px;
  }
  th {
    color: var(--orange);
    font-size: 11px;
    text-align: left;
  }
  th,
  td {
    padding: 1px 16px 1px 0;
  }
  i {
    display: inline-block;
    height: 9px;
    margin-right: 6px;
    background: var(--amber);
  }
  p {
    margin: 0;
    font-size: 13px;
  }
  .dim {
    color: var(--grey);
  }
  .cyan {
    color: var(--cyan);
  }
  .short {
    color: var(--red);
  }
  .main {
    background: var(--orange);
    color: #000;
  }
</style>
