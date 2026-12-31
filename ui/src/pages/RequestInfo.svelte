<script>
  import Modal from '../hud/Modal.svelte';
  import Rich from '../hud/Rich.svelte';
  import Sure from '../hud/Sure.svelte';
  import Tag from '../hud/Tag.svelte';
  import { board } from '../lib/board.svelte.js';
  import { amount, craft } from '../lib/crafting.js';
  import { goods } from '../lib/goods.svelte.js';
  import { plain } from '../lib/markup.js';
  import { asked, qualitiesOf } from '../lib/materials.js';
  import { openBlueprint } from '../lib/missions.svelte.js';
  import { queue } from '../lib/queue.svelte.js';
  import { covered, requestState } from '../lib/requests.js';

  /** One craft request: what it takes, who in the org has it, and the next step for you. */
  let { request, onclose } = $props();
  let recipe = $derived(goods().recipes.get(request.item));
  let you = $derived(board.data.you);
  let own = $derived(request.authorId === you);
  let lines = $derived(recipe ? covered(asked(recipe, request), board.of('stock')) : []);
  let state = $derived(requestState(request, you));
  const does = (action) => board.move(request.id, action);
  const go = (then) => (onclose(), then());
  let parts = $derived(recipe ? qualitiesOf(request, recipe) : {});
</script>

<Modal title="{request.qty > 1 ? `${request.qty}× ` : ''}{recipe ? plain(recipe.text.name) : request.item}" sub="For {own ? 'you' : request.author}{request.target ? `, asked of ${request.target}` : ''}" wide {onclose}>
  <p class="head"><Tag text={state[1]} color={state[0]} size={12} /> {request.note ?? ''}</p>
  <table>
    <thead><tr><th>PART</th><th>MATERIAL</th><th>AMOUNT</th><th>QUALITY</th><th>THE ORG HAS</th><th>WHO</th></tr></thead>
    <tbody>
      {#each lines as line (line.path)}
        <tr>
          <td class="dim">{line.slot?.name ?? ''}</td>
          <td><Rich text={line.text.name} /></td>
          <td>{amount(line)}</td>
          <td>{line.quality ? `${line.quality}+` : 'any'}</td>
          <td class:met={!line.short} class:short={line.short}>{line.short ? `short of ${amount({ ...line, quantity: line.short })}` : 'enough'}</td>
          <td>{#each line.who.slice(0, 4) as { who, id, qty, quality, place }, at (at)}<div>{id === you ? 'You' : who} {+qty.toFixed(2)}{quality == null ? '' : ` at ${quality}`}{#if place}<span class="dim"> · {place}</span>{/if}</div>{:else}<span class="dim">nobody</span>{/each}</td>
        </tr>
      {:else}<tr><td colspan="6" class="dim">This build of the game doesn't have that recipe.</td></tr>{/each}
    </tbody>
  </table>
  {#snippet footer()}
    {#if recipe}
      <button onclick={() => go(() => openBlueprint(request.item, parts))}>OPEN IN CRAFTING</button>
      <button title="On your list in CRAFTING and the MATERIALS widget" onclick={() => queue.add(request.item, recipe.text.name, craft(recipe.cost, parts).materials)}>ON MY SHOPPING LIST</button>
    {/if}
    {#if own || board.data.manage}<Sure title="For everyone" onsure={() => go(() => board.remove(request.id))}>DELETE</Sure>{/if}
    {#if (request.state === 'open' && request.targetId === you) || (request.state === 'taken' && request.takerId === you)}<button onclick={() => does('drop')}>{request.targetId === you ? 'DECLINE' : 'LET GO'}</button>{/if}
    {#if request.state === 'open' && !own && (!request.targetId || request.targetId === you)}<button class="main" onclick={() => does('take')}>{request.targetId ? 'ACCEPT' : "I'LL MAKE IT"}</button>{/if}
    {#if request.state === 'taken' && (request.takerId === you || own)}<button class="main" onclick={() => does('done')}>DELIVERED</button>{/if}
  {/snippet}
</Modal>

<style>
  .head {
    margin: 0 0 8px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  th {
    color: var(--orange);
    font-size: 12px;
    text-align: left;
  }
  th,
  td {
    padding: 3px 10px 3px 0;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    vertical-align: top;
  }
  .met {
    color: var(--green);
  }
  .short {
    color: var(--red);
  }
  .dim {
    color: var(--grey);
  }
  .main {
    background: var(--orange);
    color: #000;
  }
</style>
