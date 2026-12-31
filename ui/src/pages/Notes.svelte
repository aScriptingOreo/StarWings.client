<script>
  import Modal from '../hud/Modal.svelte';
  import { elsewhere } from '../lib/board.js';
  import { board } from '../lib/board.svelte.js';
  import { groundMap, needBody } from '../lib/ground.svelte.js';
  import { parseSpot, placed } from '../lib/notes.js';
  import { notes } from '../lib/notes.svelte.js';
  import { over } from '../lib/spot.js';
  import { app, remembered } from '../lib/store.svelte.js';
  import { day, matcher } from '../lib/days.js';
  import { hhmm, shortShard } from '../lib/hud.js';
  import { called } from '../lib/map.js';
  import { plain } from '../lib/markup.js';
  import { goal } from '../lib/goal.svelte.js';

  /** MAP > NOTES: everything you and the org wrote on the map. `shard` = the server you're on, `server` = the same as your Game.log names it, `system` = the one in view, `org` = its name or null; `onvisit(id)` flies to a note's place. */
  let { map, shard, server, system: shown, org, onvisit, onclose } = $props();
  let query = $state('');
  let here = $state(false);
  let sort = $state('at');
  let asking = $state(null); // the note about to be deleted: they are kept for good, so it takes a second press
  // Writing one from coordinates.
  const SYSTEMS = { stanton: 'Stanton', pyro: 'Pyro', nyx: 'Nyx' };
  let adding = $state(false);
  let typed = $state('');
  let text = $state('');
  // svelte-ignore state_referenced_locally
  let system = $state(shown);
  let copied = $state('');
  let everywhere = $state(false);
  let busy = $state(false);
  let said = $state('');
  let point = $derived(parseSpot(typed));
  let last = $derived(app.view.local.spot); // read off the clipboard: its time is exact
  let exact = $derived(Boolean(point && last?.point.every((value, axis) => value === point[axis])));
  let body = $derived(point && map && over(map, system, point));
  const stamp = (at) => new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
  async function add() {
    busy = true;
    said = '';
    const spot = { system, point, exact, at: exact ? last.at : new Date(copied).getTime() || Date.now() };
    if (body) await needBody(body.id);
    const { code } = placed(groundMap(app.view.dataVersion) ?? map, spot, remembered('days', {}));
    const kept = await notes.add({ item: code, note: text.trim(), place: everywhere ? null : server, share: Boolean(org && notes.sharing), spot });
    busy = false;
    if (!kept) return;
    if (!code) said = `Kept for you, not on the map yet: StarWing doesn't know how far ${body.text.name} has turned. Press the position hotkey once at any outpost or settlement there and it appears.`;
    [typed, text, copied] = ['', '', ''];
    if (code) onvisit(code);
  }
  const waits = ({ spot }) => `${over(map, spot.system, spot.point)?.text.name ?? SYSTEMS[spot.system]}, place not known yet`;
  let handing = $state(null); // the note about to be shared: there is no way back, so it takes a second press
  const COLUMNS = { text: 'NOTE', where: 'PLACE', server: 'SERVER', author: 'BY', at: 'WRITTEN' };
  let match = $derived(matcher(query));
  let rows = $derived(
    notes.all
      .map((entry) => ({ ...entry, text: entry.note, where: entry.spot ? (map ? waits(entry) : '') : plain((map && called(map, entry.item)) ?? 'Unknown place'), server: entry.place ? shortShard(entry.place) : 'Every server', written: day(entry.at), away: elsewhere(entry, shard) }))
      .filter((row) => (!here || !row.away) && match(`${row.text} ${row.where} ${row.server} ${row.author} ${row.written}`))
      .sort((a, b) => (sort === 'at' ? b.at - a.at : a[sort].localeCompare(b[sort], undefined, { numeric: true }) || b.at - a.at)),
  );
</script>

<Modal title="MAP NOTES" sub="{org ? `${org}: ${board.of('note').length}. ` : ''}Only you: {notes.all.filter(({ own }) => own).length}. They stay until deleted." wide {onclose}>
  <div class="bar">
    <input placeholder="Note, place, server or name" aria-label="Filter notes" bind:value={query} />
    {#if shard}<label><input type="checkbox" bind:checked={here} /> My server only</label>{/if}
    <button class:on={adding} aria-expanded={adding} onclick={() => (adding = !adding)}>FROM COORDINATES</button>
  </div>
  {#if adding}
    <form class="bar" onsubmit={(event) => (event.preventDefault(), add())}>
      <input class="spot" placeholder="Coordinates: x:… y:… z:…" aria-label="Coordinates, as /showlocation copies them" bind:value={typed} oninput={() => (copied = stamp(Date.now()))} />
      <label class="framed"><span>SYSTEM</span><select bind:value={system}>{#each Object.entries(SYSTEMS) as [id, name] (id)}<option value={id}>{name}</option>{/each}</select></label>
      {#if body && !exact}<label class="framed" title="{body.text.name} turns, and carries the ground hundreds of metres further each second. In a settlement the time doesn't matter."><span>COPIED AT</span><input type="datetime-local" step="1" required bind:value={copied} /></label>{/if}
      <input maxlength="120" placeholder="Note" aria-label="Note" bind:value={text} />
      {#if server}<label class="framed"><span>FOR</span><select bind:value={everywhere}><option value={false}>{shortShard(server)}</option><option value={true}>Every server</option></select></label>{/if}
      {#if org}<label title="On: everyone in {org} sees it, for good. Off: only you, on this device. You can share it later."><input type="checkbox" bind:checked={notes.sharing} /> Share with the org</label>{/if}
      <button disabled={!point || !text.trim() || busy}>ADD</button>
      <span class="dim">{!typed ? 'Paste what the game copied after /showlocation.' : !point ? "That's not a position." : body ? `On ${body.text.name}${exact ? '' : ': paste it right after copying, or set the time to the second'}` : `In open space, ${SYSTEMS[system]}: check the system`}</span>
    </form>
  {/if}
  {#if said}<p class="error">{said}</p>{/if}
  {#if board.error}<p class="error">{board.error}</p>{/if}
  {#if rows.length}
    <table>
      <thead><tr>{#each Object.entries(COLUMNS) as [id, label] (id)}<th aria-sort={sort === id ? (id === 'at' ? 'descending' : 'ascending') : 'none'}><button class:on={sort === id} title="Sort by this" onclick={() => (sort = id)}>{label}</button></th>{/each}<th></th></tr></thead>
      <tbody>
        {#each rows as row (row.id)}
          <tr class:away={row.away} title={row.away ? "You're not on its server" : null}>
            <td class="text">{row.text}</td>
            <td><button class="go" title="Show on the map" disabled={!map || !row.item || !called(map, row.item)} onclick={() => onvisit(row.item)}>{row.where}</button></td>
            <td title={row.place}>{row.server}</td>
            <td class:own={row.own}>{row.author}</td>
            <td class="when">{row.written} {hhmm(row.at)}</td>
            <td class="end">
              {#if row.own && org}
                {#if handing === row.id}<button class="sure" onclick={() => notes.share(row)} onblur={() => (handing = null)}>FOR GOOD?</button>
                {:else}<button disabled={!row.item} title="Everyone in {org} sees it from then on. It can be deleted, but not made yours alone again." onclick={() => (handing = row.id)}>SHARE</button>{/if}
              {/if}
              <button disabled={!map || !row.item || !called(map, row.item)} title="The compass on the overlay leads you there" onclick={() => goal.set(row.item, row.text)}>{goal.target?.id === row.item ? 'ON THE WAY' : 'NAVIGATE'}</button>
              {#if notes.may(row)}
                {#if asking === row.id}<button class="sure" onclick={() => notes.remove(row)} onblur={() => (asking = null)}>DELETE?</button>
                {:else}<button aria-label="Delete note" title={row.own ? 'Delete it' : 'Delete it for everyone'} onclick={() => (asking = row.id)}>×</button>{/if}
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="dim">{notes.all.length ? 'No match.' : 'No notes yet. Pick a place on the map, write one and press NOTE.'}</p>
  {/if}
</Modal>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
  }
  .bar > input {
    width: 280px;
  }
  .bar > .spot {
    flex: 1 1 420px;
  }
  .own {
    color: var(--cyan);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 15px;
  }
  th,
  td {
    padding: 4px 12px 4px 4px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    text-align: left;
    vertical-align: top;
    white-space: nowrap;
  }
  th button,
  th button:is(:hover, :active):not(:disabled) {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--orange);
    font-size: 12px;
    letter-spacing: 0.06em;
  }
  th .on {
    color: var(--white);
  }
  .text {
    width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .go,
  .go:is(:hover, :active):not(:disabled) {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    text-align: left;
  }
  td button:not(.go) {
    padding: 0 6px;
    font-size: 12px;
  }
  .sure {
    border-color: var(--red);
    color: var(--red);
  }
  .away {
    opacity: 0.5;
  }
  .when,
  .dim {
    color: var(--grey);
  }
  .error {
    color: var(--amber);
  }
</style>
