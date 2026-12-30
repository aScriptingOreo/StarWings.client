<script>
  import Hint from '../hud/Hint.svelte';
  import Modal from '../hud/Modal.svelte';
  import Search from '../hud/Search.svelte';
  import { plain } from '../lib/markup.js';
  import { KINDS, WHEN, pageFor, ruleOf } from '../lib/displays.js';
  import { game } from '../lib/displays.svelte.js';

  /** When each page of DISPLAYS comes up by itself, on this device or in this window. `auto`: `{ on, pages: { [id]: { modes, kinds, ships } } }`. */
  let { pages, auto, page, ships, ship, here, onchange, onclose } = $props();
  // svelte-ignore state_referenced_locally
  let open = $state(page);
  let now = $derived(game.frame ? Object.entries(WHEN).filter(([, [, , is]]) => is(game.frame, ship)).map(([, [name]]) => name) : []);
  let due = $derived(pageFor(pages, auto.pages, game.frame, ship));
  let items = $derived((ships ?? []).map(({ id, text }) => ({ id, name: text.name })));
  const named = (id) => plain(items.find((item) => item.id === id)?.name ?? id);

  const set = (one, patch) => onchange({ ...auto, pages: { ...auto.pages, [one.id]: { ...ruleOf(one, auto.pages), ...patch } } });
  const flip = (list, id) => (list.includes(id) ? list.filter((other) => other !== id) : [...list, id]);
</script>

<Modal title="Auto pages" sub="Each page comes up when it fits. Kept {here}." wide {onclose}>
  <div class="bar">
    <label>
      <input type="checkbox" checked={auto.on} onchange={(event) => onchange({ ...auto, on: event.currentTarget.checked })} />
      Switch pages by itself <Hint text="The page follows what you're doing and flying. When several fit, the more exact one comes up: mining goes before a ship, a ship before just flying. A page you pick yourself stays until something changes. It only turns pages, it never presses a button." />
    </label>
    <span class="now">NOW <b>{now.join(', ') || 'NO GAME DATA'}{ship ? `, ${plain(ship.text.name).toUpperCase()}` : ''}</b></span>
  </div>
  {#each pages as one (one.id)}
    {@const rule = ruleOf(one, auto.pages)}
    {@const says = [...new Set([...rule.modes.map((id) => WHEN[id][0]), ...rule.kinds, ...rule.ships.map((id) => named(id).toUpperCase())])]}
    <section class:due={one.id === due}>
      <button class="page" aria-expanded={open === one.id} onclick={() => (open = open === one.id ? null : one.id)}>
        <b>{one.name}</b><span class:none={!says.length}>{says.join(', ') || 'ONLY BY HAND'}</span>
      </button>
      {#if open === one.id}
        <div class="rule">
          <h3>WHEN YOU'RE</h3>
          <div class="chips">
            {#each Object.entries(WHEN) as [id, [name]] (id)}
              <button class="chip" aria-pressed={rule.modes.includes(id)} onclick={() => set(one, { modes: flip(rule.modes, id) })}>{name}</button>
            {/each}
          </div>
          <h3>ONLY IN THESE <small>none picked: in any of them</small></h3>
          <div class="chips">
            {#each KINDS as name (name)}<button class="chip" aria-pressed={rule.kinds.includes(name)} onclick={() => set(one, { kinds: flip(rule.kinds, name) })}>{name}</button>{/each}
          </div>
          <div class="chips">
            {#each rule.ships as id (id)}<button class="chip" aria-pressed="true" title="Remove" onclick={() => set(one, { ships: flip(rule.ships, id) })}>{named(id)} ×</button>{/each}
            {#if ship && !rule.ships.includes(ship.id)}<button class="chip" onclick={() => set(one, { ships: [...rule.ships, ship.id] })}>+ {plain(ship.text.name)}, the one you're in</button>{/if}
          </div>
          {#if items.length}<Search items={items.filter(({ id }) => !rule.ships.includes(id))} placeholder="Add a ship or vehicle" free onpick={({ id }) => set(one, { ships: [...rule.ships, id] })} />{/if}
        </div>
      {/if}
    </section>
  {/each}
</Modal>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
    margin-bottom: 10px;
  }
  .now {
    color: var(--orange);
    font-size: 13px;
  }
  .now b {
    color: var(--green);
    font-weight: 600;
  }
  section {
    margin-bottom: 5px;
    border: 1px solid var(--line);
    border-left: 3px solid var(--orange);
  }
  .due {
    border-left-color: var(--green);
  }
  .page {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 12px;
    width: 100%;
    min-height: 38px;
    padding: 6px 10px;
    text-align: left;
    border: none;
  }
  .page b {
    min-width: 110px;
    font-size: 17px;
  }
  .page span {
    color: var(--white);
    font-size: 13px;
  }
  .page .none {
    color: var(--grey);
  }
  .due .page b {
    color: var(--green);
  }
  .rule {
    padding: 4px 10px 12px;
  }
  h3 {
    margin: 8px 0 5px;
    color: var(--orange);
    font-size: 13px;
    font-weight: 600;
  }
  small {
    color: var(--grey);
    font-size: 12px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-bottom: 6px;
  }
  .chip {
    min-height: 32px;
    padding: 4px 12px;
  }
  .chip[aria-pressed='true'] {
    color: #000;
    background: var(--orange);
  }
</style>
