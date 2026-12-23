<script>
  import NoData from './NoData.svelte';
  import Section from '../hud/Section.svelte';
  import { buttonOf, find, keyName, keyOf, MODIFIERS, rebinds } from '../lib/keybinds.js';
  import { app, mapFile, ownKeybinds, remember, remembered } from '../lib/store.svelte.js';
  import { fold, show } from '../lib/move.js';

  // Every bindable action, in the sections the game's own menu lists them in (keybinds.json), with your
  // rebinds from the game's settings file on top. Read only: rebinding happens in the game's menu.
  let data = $state.raw(null);
  let own = $state.raw(new Map());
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
  const reread = () => ownKeybinds().then((xml) => (own = rebinds(xml)));
  $effect(() => void reread());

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
  const preset = new URLSearchParams(location.search); // `?keys=boost&key=lalt` (previews)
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

  // PRESS A KEY: the next key or button, with the modifiers held, is what to look for.
  let catching = $state(false);
  $effect(() => {
    if (!catching) return;
    const held = new Set();
    const take = (event, input) => {
      event.preventDefault();
      event.stopPropagation();
      if (input) key = [...held, input].join('+');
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
        <button class:on={catching} onclick={() => (kind = 'keys', catching = true)}>{catching ? 'PRESS IT NOW · ESC CANCELS' : 'FIND BY KEY'}</button>
        {#if key}<button class="on" title="Stop filtering by this key" onclick={() => (key = '')}>{keyName(key)} ✕</button>{/if}
        <button class="chip" aria-pressed={changed} onclick={() => ((changed = !changed), reread())}>MY CHANGES</button>
        <span class="kinds">
          {#each KINDS as [id, label] (id)}<button class="chip" aria-pressed={kind === id} onclick={() => (kind = id)}>{label}</button>{/each}
        </span>
        <span class="muted total">{count} {count === 1 ? 'action' : 'actions'}</span>
      </div>
      <p class="muted">Set them in game: OPTIONS › KEYBINDINGS, then the section shown here. <span class="own">Green</span> is your own binding{own.size ? '' : ' (none found on this PC)'}.</p>
    </Section>
  </div>
  {#each found as section (section.text.name)}
    {@const name = section.text.name}
    {@const open = searching || opened.includes(name)}
    <Section title={name.toUpperCase()} {open} ontoggle={searching ? undefined : () => flip(name)}>
      {#snippet stats()}<span class="muted">{section.actions.length}</span>{/snippet}
      <div class="list">
        {#each section.actions as { action, bound } (action.id)}
          <div class="action">
            <span class="name">{action.text.name}{#if action.about}<span class="muted about">{action.about.name}</span>{/if}</span>
            <span class="inputs">
              {#if MODES[action.mode]}<span class="mode">{MODES[action.mode]}</span>{/if}
              {#each bound.inputs as input (input)}
                <button class="key" class:own={bound.own} title={bound.own ? `Yours. Default: ${bound.usual.map(keyName).join(', ') || 'none'}` : 'What else is on this?'} onclick={() => (key = input)}>{keyName(input)}</button>
              {:else}<span class="muted">{bound.own ? 'cleared' : 'not bound'}</span>{/each}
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
    grid-template-columns: repeat(auto-fill, minmax(420px, 1fr));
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
</style>
