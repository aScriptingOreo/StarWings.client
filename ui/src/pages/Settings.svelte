<script>
  import VoiceSettings from './VoiceSettings.svelte';
  import { layoutsOf, patched, setKey } from '../lib/layouts.js';
  import Hint from '../hud/Hint.svelte';
  import Slide from '../hud/Slide.svelte';
  import Status from '../hud/Status.svelte';
  import HotkeyInput from '../hud/HotkeyInput.svelte';
  import Pilot from './Pilot.svelte';
  import Credits from './Credits.svelte';
  import { did, flight } from '../lib/flight.svelte.js';
  import { jump } from '../lib/missions.svelte.js';
  import { calm, setCalm } from '../lib/calm.svelte.js';
  import { app, appVersion, call, openUrl, remember, remembered, setHotkey, setSettings } from '../lib/store.svelte.js';
  import { WIDGETS, updatesOnly } from '../overlay/widgets.js';
  import { DEFAULTS, GAUGES, POPUP, SOUND, limitsOf } from '../lib/alerts.js';

  let sounds = $state(remembered('sounds', true));
  let view = $derived(app.view);
  let settings = $derived(view.settings);
  let companion = $derived(view.wayland ? 'companion window' : 'overlay');
  let gameLog = $state(app.view.settings.gameLog);
  const percent = (value) => `${Math.round(value * 100)}%`;
  let monitors = $state([]);
  call('list_monitors').then((names) => (monitors = names ?? []));
  const HOTKEYS = [
    ['interact', 'Use the overlay'],
    ['chat', 'Chat'],
    ['chronoToggle', 'Start / stop chrono'],
    ['readyYes', 'Ready'],
    ['readyNo', 'Not ready'],
    ['locate', 'Update my position'],
    ['callout', 'Call out target'],
    ['radio', 'Radio: hold to talk'],
  ];

  const setLimit = (key, value) => setSettings({ alerts: { ...settings.alerts, [key]: value } });

  /** Which slides are open, as in DATABASE > VEHICLES. */
  let credits = $state(new URLSearchParams(location.search).has('credits')); // `?credits` in previews
  let open = $state({ overlay: true, widgets: true, keys: true, app: true, game: false, account: false, voice: true, ...remembered('settingsSlides', {}) });
  $effect(() => remember('settingsSlides', $state.snapshot(open)));

  let version = $state('');
  let report = $state('');
  appVersion().then((value) => (version = value));
</script>

{#snippet slider(label, key, min, max, step = 0.01)}
  <label class="framed row">
    <span>{label}</span>
    <input type="range" {min} {max} {step} value={settings[key]}
      onchange={(event) => setSettings({ [key]: +event.currentTarget.value })} />
    <span class="value">{percent(settings[key])}</span>
  </label>
{/snippet}

{#snippet slide(id, title, children, color = 'var(--orange)', hint = '')}
  <Slide {title} {color} {hint} {children} open={open[id]} ontoggle={() => (open[id] = !open[id])} />
{/snippet}

{#snippet overlaySlide()}
  <label>
    <input type="checkbox" checked={settings.showOverlay} onchange={(event) => setSettings({ showOverlay: event.currentTarget.checked })} />
    Show {companion}
  </label>
  {#if settings.showOverlay}
    {@render slider('Overlay transparency', 'hudBackgroundTransparency', 0, 1)}
    <label>
      <input type="checkbox" checked={settings.overlayDetailed} onchange={(event) => setSettings({ overlayDetailed: event.currentTarget.checked })} />
      Detailed overlay <Hint text="Adds each pilot's ship." />
    </label>
    <label class="framed row">
      <span>Pilots on another server</span>
      <select value={settings.overlayHideOthers ? 'hide' : 'grey'} onchange={(event) => setSettings({ overlayHideOthers: event.currentTarget.value === 'hide' })}>
        <option value="grey">Greyed out</option>
        <option value="hide">Hidden</option>
      </select>
    </label>
    {#if !view.wayland}
      {@render slider('Visor curve', 'visorCurve', 0, 0.4)}
      <label class="framed row">
        <span>Monitor</span>
        <select value={settings.overlayMonitor ?? ''}
          onchange={(event) => setSettings({ overlayMonitor: event.currentTarget.value || null })}>
          <option value="">Primary</option>
          {#each monitors as name}<option value={name}>{name}</option>{/each}
        </select>
      </label>
      <div class="row">
        <button onclick={() => call('set_overlay_mode', { mode: 'layout' })}>EDIT OVERLAY LAYOUT</button>
      </div>
    {/if}
  {/if}
{/snippet}

{#snippet widgetsSlide()}
    {#if settings.overlaySets?.[setKey(view)]}<p class="notice">These are the widgets of your {setKey(view)} layout.</p>{/if}
    {#each WIDGETS as { id, label, update } (id)}
      {@const layout = layoutsOf(view)[id]}
      {@const set = (patch) => setSettings(patched(view, id, patch))}
      {#if layout}
        <span class="widget">
          <label>
            <input type="checkbox" checked={layout.on} onchange={(event) => set({ on: event.currentTarget.checked })} />
            {label}
          </label>
          {#if update}
            <!-- Always on, or only for a while after something changes (overlay/widgets.js). -->
            <button class="mode" disabled={!layout.on} onclick={() => set({ onUpdate: !updatesOnly(layout, id) })}
              title="Always on, or only for a while after something changes">
              {updatesOnly(layout, id) ? 'ON UPDATE' : 'ALWAYS'}
            </button>
          {/if}
        </span>
      {/if}
    {/each}
  <h4 class="label">CHAT NOTIFICATIONS <Hint text="In game a pop-up is a plate on the overlay (widget ALERTS), otherwise a notification of your system. None while you look at StarWing. Ordinary messages get no plate while the chat widget is always up, and make a sound every few seconds at most." /></h4>
  {#each [['mention', 'Someone calls you @'], ['message', 'Any other message']] as [key, label] (key)}
    <label class="framed row"><span>{label}</span>
      <select value={limitsOf(settings)[key]} onchange={(event) => setLimit(key, +event.currentTarget.value)}>
        <option value={POPUP + SOUND}>Pop-up and sound</option>
        <option value={POPUP}>Pop-up</option>
        <option value={SOUND}>Sound</option>
        <option value={0}>Off</option>
      </select>
    </label>
  {/each}
  {@const limits = limitsOf(settings)}
  <h4 class="label">YOUR BODY <Hint text="Low oxygen, food and water, and an alarm while you suffocate. Heard also while the overlay is off; what you see of it is a plate of the widget ALERTS. The game doesn't say whether your helmet is on: the alarm goes by the oxygen in your blood falling where there is no air." /></h4>
  <label><input type="checkbox" checked={Boolean(limits.vitals)} onchange={(event) => setLimit('vitals', +event.currentTarget.checked)} /> Warning tones</label>
  <label><input type="checkbox" checked={Boolean(limits.air)} onchange={(event) => setLimit('air', +event.currentTarget.checked)} /> Suffocation alarm</label>
  {#if limits.air}
    <label><input type="checkbox" checked={Boolean(limits.helmet)} onchange={(event) => setLimit('helmet', +event.currentTarget.checked)} /> Put my helmet on <Hint text="Presses the game's helmet key for you when the suffocation alarm starts. Needs Game Telemetry Actions on in the game's options. If your suit is out of air with the helmet already on, this takes it off. CIG's terms for tools like this one don't allow actions that telemetry sets off: you use it at your own risk." /></label>
  {/if}
    <h4 class="label">ALERTS UNDER</h4>
      {#each Object.entries(GAUGES) as [key, [label]] (key)}
        <div class="framed row" class:off={!limits[key]}>
          <span><label class="bare"><input type="checkbox" checked={Boolean(limits[key])} onchange={(event) => setLimit(key, event.currentTarget.checked ? DEFAULTS[key] : 0)} /> {label} %</label></span>
          <input class="limit" type="number" min="5" max="95" step="5" disabled={!limits[key]} value={limits[key] || DEFAULTS[key]} aria-label="{label}, percent"
            onchange={(event) => setLimit(key, Math.max(0, Math.min(95, Math.round(+event.currentTarget.value) || 0)))} />
        </div>
      {/each}
  {#if layoutsOf(view).alerts?.on}
      {#each [['down', 'Wingmate down'], ['hostile', 'Wingmate loses a ship'], ['mates', 'Wingmate coming to you'], ['blueprint', 'Contract drops a wanted blueprint'], ['order', 'Order on the map']] as [key, label] (key)}
        <label><input type="checkbox" checked={Boolean(limits[key])} onchange={(event) => setLimit(key, +event.currentTarget.checked)} /> {label}</label>
      {/each}
  {/if}
{/snippet}

{#snippet keysSlide()}
  {#each HOTKEYS as [key, label] (key)}
    <div class="framed row">
      <span>{label}</span>
      <HotkeyInput value={settings.hotkeys[key]} onchange={(value) => setHotkey(key, value)} />
    </div>
  {/each}
  <label>
    <input type="checkbox" checked={settings.autoTarget} onchange={(event) => setSettings({ autoTarget: event.currentTarget.checked })} />
    Call my targets by themselves <Hint text="Your wing's target painter (picked in ORG VIEW), without one commanders and up. While your ship is in SCM or stealth mode and the game is in front, StarWing looks at the game's window once a second and calls the target you have boxed once it stays the same. Pictures stay in memory, only the name leaves your PC. &quot;Call out target&quot; takes the call back, or calls the one you have boxed if it's another. CIG's terms for tools like this one don't say whether reading the screen is fine. On Linux pilots' names need Tesseract installed (the tesseract package with its English data); ships' IDs are read without it. DISPLAYS has a tile for this: AUTO TARGET." />
  </label>
{/snippet}

{#snippet voiceSlide()}
  <VoiceSettings />
{/snippet}

{#snippet appSlide()}
  {@render slider('App zoom', 'uiZoom', 0.5, 2, 0.05)}
  <label>
    <input type="checkbox" checked={calm()} onchange={(event) => setCalm(event.currentTarget.checked)} />
    No animations <Hint text="Lighter on the PC. Counts for the app and the overlay." />
  </label>
  <label>
    <input type="checkbox" checked={sounds} onchange={(event) => remember('sounds', (sounds = event.currentTarget.checked))} />
    Sound effects <Hint text="Every sound that isn't a voice: map, chat, target calls, radio clicks and the warnings about your body, the suffocation alarm too. Wingman and people on the radio stay." />
  </label>
  <label>
    <input type="checkbox" disabled={!sounds} checked={remembered('mapSounds', true)} onchange={(event) => remember('mapSounds', event.currentTarget.checked)} />
    Map sounds <Hint text="The machine you hear when the map flies somewhere by itself." />
  </label>
  {#if flight.done.hidden}<div class="row"><button onclick={() => (did('hidden', false), (jump.tab = 'me'))}>SHOW FIRST FLIGHT AGAIN</button></div>{/if}
  <label>
    <input type="checkbox" checked={settings.intelBottom} onchange={(event) => setSettings({ intelBottom: event.currentTarget.checked })} />
    Intel under the wings <Hint text="In ORG VIEW, instead of in a column on the right. A window higher than wide always has it there." />
  </label>
  <label>
    <input type="checkbox" checked={settings.closeToTray} onchange={(event) => setSettings({ closeToTray: event.currentTarget.checked })} />
    Close to tray <Hint text="The close button hides StarWing; the tray icon's menu quits it." />
  </label>
  <label>
    <input type="checkbox" checked={settings.remote} onchange={(event) => setSettings({ remote: event.currentTarget.checked })} />
    Remote access <Hint text="Opens StarWing in the browser of a phone, tablet or laptop on your own network, for as long as it runs here. A device types the code once; switching this off logs them all out. To lose the browser's bars: on an iPad or iPhone, Share, Add to Home Screen, and open it from there; anywhere else, the full screen button at the top right. If Windows asks, let StarWing use private networks. Radio, settings and sign-in stay on this PC." />
  </label>
  {#if settings.remote && view.remote}
    {#if view.remote.error}
      <Status label="ADDRESS" value={view.remote.error} color="var(--red)" />
    {:else}
      {#each view.remote.addresses as address (address)}
        <div class="open"><Status label="ADDRESS" value={address} color="var(--green)" /></div>
      {:else}
        <Status label="ADDRESS" value="NO LOCAL NETWORK" color="var(--red)" />
      {/each}
      <div class="open"><Status label="CODE" value={view.remote.code.replace(/(...)/, '$1 ')} color="var(--amber)" /></div>
    {/if}
  {/if}
{/snippet}

{#snippet gameSlide()}
  {#if view.local.receiving}
    <Status label="GAME FEED" value="RECEIVING" color="var(--green)" />
  {:else}
    <Status
      label="GAME FEED"
      value={view.local.denied ? 'PASSPHRASE REFUSED' : 'AWAITING 127.0.0.1:2942'}
      color={view.local.denied ? 'var(--red)' : 'var(--grey)'}
    >
      <button onclick={() => call('open_telemetry_setup')}>TELEMETRY SETUP</button>
    </Status>
  {/if}
  {#if view.local.logSource}
    <Status label="GAME LOG" value={view.local.logSource} color="var(--green)" />
  {:else}
    <Status label="GAME LOG" value="NOT FOUND" color="var(--amber)" />
  {/if}
  <input class="path" bind:value={gameLog} placeholder="Auto-detect (or paste the full path to Game.log)"
    title={view.linux ? "Inside your Wine prefix, e.g. ~/Games/star-citizen/drive_c/Program Files/Roberts Space Industries/StarCitizen/LIVE/Game.log" : null}
    onchange={() => setSettings({ gameLog })} />
  <h4 class="label">GAME STRINGS</h4>
  <p>
    Ship, item and place names come from
    <button class="link" onclick={() => openUrl('https://github.com/MrKraken/StarStrings')}>StarStrings by MrKraken</button>,
    checked for updates at every start. StarWing only reads them; your game files stay as they are.
  </p>
  <Status label="BUILD" value={view.strings?.build ?? 'Not downloaded yet'} />
  {#if view.strings?.pending}
    <p class="notice">New strings downloaded ({view.strings.pending}). Restart StarWing to use them.</p>
  {/if}
{/snippet}

{#if credits}<Credits onclose={() => (credits = false)} />{/if}

{#snippet accountSlide()}
  {#if view.session}
    {#if view.origin}<Status label="SERVER" value={view.origin} />{/if}
    <div class="row">
      {#if view.activeOrg}<button onclick={() => call('select_org', { orgId: null })}>CHANGE ORGANIZATION</button>{/if}
      {#if view.origin}
        <button title="Link Discord servers, map Discord roles and create invites (admins)." onclick={() => openUrl(`${view.origin}dashboard`)}>OPEN WEB DASHBOARD</button>
      {/if}
    </div>
    <Pilot />
  {/if}
  <!-- Quote this in bug reports: it's the release tag (lib/store.svelte.js `appVersion`). -->
  <Status label="VERSION" value={version ? `StarWing ${version}` : '–'} />
  <div class="row">
    <button onclick={async () => (report = await call('save_report'))}>SAVE PROBLEM REPORT</button>
    <button onclick={() => (credits = true)}>CREDITS</button>
    <Hint text="A text file in Downloads: version, system, a few settings and any crash notes, without your passphrase, keys or anything about others. Read it, then attach it to your bug report." />
  </div>
  {#if report}<Status label="SAVED TO" value={report} />{/if}
{/snippet}

<div class="slides">
  {@render slide('overlay', view.wayland ? 'COMPANION' : 'OVERLAY', overlaySlide, undefined, view.wayland ? '' : 'The overlay covers the whole monitor, shows only while the game is in front, and lets clicks through.')}
  {#if settings.showOverlay}{@render slide('widgets', 'WIDGETS', widgetsSlide)}{/if}
  {#if !view.wayland}{@render slide('keys', 'HOTKEYS', keysSlide, 'var(--amber)', '"Call out target" (your wing\'s target painter, without one commanders and up) reads the name under the target you have boxed off your screen, only when you press it, and shows it to your wing; pressed with no target boxed it takes the call back. "Use the overlay" lets you click its widgets, Esc hands the game back its focus. Hotkeys work while the game has focus, and the game sees the press too, so pick combinations it doesn\'t use. On Windows a button or hat of a stick, throttle, button box or gamepad works too, also with keys like Shift held. Leave one empty to turn it off. Each frequency can have its own talk key: see RADIO.')}{/if}
  {#if !view.wayland && !view.linux}{@render slide('voice', 'WINGMAN', voiceSlide, 'var(--cyan)', 'Press the talk key, wait for "Listening" and say one thing: "lights off", "route to Lorville", "open map", "status report". Windows recognizes it on this PC. Buttons in the game need Game Telemetry Actions on; it never fires weapons or ejects.')}{/if}
  {@render slide('app', 'APP', appSlide)}
  {@render slide('game', 'GAME', gameSlide, 'var(--cyan)')}
  {@render slide('account', 'ACCOUNT', accountSlide, 'var(--green)')}
</div>

<style>
  .row.framed > span:first-child:has(.bare) {
    width: 190px;
  }
  .bare {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  /* Grey, but the switch in it still works. */
  .off {
    filter: grayscale(1);
    opacity: 0.55;
  }
  .slides {
    display: flex;
    gap: 6px;
    height: 100%;
    overflow-x: auto;
  }
  .slides > :global(.share) {
    min-width: 280px;
  }
  .open {
    user-select: text;
    -webkit-user-select: text;
  }
  h4 {
    margin: 10px 0 2px;
  }
  .path {
    width: 100%;
    margin: 2px 0 4px;
  }
  .row.framed {
    display: flex;
    align-items: stretch;
    gap: 0;
    margin: 4px 0;
  }
  .row.framed > span:first-child {
    width: 140px;
  }
  .limit {
    flex: 1;
    min-width: 0;
  }
  .value {
    color: var(--amber);
    width: 52px;
  }
  .widget {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 26px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.15);
  }
  .mode {
    padding: 0 7px;
    font-size: 12px;
  }
  p {
    margin: 2px 0 4px;
  }
  .notice {
    color: var(--amber);
  }
  .link {
    all: unset;
    color: var(--amber);
    text-decoration: underline;
    cursor: pointer;
  }
</style>
