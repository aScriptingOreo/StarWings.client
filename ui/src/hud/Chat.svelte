<script module>
  import { liveFile, mapFile } from '../lib/store.svelte.js';
  import { linkables } from '../lib/links.js';

  // "[Name]" links: FINDER's and VEHICLES' names, loaded once on first need and shared by every chat.
  const linked = $state({ links: null });
  let asked = false;
  function loadLinks() {
    if (asked) return;
    asked = true;
    Promise.all([liveFile('finder').catch(() => null), mapFile('vehicles').catch(() => null)])
      .then(([finder, vehicles]) => (linked.links = linkables(finder, vehicles?.vehicles)))
      .catch((error) => ((asked = false), console.error('chat links', error)));
  }
</script>

<script>
  import Panel from './Panel.svelte';
  import Tag from './Tag.svelte';
  import { app, remote, call, nameOf, recall, keep } from '../lib/store.svelte.js';
  import { logIn } from '../lib/fx.js';
  import { clock } from '../lib/clock.svelte.js';
  import { calling, opened, pieces, suggest } from '../lib/links.js';
  import { callable, ownName } from '../lib/mentions.svelte.js';
  import { openLink } from '../lib/missions.svelte.js';
  import { goal, marking } from '../lib/goal.svelte.js';
  import { hotkeyText } from '../lib/radio.js';
  import { callsReady, chronoCommand, hhmm, readyCommand, seesOrg, serverNow } from '../lib/hud.js';

  /**
   * Wing and org chat. Nothing is stored: lines live in each client's memory until it quits.
   * `wing` is `commsSource(view)`: the wing link, or the local stand-in (`local`) when nothing
   * relays chat, where lines and "/c" still work but only you see them.
   * `fade` (the passive overlay) only shows lines from the last FADE_MS; `input` adds the box;
   * `focus` changes (the chat hotkey) put the cursor in it. `up`: the box sits at the bottom and
   * lines grow upward (widget low on screen); otherwise the box is on top and lines grow down.
   * `fill`: as tall as its place, the box fixed at the bottom and the lines scrolling above it.
   */
  let { wing, input = false, fade = false, background, focus = 0, max = 12, hint = null, up = true, fill = false } = $props();

  const FADE_MS = 15_000;

  let chosen = $state(recall('chatChannel', 'wing'));
  $effect(() => keep('chatChannel', chosen));
  // Without a wing there is only the org.
  let channel = $derived(app.view?.activeOrg?.wingId ? chosen : 'org');
  /** `[name, color]` of the wing a line is from: whoever watches the org gets every wing's. */
  const wingOf = (id) => {
    const found = wing?.wings?.find((one) => one.id === id);
    const name = found?.name.toUpperCase() ?? 'WING';
    return [name.length > 14 ? `${name.slice(0, 13)}…` : name, found?.color ?? 'var(--cyan)'];
  };
  let draft = $state('');
  let box = $state();

  // Shared clock (lib/clock.svelte.js): lines fade on the same second as everything else.
  let now = $derived(fade ? clock.now + (wing?.clockOffset ?? 0) : 0);
  let lines = $derived.by(() => {
    const recent = (wing?.chat ?? []).filter((line) => !fade || now - line.at < FADE_MS).slice(-max);
    return up ? recent : recent.toReversed();
  });

  $effect(() => {
    if (focus && box) box.focus();
  });

  // Autocomplete for "/c": suggestions for what's typed so far; Tab (or Enter on an
  // unfinished command) takes the highlighted one, arrows move the highlight.
  let mayOrg = $derived(!wing?.local && seesOrg(app.view?.activeOrg?.role));
  let commands = $derived([
    ['/ready', 'answer READY (no check running: call one, commanders and up)'],
    ['/hold', 'answer NOT READY'],
    ...(app.view?.activeOrg ? [['/mark', 'keep where you stand as a map note: /mark its name']] : []),
    ...(goal.target ? [['/nav off', `stop leading the way to ${goal.target.name}`]] : []),
    ['/c 90', 'arm a countdown (seconds, m:ss or h:mm:ss)'],
    ['/c go', 'start'],
    ['/c stop', 'pause'],
    ['/c reset', 'back to the start'],
    ['/c clear', 'forget it'],
    ...(mayOrg ? [['/c 90 org', 'arm the org-wide timer'], ['/c go org', 'start the org timer'], ['/c stop org', 'pause the org timer']] : []),
  ]);
  // "[" starts a link: suggestions from everything FINDER and VEHICLES name, partial words in any order.
  let link = $derived(opened(draft));
  $effect(() => {
    if (link || lines.some((line) => line.text.includes('['))) loadLinks();
  });
  // "@" calls someone: their app plays a sound.
  let names = $derived(callable(app.view));
  let me = $derived(ownName(app.view));
  let someone = $derived(link || wing?.local ? null : calling(draft, names.filter((name) => name !== me)));
  // `[label, help, completed draft]`
  let suggestions = $derived(
    link
      ? suggest(linked.links ?? new Map(), link.query).map((found) => [found.name, found.kind, `${draft.slice(0, link.at)}[${found.name}] `])
      : someone
        ? someone.names.map((name) => [`@${name}`, 'plays a sound for them', `${draft.slice(0, someone.at)}@${name} `])
      : draft.startsWith('/')
        ? commands.filter(([command]) => command.startsWith(draft.toLowerCase()) && command !== draft).map(([command, help]) => [command, help, command.startsWith('/c 90') ? '/c ' : command === '/mark' ? '/mark ' : command])
        : [],
  );
  // Links open tabs in the main window only; the overlay shows them coloured.
  const clickable = location.hash !== '#overlay';
  let picked = $state(0);
  $effect(() => {
    void suggestions.length;
    picked = 0;
  });

  // A local-only line under the box: /c usage or a refusal. Never sent.
  let notice = $state(null);
  let noticeTimer;
  function tell(text) {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = null), 5000);
  }

  // "/c 90" is a template: completing it leaves "/c " for the time to be typed.
  function complete() {
    const [, , next] = suggestions[picked] ?? [];
    if (next) draft = next;
  }

  function send() {
    const text = draft.trim();
    if (!text) return;
    // "/ready", "/hold", or a plain "r" / "hold" answers the wing's ready check.
    const vote = readyCommand(text);
    if (vote) {
      const org = app.view?.activeOrg;
      const check = wing?.ready?.[org?.wingId];
      const linked = wing?.comms && !wing.local;
      if (linked && check && serverNow(wing) < check.deadline) {
        call('comms', { command: { type: 'readyAnswer', ready: vote.ready } });
      } else if (!vote.said) {
        if (!(linked && vote.ready && callsReady(org?.role))) return tell('NO READY CHECK RUNNING');
        call('comms', { command: { type: 'readyCall' } });
      }
      if (!vote.said) {
        draft = '';
        notice = null;
        return;
      }
    }
    // "/mark <name>" keeps where you stand as a note, once you typed /showlocation; "/nav off" ends the way to a goal.
    const named = /^\/mark(?:\s+(.*))?$/i.exec(text);
    if (named) {
      if (remote) return tell('MARK YOUR POSITION ON YOUR PC');
      const { exactSpot, hotkeys } = app.view.settings;
      if (!exactSpot && !hotkeys.locate) return tell('SWITCH EXACT POSITION ON IN THE MAP TAB FIRST');
      marking.start((named[1] ?? '').slice(0, 120));
      draft = '';
      return tell(exactSpot ? 'NOW TYPE /showlocation IN THE GAME CHAT' : `NOW PRESS ${hotkeyText(hotkeys.locate)} IN GAME, PASTE IN CHAT, ENTER`);
    }
    if (/^\/nav off$/i.test(text)) {
      goal.stop();
      draft = '';
      return;
    }
    // "/c ..." drives the chronometer instead of chatting.
    const command = chronoCommand(text);
    if (command?.error) return suggestions.length ? complete() : tell(command.error);
    if (command?.scope === 'org' && !mayOrg) {
      return tell(wing?.local ? 'NOT LINKED: THE ORG TIMER NEEDS THE WING LINK' : 'ONLY OPS AND UP SET THE ORG TIMER');
    }
    if (command) call('comms', { command: { type: 'chrono', ...command } });
    else call('comms', { command: { type: 'chat', channel, text } });
    draft = '';
    notice = null;
  }

  function keydown(event) {
    // Enter on an open "[..." or "@..." takes the highlighted one instead of sending half of it.
    if (event.key === 'Enter' && (link || someone) && suggestions.length) return complete();
    if (event.key === 'Enter') return send();
    if (!suggestions.length) return;
    if (event.key === 'Tab') {
      event.preventDefault();
      complete();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      // Low on screen the list stacks upward, so "up" moves to the next one.
      const step = (event.key === 'ArrowUp') === up ? 1 : -1;
      picked = (picked + step + suggestions.length) % suggestions.length;
    }
  }

  const CHANNELS = { org: ['ORG', 'var(--amber)'], local: ['LOCAL', 'var(--grey)'] };
</script>

{#snippet field()}
  {#if input}
    <div class="field" class:up>
      <div class="input">
        {#if wing?.local}
          <span class="channel local" title="Nothing relays chat right now: only you see these">LOCAL</span>
        {:else}
          <button class="channel" title={app.view?.activeOrg?.wingId ? 'Switch between your wing and the whole org' : 'You have no wing yet: this goes to the whole org'}
            disabled={!app.view?.activeOrg?.wingId} onclick={() => (chosen = channel === 'wing' ? 'org' : 'wing')}>{channel === 'wing' ? wingOf(app.view.activeOrg.wingId)[0] : 'ORG'} ⇄</button>
        {/if}
        <input bind:this={box} bind:value={draft} maxlength="200" onkeydown={keydown}
          placeholder={wing?.local ? 'Only you see this (no wing link) · /c timer · [ link' : 'Message (not stored) · @ call · /c timer · [ link'} />
      </div>
      {#if suggestions.length}
        <div class="suggestions">
          {#each suggestions as [command, help], index (command + help)}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <div class="suggestion" class:picked={index === picked}
              onmousedown={(event) => event.preventDefault()}
              onclick={() => {
                picked = index;
                complete();
                box?.focus();
              }}>
              <span class="command">{command}</span><span class="help">{help}</span>
            </div>
          {/each}
        </div>
      {/if}
      {#if notice}<div class="hint notice">{notice}</div>
      {:else if hint}<div class="hint">{hint}</div>{/if}
    </div>
  {/if}
{/snippet}

{#if lines.length || input}
  <div class="chat" class:fill>
    <Panel accent={wing?.local ? 'var(--grey)' : 'var(--cyan)'} {background}>
      <div class="title">
        <Tag text="COMMS" color="var(--cyan)" size={13} />
        <span class="line"></span>
        {#if wing?.local}<Tag text="LOCAL ONLY" color="var(--grey)" size={11} />{/if}
      </div>
      {#if !up}{@render field()}{/if}
      <div class="lines"><div>
      {#each lines as line (line.at + line.memberId + line.text)}
        {@const [tag, color] = CHANNELS[line.channel] ?? wingOf(line.wingId)}
        <div class="entry" class:fading={fade} in:logIn>
          <!-- Server time, put on this PC's clock like the event feed. -->
          <span class="stamp">{hhmm(line.at - (wing?.clockOffset ?? 0))}</span>
          <Tag text={tag} {color} size={10} />
          <span class="who">{(line.name ?? nameOf(wing, line.memberId)).toUpperCase()}</span>
          <span class="text">{#each pieces(line.text, linked.links, names) as piece, at (at)}{#if piece.name}<span class="called" class:me={piece.name === me}>{piece.text}</span>{:else if !piece.link}{piece.text}{:else if clickable}<button class="link" title="{piece.link.kind}: open in {piece.link.vehicle ? 'VEHICLES' : 'FINDER'}" onclick={() => openLink(piece.link)}>[{piece.text}]</button>{:else}<span class="link">[{piece.text}]</span>{/if}{/each}</span>
        </div>
      {/each}
      </div></div>
      {#if up}{@render field()}{/if}
    </Panel>
  </div>
{/if}

<style>
  .chat {
    min-width: 300px;
    max-width: 520px;
  }
  .fill {
    max-width: none;
    height: 100%;
  }
  .fill > :global(.panel) {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    margin: 0;
  }
  /* Reversed, a list scrolls from its end: the newest line stays in view, also while it grows, unless you scrolled up. */
  .fill .lines {
    display: flex;
    flex-direction: column-reverse;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 3px;
  }
  .line {
    flex: 1;
    height: 1px;
    background: rgba(0, 230, 255, 0.35);
  }
  .entry {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 14px;
  }
  /* On the passive overlay a line holds, then fades out over its last few seconds. */
  .fading {
    animation: chat-fade 15s linear forwards;
  }
  @keyframes chat-fade {
    80% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }
  .who {
    color: var(--white);
    white-space: nowrap;
  }
  .text {
    color: var(--amber);
    overflow-wrap: anywhere;
  }
  .called {
    color: var(--white);
  }
  .called.me {
    padding: 0 4px;
    background: var(--amber);
    color: #000;
  }
  .link {
    display: inline;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--cyan);
    font: inherit;
    text-align: left;
  }
  button.link:hover {
    text-decoration: underline;
  }
  /* The box, its suggestions and hints; low on screen they stack upward, toward the lines. */
  .field {
    display: flex;
    flex-direction: column;
    margin: 0 0 4px;
  }
  .field.up {
    flex-direction: column-reverse;
    margin: 4px 0 0;
  }
  .input {
    display: flex;
    gap: 4px;
  }
  .input input {
    flex: 1;
  }
  .channel {
    padding: 0 8px;
    min-width: 52px;
  }
  .channel.local {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--grey);
    border: 1px solid var(--grey);
    font-size: 12px;
  }
  .suggestions {
    display: flex;
    flex-direction: column;
    margin: 3px 0;
    border-inline-start: 2px solid var(--amber);
  }
  .field.up .suggestions {
    flex-direction: column-reverse;
  }
  .suggestion {
    display: flex;
    gap: 10px;
    padding: 1px 6px;
    cursor: pointer;
    font-size: 13px;
  }
  .suggestion.picked {
    background: rgba(255, 196, 0, 0.18);
  }
  .command {
    color: var(--white);
    min-width: 90px;
  }
  .help {
    color: var(--grey);
  }
  .hint {
    margin-top: 3px;
    color: var(--grey);
    font-size: 11px;
    letter-spacing: 0.06em;
  }
  .notice {
    color: var(--amber);
  }
</style>
