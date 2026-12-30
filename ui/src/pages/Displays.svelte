<script>
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { untrack } from 'svelte';
  import Hint from '../hud/Hint.svelte';
  import Modal from '../hud/Modal.svelte';
  import Notice from '../hud/Notice.svelte';
  import Tabs from '../hud/Tabs.svelte';
  import DisplayAuto from './DisplayAuto.svelte';
  import DisplayPicker from './DisplayPicker.svelte';
  import DisplayTile from './DisplayTile.svelte';
  import { app, inTauri, mapFile, popOut, popped, remember, remembered, remote, setSettings } from '../lib/store.svelte.js';
  import { rightClick } from '../lib/dialogs.svelte.js';
  import { nav } from '../lib/nav.svelte.js';
  import { MOST, STARTERS, STYLES, categoryName, everyAction, fits, free, move, pageFor, pagesOf, put, regrid, scaled, starter, tileFor } from '../lib/displays.js';
  import { followGame, game, readActions } from '../lib/displays.svelte.js';
  import { flown } from '../lib/quantum.js';

  /**
   * DISPLAYS: pages the player builds from the game's own buttons, everything it says, and StarWing's widgets, for
   * tablets and small screens in a cockpit. The pages are in the settings, so every window and device has the same
   * ones; which page is on, each remembers for itself.
   */
  const preset = new URLSearchParams(location.search); // `?page=COMBAT&edit&add&new` (previews)
  let pages = $derived(pagesOf(app.view.settings.displays));
  const mine = `displaysPage${popped ? `:${popped}` : ''}`; // a page's own window goes by its own
  let picked = $state(remembered(mine, null) ?? popped?.split('_')[1] ?? null);
  $effect(() => remember(mine, picked));
  // Pages that come up by themselves (DisplayAuto.svelte), each device and window by its own rules.
  const ours = `displaysAuto${popped ? `:${popped}` : ''}`;
  let auto = $state.raw(remembered(ours, { on: false, pages: {} }));
  $effect(() => remember(ours, auto));
  let ruling = $state(preset.has('auto'));
  // Back and forward are for what the player picked, not for pages that turned by themselves.
  nav('displays', () => (auto.on ? undefined : picked), (next) => (picked = next));
  let page = $derived(pages.find(({ id, name }) => id === picked || (preset.get('page') === name && !picked)) ?? pages[0] ?? null);

  $effect(followGame);
  // The list of actions when the game shows up, and again after a new start of it.
  let playing = $derived(Boolean(game.frame));
  $effect(() => {
    if (playing) untrack(readActions);
  });

  let ships = $state.raw(null);
  let version = $derived(app.view.dataVersion);
  $effect(() => {
    version;
    if (auto.on || ruling) mapFile('vehicles').then((file) => (ships = file?.vehicles ?? null)).catch((error) => console.error('vehicles', error));
  });
  let model = $derived(app.view.local.hud?.type === 'Ship' ? app.view.local.hud.model : null);
  let ship = $derived(model && ships ? flown(ships, model) : null);

  let editing = $state(preset.has('edit'));
  let adding = $state(preset.has('add') ? { x: 0, y: 0 } : null); // the cell something is picked for
  let making = $state(preset.has('new'));
  let chosen = $state(null); // tile id
  let removing = $state(false);
  let tile = $derived(editing ? page?.tiles.find(({ id }) => id === chosen) : null);
  let on = $derived(page?.id); // on its own, or every edit of the page would let go of the tile
  $effect(() => {
    on;
    chosen = null;
    removing = false;
  });

  // Turns the page once what you do has changed for a moment; after that your own pick stays until it changes again.
  const SETTLE = 800; // ms: climbing in or out passes through more than one
  const REST = 600; // ms without buttons after a turn, or a press meant for the old page lands on the new one
  let wanted = $derived(auto.on ? pageFor(pages, auto.pages, game.frame, ship) : null);
  let busy = $derived(editing || making || ruling || Boolean(adding));
  let resting = $state(false);
  let settled = null;
  $effect(() => {
    const next = wanted;
    if (busy || next === settled) return;
    const wait = setTimeout(() => {
      settled = next;
      if (!next || next === page?.id) return;
      picked = next;
      resting = true;
      setTimeout(() => (resting = false), REST);
    }, SETTLE);
    return () => clearTimeout(wait);
  });

  const save = (next) => setSettings({ displays: next });
  const change = (next) => next && next !== page && save(pages.map((one) => (one.id === next.id ? next : one)));
  const set = (patch) => change(put(page, { ...tile, ...patch }));
  const go = (id) => pages.some((one) => one.id === id) && (picked = id);
  function make(next) {
    save([...pages, ...next]);
    picked = next[0].id;
    making = false;
  }
  function add(what) {
    const next = tileFor(page, what, adding);
    adding = null;
    change(put(page, next));
    chosen = next.id;
  }
  const drop = () => change({ ...page, tiles: page.tiles.filter(({ id }) => id !== chosen) });
  function remove() {
    if (!removing) return void (removing = true);
    save(pages.filter(({ id }) => id !== page.id));
    editing = false;
  }
  let place = $derived(page ? pages.findIndex(({ id }) => id === page.id) : 0);
  function shift(step) {
    const next = pages.filter(({ id }) => id !== page.id);
    next.splice(place + step, 0, page);
    save(next);
  }

  // Dragging a tile, or its corner, in whole cells; it lands where it's let go when there's room.
  let grid = $state();
  let ghost = $state.raw(null);
  function drag(event, one, corner = false) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    chosen = one.id;
    const { left, top, width, height } = grid.getBoundingClientRect();
    const cell = (moved) => [((moved.clientX - left) / width) * page.cols, ((moved.clientY - top) / height) * page.rows];
    const [x, y] = cell(event);
    let next = page;
    const moving = (moved) => {
      const [nx, ny] = cell(moved);
      const [dx, dy] = [Math.round(nx - x), Math.round(ny - y)];
      const wanted = corner ? { ...one, w: Math.max(1, one.w + dx), h: Math.max(1, one.h + dy) } : { ...one, x: Math.max(0, Math.min(page.cols - one.w, one.x + dx)), y: Math.max(0, Math.min(page.rows - one.h, one.y + dy)) };
      next = corner ? put(page, wanted) : move(page, one.id, wanted.x, wanted.y);
      ghost = dx || dy ? { ...wanted, ok: next !== page } : null;
    };
    const stop = (ended) => {
      removeEventListener('pointermove', moving);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      ghost = null;
      if (ended.type === 'pointerup') change(next);
    };
    addEventListener('pointermove', moving);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  }
  const spot = ({ x, y, w = 1, h = 1 }) => `grid-area: ${y + 1} / ${x + 1} / span ${h} / span ${w}`;

  // All of the screen for the page: no title bar, nothing of the desktop.
  let root = $state();
  let full = $state(false);
  async function fill() {
    if (full) return document.exitFullscreen();
    await root.requestFullscreen();
  }
  function filled() {
    full = document.fullscreenElement === root;
    if (inTauri) getCurrentWindow().setFullscreen(full);
  }
  let categories = $derived([...Map.groupBy(game.actions, ({ category }) => category)]);
  let holdable = $derived(tile?.kind === 'action' && game.actions.some(({ name, holdable }) => holdable && name === tile.action));
</script>

<svelte:document onfullscreenchange={filled} />

<div class="displays" class:full bind:this={root}>
  <div class="top" class:aside={popped && !remote && !full}>
    {#if pages.length}
      <Tabs tabs={pages.map(({ id, name }) => [id, name])} tab={page.id} onselect={go}
        onmenu={(event, id, name) => (inTauri ? rightClick(event, name, [{ text: 'POP OUT', run: () => popOut(`displays_${id}`) }]) : event.preventDefault())} />
    {/if}
    <span class="line"></span>
    {#if page && !playing}<span class="state">NO GAME DATA</span>{/if}
    <button onclick={() => (making = true)}>NEW PAGE</button>
    {#if page}<button class:lit={auto.on} title="Pages that come up by themselves" onclick={() => (ruling = true)}>AUTO</button>{/if}
    {#if page}<button class:lit={editing} aria-pressed={editing} onclick={() => (editing = !editing)}>{editing ? 'DONE' : 'EDIT'}</button>{/if}
    {#if page && document.fullscreenEnabled}<button onclick={fill}>{full ? 'LEAVE FULL SCREEN' : 'FULL SCREEN'}</button>{/if}
    <Hint text="Buttons press the game's own actions, one for each press of yours. The game has to allow it once: OPTIONS › COMMS, FOIP, VR & HEAD TRACKING, at the end of the list, set Game Telemetry Actions to Yes. Right-click a page here to give it a window of its own; on a tablet, switch on SETTINGS › APP › Remote access and open this tab there." />
  </div>

  {#if game.trouble && playing}<Notice text="{game.trouble} If buttons do nothing, set Game Telemetry Actions to Yes in the game: OPTIONS › COMMS, FOIP, VR & HEAD TRACKING, at the end of the list." color="var(--amber)" />{/if}

  {#if page}
    {#if editing}
      <div class="tools">
        {#if tile}
          {#if tile.kind === 'action' || tile.kind === 'value'}<label class="framed"><span>NAME</span><input value={tile.label} maxlength="40" placeholder="as in the game" onchange={(event) => set({ label: event.target.value.trim() })} /></label>{/if}
          {#if tile.kind === 'value' && scaled(tile.field)}
            <label class="framed"><span>LOOK</span><select value={tile.style} onchange={(event) => set({ style: event.target.value })}>{#each STYLES as style}<option value={style}>{style.toUpperCase()}</option>{/each}</select></label>
            {#if tile.style !== 'text'}<label class="framed"><span>FULL AT</span><input type="number" min="0" step="any" value={tile.max} placeholder="usual" onchange={(event) => set({ max: Number(event.target.value) > 0 ? Number(event.target.value) : null })} /></label>{/if}
          {/if}
          {#if tile.kind === 'action'}
            {#if holdable}<label class="framed"><span>HOLD, SECONDS</span><input type="number" min="0" max="10" step="0.1" value={tile.hold / 1000} onchange={(event) => set({ hold: Math.round(Math.max(0, Math.min(10, Number(event.target.value) || 0)) * 1000) })} /></label>{/if}
            <label><input type="checkbox" checked={tile.guard} onchange={(event) => set({ guard: event.target.checked })} /> Ask before pressing</label>
          {/if}
          <button class="red" onclick={drop}>REMOVE</button>
          <span class="muted">Drag to move, drag its corner to resize.</span>
        {:else}
          <label class="framed"><span>PAGE</span><input value={page.name} maxlength="24" onchange={(event) => change({ ...page, name: event.target.value.trim().toUpperCase() || 'PAGE' })} /></label>
          {#each [['COLUMNS', 'cols'], ['ROWS', 'rows']] as [name, side] (side)}
            <span class="framed count"><span>{name}</span><button aria-label="Fewer {name.toLowerCase()}" disabled={page[side] < 2 || !regrid(page, page.cols - (side === 'cols'), page.rows - (side === 'rows'))} onclick={() => change(regrid(page, page.cols - (side === 'cols'), page.rows - (side === 'rows')))}>-</button><b>{page[side]}</b><button aria-label="More {name.toLowerCase()}" disabled={page[side] >= MOST} onclick={() => change(regrid(page, page.cols + (side === 'cols'), page.rows + (side === 'rows')))}>+</button></span>
          {/each}
          <span class="framed count"><span>ORDER</span><button aria-label="Earlier" disabled={!place} onclick={() => shift(-1)}>◀</button><button aria-label="Later" disabled={place === pages.length - 1} onclick={() => shift(1)}>▶</button></span>
          <button class="red" onclick={remove}>{removing ? 'AGAIN TO DELETE THE PAGE' : 'DELETE PAGE'}</button>
        {/if}
      </div>
    {/if}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="grid" class:editing inert={resting} bind:this={grid} style:--cols={page.cols} style:--rows={page.rows} onpointerdown={(event) => event.target === grid && (chosen = null)}>
      {#if editing}{#each free(page) as cell (`${cell.x},${cell.y}`)}<button class="cell" style={spot(cell)} aria-label="Add something here" onclick={() => (adding = cell)}>+</button>{/each}{/if}
      {#each page.tiles as one (one.id)}
        <div class="spot" class:chosen={editing && one.id === chosen} style={spot(one)}>
          <DisplayTile tile={one} {pages} {editing} ongo={go} />
          {#if editing}
            <button class="hold" aria-label="Edit this tile" onpointerdown={(event) => drag(event, one)} onclick={() => (chosen = one.id)}></button>
            <i class="corner" onpointerdown={(event) => drag(event, one, true)}></i>
          {/if}
        </div>
      {/each}
      {#if ghost && fits({ ...page, tiles: [] }, ghost)}<div class="ghost" class:ok={ghost.ok} style={spot(ghost)}></div>{/if}
    </div>
  {:else}
    <div class="first">
      <h2>YOUR OWN SCREENS</h2>
      <p>Buttons for the game, everything it says, and StarWing's widgets, on pages you put together. For a tablet, a second monitor, or displays built into your cockpit.</p>
      <div class="starts">{@render starts()}</div>
    </div>
  {/if}
</div>

{#snippet starts()}
  <button class="start all" onclick={() => make(Object.keys(STARTERS).filter((id) => id !== 'BLANK').map(starter))}><b>ALL OF THEM</b><span>Every page below, ready to change</span></button>
  {#each Object.entries(STARTERS) as [id, [about]] (id)}
    <button class="start" onclick={() => make([starter(id)])}><b>{id}</b><span>{about}</span></button>
  {/each}
{/snippet}

{#if making}
  <Modal title="New page" sub="Start from one of these and change what you like." wide onclose={() => (making = false)}>
    <div class="starts">{@render starts()}</div>
    {#if game.listed}
      <h3>EVERY BUTTON THE GAME HAS, BY KIND</h3>
      <div class="starts">
        {#each categories as [category, actions] (category)}
          <button class="start" onclick={() => make(everyAction(category, actions))}><b>{categoryName(category)}</b><span>{actions.length} buttons</span></button>
        {/each}
      </div>
    {/if}
  </Modal>
{/if}
{#if ruling && page}
  <DisplayAuto {pages} {auto} page={page.id} {ships} {ship} here={popped ? 'for this window' : inTauri ? 'for the main window on this PC' : 'for this device'} onchange={(next) => (auto = next)} onclose={() => (ruling = false)} />
{/if}
{#if adding && page}<DisplayPicker {pages} onpick={add} onclose={() => (adding = null)} />{/if}

<style>
  .displays {
    display: flex;
    flex-direction: column;
    gap: 6px;
    height: 100%;
    background: var(--background);
  }
  .full {
    padding: 6px;
  }
  .top,
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  /* Clear of the window's own buttons; the grid below takes the whole width. */
  .aside {
    padding-right: 100px;
  }
  .line {
    flex: 1;
    height: 1px;
    background: var(--line);
  }
  .state {
    color: var(--grey);
  }
  .lit {
    color: #000;
    background: var(--orange);
  }
  .tools {
    padding: 6px 8px;
    border: 1px solid var(--line);
    border-left: 3px solid var(--orange);
  }
  .tools input:not([type]) {
    width: 150px;
    border: none;
  }
  .tools input[type='number'] {
    width: 80px;
    border: none;
  }
  .count b {
    align-self: center;
    min-width: 24px;
    text-align: center;
  }
  .count button {
    min-width: 32px;
    border: none;
  }
  .red {
    color: var(--red);
    border-color: var(--red);
  }
  .grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
    grid-template-rows: repeat(var(--rows), minmax(0, 1fr));
    gap: 5px;
  }
  .cell {
    min-width: 0;
    min-height: 0;
    padding: 0;
    color: var(--orange);
    font-size: 20px;
    background: none;
    border: 1px dashed var(--line);
  }
  .spot {
    position: relative;
    min-width: 0;
    min-height: 0;
  }
  .hold,
  .hold:hover:not(:disabled),
  .hold:active:not(:disabled) {
    position: absolute;
    inset: 0;
    background: none;
    border: 1px solid var(--line);
    cursor: move;
    touch-action: none;
  }
  .chosen .hold,
  .chosen .hold:hover:not(:disabled) {
    border: 2px solid var(--white);
  }
  .corner {
    position: absolute;
    right: 0;
    bottom: 0;
    width: 26px;
    height: 26px;
    background: var(--orange);
    clip-path: polygon(100% 0, 100% 100%, 0 100%);
    cursor: nwse-resize;
    touch-action: none;
  }
  .ghost {
    z-index: 2;
    border: 2px solid var(--red);
    pointer-events: none;
  }
  .ghost.ok {
    border-color: var(--green);
  }
  .first {
    margin: auto;
    max-width: 860px;
    padding: 20px;
  }
  h2,
  h3 {
    margin: 0;
    color: var(--orange);
    font-weight: 600;
  }
  h3 {
    margin: 14px 0 6px;
    font-size: 15px;
  }
  .starts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
    gap: 6px;
  }
  .start {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 62px;
    padding: 8px 12px;
    text-align: left;
    border-left: 3px solid var(--orange);
  }
  .all {
    border-left-color: var(--green);
  }
  .start b {
    font-size: 19px;
  }
  .start span {
    color: var(--white);
    font-size: 13px;
  }
</style>
