<script>
  import NoData from './NoData.svelte';
  import Hint from '../hud/Hint.svelte';
  import Section from '../hud/Section.svelte';
  import { bindable, bound, buttonOf, changes, find, keyName, keyOf, MODIFIERS, profile, rebind, rebinds } from '../lib/keybinds.js';
  import { app, mapFile, ownKeybinds, remember, remembered, remote, saveKeybinds } from '../lib/store.svelte.js';
  import { fold, show } from '../lib/move.js';

  // Every bindable action, in the sections the game's own menu lists them in (keybinds.json), with your
  // rebinds from the game's settings file on top. EDIT collects new keyboard and mouse binds; SAVE puts them
  // in that file, or in a control profile to load while the game runs (it would overwrite the file).
  const preset = new URLSearchParams(location.search); // `?keys=boost&key=lalt&edit` (previews)
  let data = $state.raw(null);
  let build = $derived(app.view.dataVersion);
  $effect(() => {
    build;
    mapFile('keybinds')
      .then((file) => {
        if (!data && file) show();
        data = file;
      })
      .catch((error) => console.error('keybinds', error));
  });
  let xml = $state.raw(null);
  let edits = $state.raw(remembered('keybindsEdits', {}));
  $effect(() => remember('keybindsEdits', edits));
  let own = $derived(rebinds(xml && rebind(xml, edits)));
  // The game saves its file when you change a bind there: watched while this page is open, and compared with
  // what it was when you last said OK.
  let seen = $state.raw(remembered('keybindsSeen', null));
  $effect(() => remember('keybindsSeen', seen));
  const reread = () =>
    ownKeybinds().then((text) => {
      if (!text || text === xml) return;
      xml = text;
      seen ??= text;
      edits = Object.fromEntries(Object.entries(edits).filter(([id, input]) => changes(text, rebind(text, { [id]: input })).length));
    });
  $effect(() => {
    reread();
    const timer = setInterval(reread, 3000);
    return () => clearInterval(timer);
  });
  let actions = $derived(new Map(data?.sections.flatMap((section) => section.actions.map((action) => [action.id, action])) ?? []));
  const label = (change) => {
    const action = actions.get(change.id);
    const usual = action ? bound(action, null, change.kind).inputs : [];
    const text = (inputs) => (inputs ?? usual).map(keyName).join(', ') || 'nothing';
    return { ...change, name: action?.text.name ?? change.id.split('/')[1], from: text(change.from), to: text(change.to), input: (change.to ?? usual)[0] };
  };
  let news = $derived(xml && seen ? changes(seen, xml).map(label) : []);
  let drafts = $derived(xml ? changes(xml, rebind(xml, edits)).map(label) : []);
  const sharing = (draft) => {
    const names = [...actions.values()].filter((action) => action.id !== draft.id && bound(action, own, 'keys').inputs.includes(draft.input)).map((action) => action.text.name);
    return [...new Set(names)];
  };

  let editing = $state(preset.has('edit'));
  let said = $state('');
  const edit = (id, input) => {
    said = '';
    edits = { ...edits, [id]: input };
    if (!changes(xml, rebind(xml, { [id]: input })).length) drop(id);
  };
  const drop = (id) => (edits = Object.fromEntries(Object.entries(edits).filter(([other]) => other !== id)));
  async function save() {
    const edited = rebind(xml, edits);
    try {
      if (await saveKeybinds(xml, edited, profile(edited))) {
        said = 'Saved. The game uses them from its next start.';
        seen = rebind(seen ?? xml, edits); // your own changes are no news
        xml = edited;
        edits = {};
      } else said = 'The game is running, so these are saved as a control profile. In game: OPTIONS › KEYBINDINGS › CONTROL PROFILES › StarWing. Or close the game and press SAVE again.';
    } catch (error) {
      said = String(error);
      reread();
    }
  }

  const KINDS = [
    ['keys', 'KEYBOARD / MOUSE'],
    ['pad', 'GAMEPAD'],
    ['stick', 'JOYSTICK'],
  ];
  const MODES = {
    hold: 'HOLD', hold_no_retrigger: 'HOLD', delayed_hold: 'HOLD', delayed_hold_long: 'LONG HOLD', delayed_hold_no_retrigger: 'HOLD',
    delayed_press: 'LONG PRESS', delayed_press_medium: 'LONG PRESS', double_tap: 'DOUBLE TAP', double_tap_nonblocking: 'DOUBLE TAP',
    smart_toggle: 'TAP OR HOLD', hold_toggle: 'TAP OR HOLD',
  };
  let kind = $state(remembered('keybindsKind', 'keys'));
  $effect(() => remember('keybindsKind', kind));
  let words = $state(preset.get('keys') ?? '');
  let key = $state(preset.get('key') ?? '');
  let changed = $state(false);
  let opened = $state(remembered('keybindsOpen', []));
  $effect(() => remember('keybindsOpen', opened));
  let searching = $derived(Boolean(words.trim() || key || changed));
  let found = $derived(data ? find(data.sections, own, kind, { words, key, changed }) : []);
  let count = $derived(found.reduce((sum, section) => sum + section.actions.length, 0));
  function flip(name) {
    fold();
    opened = opened.includes(name) ? opened.filter((other) => other !== name) : [...opened, name];
  }

  // PRESS A KEY: the next key or button, with the modifiers held, is what to look for, or what the action with
  // this id goes on.
  let catching = $state(false);
  $effect(() => {
    if (!catching) return;
    const held = new Set();
    const take = (event, input) => {
      event.preventDefault();
      event.stopPropagation();
      const whole = [...[...held].sort(), input].join('+');
      if (input && catching === true) key = whole;
      else if (input && bindable(whole)) edit(catching, whole);
      else if (input) said = 'The game has no name for that key.';
      catching = false;
    };
    const down = (event) => {
      if (event.code === 'Escape') return take(event, '');
      const input = keyOf(event.code);
      if (!MODIFIERS.includes(input)) return take(event, input);
      event.preventDefault();
      held.add(input);
    };
    const up = (event) => take(event, held.delete(keyOf(event.code)) ? keyOf(event.code) : ''); // a modifier on its own
    const press = (event) => take(event, buttonOf(event.button));
    const wheel = (event) => take(event, event.deltaY < 0 ? 'mwheel_up' : 'mwheel_down');
    const menu = (event) => event.preventDefault();
    const stop = new AbortController();
    const options = { capture: true, passive: false, signal: stop.signal };
    window.addEventListener('keydown', down, options);
    window.addEventListener('keyup', up, options);
    window.addEventListener('mousedown', press, options);
    window.addEventListener('wheel', wheel, options);
    window.addEventListener('contextmenu', menu, options);
    window.addEventListener('blur', () => (catching = false), options);
    return () => setTimeout(() => stop.abort()); // the click and menu that follow this press are eaten too
  });
</script>

{#if !data}
  <NoData />
{:else}
  <div class="pinned">
    <Section title="KEYBINDS">
      <div class="wrap">
        <!-- svelte-ignore a11y_autofocus -->
        <input type="search" autofocus placeholder="What do you want to do? e.g. landing gear" bind:value={words} />
        <button class:on={catching === true} onclick={() => (kind = 'keys', catching = true)}>{catching === true ? 'PRESS IT NOW · ESC CANCELS' : 'FIND BY KEY'}</button>
        {#if key}<button class="on" title="Stop filtering by this key" onclick={() => (key = '')}>{keyName(key)} ✕</button>{/if}
        <button class="chip" aria-pressed={changed} onclick={() => ((changed = !changed), reread())}>MY CHANGES</button>
        {#if xml && !remote}<button class="chip" aria-pressed={editing} onclick={() => ((editing = !editing), (kind = 'keys'))}>EDIT</button>{/if}
        <span class="kinds">
          {#each KINDS as [id, label] (id)}<button class="chip" aria-pressed={kind === id} onclick={() => (kind = id)}>{label}</button>{/each}
        </span>
        <span class="muted total">{count} {count === 1 ? 'action' : 'actions'}</span>
        <Hint text={`${editing ? 'Click a key, then press the new one. Keyboard and mouse only.' : 'Set them with EDIT, or in game: OPTIONS › KEYBINDINGS, then the section shown here.'} Green is your own binding${own.size ? '' : ' (none found on this PC)'}.`} />
      </div>
      {#if news.length}
        <div class="wrap lines">
          <span class="own">CHANGED IN GAME</span>
          {#each news as { id, kind, name, from, to } (id + kind)}<span>{name}: {from} → {to}</span>{/each}
          <button onclick={() => (seen = xml)}>OK</button>
        </div>
      {/if}
      {#if drafts.length}
        <div class="wrap lines">
          <span class="draft">NOT SAVED</span>
          {#each drafts as draft (draft.id)}
            {@const others = draft.input ? sharing(draft) : []}
            <span>{draft.name}: {draft.from} → {draft.to}{#if others.length}<span class="draft" title={others.join('\n')}>{' '}· also {others[0]}{others.length > 1 ? ` +${others.length - 1}` : ''}</span>{/if}
              <button class="small" title="Undo this change" aria-label="Undo {draft.name}" onclick={() => drop(draft.id)}>✕</button></span>
          {/each}
          <button class="on" onclick={save}>SAVE</button>
          <button onclick={() => ((edits = {}), (said = ''))}>DISCARD</button>
        </div>
      {/if}
      {#if said}<p role="status">{said}</p>{/if}
    </Section>
  </div>
  {#each found as section (section.text.name)}
    {@const name = section.text.name}
    {@const open = searching || opened.includes(name)}
    <Section title={name.toUpperCase()} {open} ontoggle={searching ? undefined : () => flip(name)}>
      {#snippet stats()}<span class="muted">{section.actions.length}</span>{/snippet}
      <div class="list">
        {#each section.actions as { action, bound } (action.id)}
          {@const editable = editing && kind === 'keys' && !bound.usual.some((input) => input.includes('maxis_'))}
          <div class="action">
            <span class="name">{action.text.name}{#if action.about}<span class="muted about">{action.about.name}</span>{/if}</span>
            <span class="inputs">
              {#if MODES[action.mode]}<span class="mode">{MODES[action.mode]}</span>{/if}
              {#if editable}
                <button class="key" class:own={bound.own} class:on={catching === action.id} title="Click, then press the new key" onclick={() => (catching = action.id)}>{catching === action.id ? 'PRESS IT NOW · ESC CANCELS' : bound.inputs.map(keyName).join(', ') || (bound.own ? 'cleared' : 'not bound')}</button>
                {#if bound.inputs.length}<button class="small" title="Leave it without a key" aria-label="Clear {action.text.name}" onclick={() => edit(action.id, '')}>✕</button>{/if}
                {#if bound.own}<button class="small" title="Back to the default: {bound.usual.map(keyName).join(', ') || 'none'}" onclick={() => edit(action.id, null)}>DEFAULT</button>{/if}
              {:else}{#each bound.inputs as input (input)}
                <button class="key" class:own={bound.own} title={bound.own ? `Yours. Default: ${bound.usual.map(keyName).join(', ') || 'none'}` : 'What else is on this?'} onclick={() => (key = input)}>{keyName(input)}</button>
              {:else}<span class="muted">{bound.own ? 'cleared' : 'not bound'}</span>{/each}{/if}
            </span>
          </div>
        {/each}
      </div>
    </Section>
  {:else}
    <p class="muted">Nothing matches.</p>
  {/each}
{/if}

<style>
  input {
    width: 320px;
    max-width: 100%;
  }
  p {
    margin: 4px 0 0;
  }
  .total {
    margin-left: auto;
  }
  .kinds {
    display: flex;
  }
  .chip {
    color: var(--grey);
    font-size: 13px;
  }
  .chip[aria-pressed='true'],
  .on {
    color: var(--amber);
    background: #402600;
  }
  .list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(420px, 100%), 1fr));
    gap: 0 18px;
  }
  .action {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 27px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.15);
    font-size: 14px;
  }
  .about {
    margin-left: 7px;
  }
  .inputs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    flex: none;
    max-width: 55%;
    gap: 3px 5px;
  }
  .mode {
    color: var(--orange);
    font-size: 11px;
  }
  .key {
    padding: 0 7px;
    font-size: 13px;
    color: var(--white);
  }
  .key.own {
    border-color: var(--green);
  }
  .own {
    color: var(--green);
  }
  .draft {
    color: var(--amber);
  }
  .lines {
    max-height: 30vh;
    margin-top: 6px;
    overflow-y: auto;
    font-size: 14px;
  }
  .small {
    padding: 0 6px;
    font-size: 11px;
  }
</style>
