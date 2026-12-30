<script>
  import { untrack } from 'svelte';
  import Modal from '../hud/Modal.svelte';
  import Quality from '../hud/Quality.svelte';
  import Rich from '../hud/Rich.svelte';
  import Search from '../hud/Search.svelte';
  import { board } from '../lib/board.svelte.js';
  import { amount, craft } from '../lib/crafting.js';
  import { goods } from '../lib/goods.svelte.js';
  import { orgMarks, syncMarks } from '../lib/marks.svelte.js';
  import { plain } from '../lib/markup.js';
  import { asked, known } from '../lib/materials.js';
  import { openLogistics } from '../lib/missions.svelte.js';
  import { covered } from '../lib/requests.js';

  /** Ask the org to craft something: which blueprint, how many, in what quality, and who. `parts`: qualities set in CRAFTING. */
  let { item = '', parts = null, onclose } = $props();
  board.refresh();
  syncMarks();
  let data = $derived(goods());
  let id = $state(untrack(() => item));
  let recipe = $derived(data.recipes.get(id));
  let items = $derived([...data.recipes.values()].map(({ id, text, category }) => ({ id, name: text.name, kind: category, terms: [category] })));
  let qty = $state(1);
  let note = $state('');
  let target = $state('');
  let quality = $state(null); // one for every material
  let own = $state(untrack(() => (parts ? { id: item, parts: { ...parts } } : { id: '', parts: {} }))); // or material by material, for this blueprint
  let typed = $derived(own.id === id ? own.parts : {});
  let set = $derived(Object.values(typed).some((value) => value != null));
  const setPart = (path, value) => (own = { id, parts: { ...typed, [path]: value } });
  let chosen = $derived(recipe ? Object.fromEntries(craft(recipe.cost).materials.flatMap(({ path }) => (typed[path] ?? quality) == null ? [] : [[path, typed[path] ?? quality]])) : {});
  let lines = $derived(recipe ? covered(asked(recipe, { qty: qty || 1, quality, parts: set ? chosen : null }), board.of('stock')) : []);
  let result = $derived(recipe ? craft(recipe.cost, chosen).result.filter((one) => one.value !== (one.kind === 'mul' ? 1 : 0)) : []);
  const change = ({ kind, value }) => (kind === 'add' ? `${value > 0 ? '+' : ''}${value}` : `${value > 1 ? '+' : ''}${+((value - 1) * 100).toFixed(1)}%`);
  const nameOf = (property) => data.crafting.properties[property]?.text.name ?? property;
  let makers = $derived((orgMarks().held[id] ?? []).filter((one) => one.how === 'owned' && !one.you));
  $effect(() => {
    if (target && !makers.some((one) => one.id === target)) target = '';
  });

  function send(event) {
    event.preventDefault();
    if (!recipe) return;
    board.post({ kind: 'request', item: id, qty: qty || 1, note: note.trim() || null, targetId: target || null, target: makers.find((one) => one.id === target)?.name ?? null, quality, ...(set ? { parts: chosen } : {}) });
    onclose();
    openLogistics('requests');
  }
</script>

<Modal title={recipe ? plain(recipe.text.name) : 'Request a craft'} sub={recipe ? recipe.category : 'Pick a blueprint, then say in what quality'} color="var(--green)" wide {onclose}>
  <form id="request" onsubmit={send}>
    {#if !item}<Search {items} bind:value={id} placeholder="Blueprint you want crafted" />{/if}
    <div class="fields">
      <label>HOW MANY <input class="num" type="number" min="1" max="999" bind:value={qty} /></label>
      <label>FROM <select bind:value={target}>
        <option value="">Anyone in the org</option>
        {#each makers as { id, name } (id)}<option value={id}>{name} (owns the blueprint)</option>{/each}
      </select></label>
      <label>QUALITY, ALL MATERIALS <Quality bind:value={quality} placeholder="Any" /></label>
    </div>
    <input class="note" maxlength="140" placeholder="Note: when, where to meet, what you pay…" bind:value={note} />
    {#if recipe}
      <table>
        <thead><tr><th>PART</th><th>MATERIAL</th><th>AMOUNT</th><th>QUALITY, IF NOT THE SAME</th><th>THE ORG HAS</th></tr></thead>
        <tbody>
          {#each lines as line (line.path)}
            <tr>
              <td class="dim">{line.slot?.name ?? ''}</td>
              <td><Rich text={line.text.name} /></td>
              <td>{amount(line)}</td>
              <td><Quality value={typed[line.path] ?? null} steps={known(data.materials, plain(line.text.name))?.steps} placeholder={String(line.quality || 'Any')} onpick={(value) => setPart(line.path, value)} /></td>
              <td class:met={!line.short} class:short={line.short}>{line.short ? `short of ${amount({ ...line, quantity: line.short })}` : 'enough'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if Object.keys(chosen).length && result.length}
        <p>In these qualities: {result.map((one) => `${nameOf(one.property)} ${change(one)}`).join(', ')}.</p>
      {:else}<p class="dim">Set a quality to see what it does to the item. Better materials, better stats.</p>{/if}
    {/if}
  </form>
  {#snippet footer()}
    <button onclick={onclose}>CANCEL</button>
    <button class="main" form="request" disabled={!recipe}>SEND REQUEST</button>
  {/snippet}
</Modal>

<style>
  form {
    min-height: 260px;
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 18px;
    margin-bottom: 8px;
  }
  label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--orange);
    font-size: 12px;
  }
  .num {
    width: 70px;
  }
  .note {
    width: 100%;
    box-sizing: border-box;
  }
  table {
    width: 100%;
    margin-top: 8px;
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
  p {
    margin: 8px 0 0;
    font-size: 14px;
  }
  .main:not(:disabled) {
    background: var(--orange);
    color: #000;
  }
</style>
