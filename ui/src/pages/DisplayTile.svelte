<script>
  import Chat from '../hud/Chat.svelte';
  import Dial from '../hud/Dial.svelte';
  import Lamps from '../hud/Lamps.svelte';
  import Shield from '../hud/Shield.svelte';
  import { WIDGETS } from '../overlay/widgets.js';
  import { PANELS } from './panels.js';
  import { app } from '../lib/store.svelte.js';
  import { commsSource } from '../lib/hud.js';
  import { actionName, labelOf, lamp, lampSays, readout } from '../lib/displays.js';
  import { game, press } from '../lib/displays.svelte.js';

  /** One tile of a DISPLAYS page: a button for the game, a readout, a widget, or a key to another page. */
  let { tile, pages, editing, ongo } = $props();
  const SURE = 3000; // ms a risky button waits for its second press
  const SAY = 900; // ms the game's answer stays on the button

  let label = $derived(tile.label || (tile.kind === 'action' ? actionName(tile.action, game.names) : tile.kind === 'value' ? labelOf(tile.field) : (pages.find(({ id }) => id === tile.page)?.name ?? 'NO PAGE')));

  let lit = $derived(tile.kind === 'action' ? lamp(game.frame, tile.action) : null);
  // The game's list was read and doesn't have it: gone since a patch, or never offered.
  let gone = $derived(tile.kind === 'action' && game.listed && !game.actions.some(({ name }) => name === tile.action));
  let armed = $state(false);
  let answer = $state(null);
  let holding = $state(false);
  let timer;
  const later = (run, ms) => {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
  $effect(() => () => clearTimeout(timer));
  async function fire() {
    if (editing) return;
    if (tile.kind === 'page') return ongo(tile.page);
    if (tile.guard && !armed) {
      armed = true;
      later(() => (armed = false), SURE);
      return;
    }
    armed = false;
    clearTimeout(timer);
    navigator.vibrate?.(15);
    if (tile.hold) holding = true;
    answer = await press(tile.action, tile.hold);
    const rest = answer.ok && tile.hold ? tile.hold : SAY;
    if (!answer.ok) holding = false;
    later(() => ((answer = null), (holding = false)), rest);
  }
  // On the way down, like a real key; the keyboard's Enter and Space come as a click without a pointer.
  const down = (event) => event.button === 0 && fire();
  const click = (event) => event.detail === 0 && fire();

  let value = $derived(tile.kind === 'value' ? readout(game.frame, tile.field, tile.max) : null);
  const TONES = { none: 'var(--grey)', off: 'var(--grey)', on: 'var(--green)', amber: 'var(--amber)', red: 'var(--red)' };
  let color = $derived(TONES[value?.tone] ?? 'var(--orange)');

  let hud = $derived(app.view.local.hud);
  let ship = $derived(hud?.type === 'Ship' ? hud : null);
  let widget = $derived(WIDGETS.find(({ id }) => id === tile.widget));
  // Widgets come in one size: enlarged or shrunk to the tile. The chat, our own tiles and whole tabs fill it instead.
  let panel = $derived(PANELS.find(({ id }) => id === tile.widget));
  let fills = $derived(tile.widget === 'chat' || Boolean(panel));
  let [w, h, W, H] = $state([0, 0, 0, 0]);
  let bare = $derived((tile.widget === 'shield' || tile.widget === 'lamps') && !ship);
  let scale = $derived(fills || bare || !w || !h ? 1 : Math.min(W / w, H / h, 4));
</script>

{#if tile.kind === 'action' || tile.kind === 'page'}
  <button class="key {gone ? 'missing' : (lit ?? 'plain')}" class:page={tile.kind === 'page'} class:risky={tile.guard} class:armed class:said={answer} class:bad={answer && !answer.ok} tabindex={editing ? -1 : 0}
    aria-pressed={lit === 'on' ? true : lit === 'off' ? false : undefined} onpointerdown={down} onclick={click} oncontextmenu={(event) => event.preventDefault()}>
    {#if holding}<i class="hold" style:animation-duration="{tile.hold}ms"></i>{/if}
    <b>{armed ? 'AGAIN TO CONFIRM' : label}</b>
    <small>{answer?.said ?? (gone ? 'NOT OFFERED' : tile.kind === 'page' ? 'PAGE' : lampSays(game.frame, tile.action) || (tile.hold ? `HOLD ${tile.hold / 1000} S` : ''))}</small>
  </button>
{:else if tile.kind === 'value'}
  <div class="value {tile.style} {value.tone}" style:--tone={color}>
    <span class="name">{label}</span>
    {#if tile.style === 'dial'}
      <div class="dial"><Dial share={value.share} text={value.text} unit={value.unit} {color} /></div>
    {:else}
      <span class="figure" style:--letters={value.text.length + value.unit.length / 2}>{value.text}{#if value.unit}<em>{value.unit}</em>{/if}</span>
      {#if tile.style === 'bar'}<span class="bar"><i style:transform="scaleX({value.share ?? 0})"></i></span>{/if}
    {/if}
  </div>
{:else}
  <div class="widget" class:fills bind:clientWidth={W} bind:clientHeight={H}>
    <div class="inside" bind:offsetWidth={w} bind:offsetHeight={h} style:transform={scale === 1 ? null : `scale(${scale})`}>
      {#if tile.widget === 'shield' || tile.widget === 'lamps'}
        {#if bare}<span class="name">NO SHIP</span>{:else if tile.widget === 'shield'}<Shield {ship} />{:else}<Lamps lamps={ship.annunciators} />{/if}
      {:else if panel?.org && !app.view.activeOrg}<span class="name">{panel.label}: PICK AN ORG FIRST</span>
      {:else if panel}<div class="panel" class:tab={tile.widget.startsWith('page_')}><panel.component /></div>
      {:else if fills}<Chat wing={commsSource(app.view)} input max={50} fill />
      {:else if widget}
        <widget.component background="transparent" mode={editing ? 'layout' : 'interactive'} layout={{ x: 0, y: 1 }} />
      {/if}
    </div>
    {#if !h}<span class="name">{widget?.label ?? 'GONE'}</span>{/if}
  </div>
{/if}

<style>
  .key,
  .value,
  .widget {
    container-type: size;
    position: relative;
    width: 100%;
    height: 100%;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    background: var(--panel);
  }
  /* A key: cut corner, a lamp down its left side, all of it lit when what it switches is on. */
  .key,
  .key:hover:not(:disabled),
  .key:active:not(:disabled) {
    --lamp: var(--orange);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2cqh;
    padding: 4px 6px 4px 12px;
    color: var(--amber);
    background: #1c1200;
    border: none;
    clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 12px 100%, 0 calc(100% - 12px));
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
  }
  .key::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 6px;
    background: var(--lamp);
  }
  .key b {
    position: relative;
    font-size: clamp(11px, min(16cqw, 30cqh), 34px);
    line-height: 1;
    overflow-wrap: anywhere;
  }
  .key small {
    position: relative;
    min-height: 1.1em;
    font-size: clamp(10px, min(10cqw, 16cqh), 16px);
    line-height: 1.1;
    color: var(--orange);
  }
  /* Dark green, not bright: a page of these stands in a dark room. */
  .key.on,
  .key.on:hover:not(:disabled) {
    --lamp: var(--green);
    color: var(--green);
    background: #0c2a06;
  }
  .key.on::before {
    width: 12px;
  }
  .key.on small {
    padding: 0 8px;
    color: #000;
    background: var(--green);
  }
  .key.off {
    --lamp: var(--grey);
  }
  .key.moving,
  .key.moving:hover:not(:disabled) {
    --lamp: var(--amber);
    background: #4a3000;
  }
  .key.moving small {
    padding: 0 8px;
    color: #000;
    background: var(--amber);
  }
  .key.missing {
    --lamp: var(--off);
    color: var(--grey);
  }
  .key.missing small {
    color: var(--grey);
  }
  .key.page,
  .key.page:hover:not(:disabled) {
    --lamp: var(--cyan);
    color: var(--cyan);
    background: #00151a;
  }
  .key.page small {
    color: var(--cyan);
  }
  .key.risky,
  .key.risky:hover:not(:disabled) {
    --lamp: var(--red);
    color: var(--red);
    background: #1a0000;
  }
  .key.risky.armed,
  .key.risky.armed:hover:not(:disabled) {
    color: #000;
    background: var(--red);
  }
  .key:active:not(:disabled),
  .key.said:not(.bad),
  .key.said:not(.bad):hover:not(:disabled) {
    --lamp: #000;
    color: #000;
    background: var(--orange);
  }
  .key.said:not(.bad) small {
    color: #000;
    background: none;
  }
  .key.bad small {
    padding: 0 8px;
    color: #000;
    background: var(--red);
  }
  .key:focus-visible b {
    text-decoration: underline;
  }
  .hold {
    position: absolute;
    inset: 0;
    background: var(--amber);
    transform-origin: left;
    animation: fill linear 1 both;
  }
  @keyframes fill {
    from {
      transform: scaleX(0);
    }
  }
  .value {
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 4px 8px 4px 10px;
    border-left: 3px solid var(--tone);
  }
  .name {
    flex: none;
    overflow: hidden;
    color: var(--orange);
    font-size: clamp(10px, min(10cqw, 18cqh), 17px);
    line-height: 1.1;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .figure {
    overflow: hidden;
    font-size: clamp(14px, min(165cqw / var(--letters), 50cqh), 84px);
    line-height: 1;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .value.bar .figure {
    font-size: clamp(13px, min(165cqw / var(--letters), 38cqh), 56px);
  }
  .figure em {
    margin-left: 0.25em;
    color: var(--orange);
    font-size: 0.45em;
    font-style: normal;
  }
  .none .figure,
  .off .figure {
    color: var(--grey);
  }
  .on .figure {
    color: var(--green);
  }
  .amber .figure {
    color: var(--amber);
  }
  /* What is wrong fills the tile: it has to be seen from the corner of an eye. */
  .value.red:not(.dial) {
    background: var(--red);
  }
  .value.red:not(.dial) :is(.name, .figure, .figure em) {
    color: #000;
  }
  .value.red:not(.dial) .bar {
    background: rgba(0, 0, 0, 0.3);
  }
  .value.red:not(.dial) .bar i {
    background: #000;
  }
  .value.dial {
    align-items: center;
  }
  .dial .dial {
    flex: 1;
    width: 100%;
    min-height: 0;
  }
  span.bar {
    flex: none;
    height: clamp(6px, 16cqh, 22px);
    margin-top: 4cqh;
    overflow: hidden;
    background: var(--off);
    clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%);
  }
  span.bar i {
    display: block;
    height: 100%;
    background: var(--tone);
    transform-origin: left;
  }
  .widget {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .widget .inside {
    flex: none;
    width: max-content;
  }
  .panel {
    height: 100%;
    overflow: auto;
    --map-height: calc(100cqh - 104px);
  }
  .panel.tab {
    padding: 4px 6px;
  }
  .widget.fills .inside {
    width: 100%;
    height: 100%;
  }
</style>
