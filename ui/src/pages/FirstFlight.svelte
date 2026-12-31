<script>
  // ME, until it's done or put away: what StarWing has and how to get at it, ticking itself off (lib/flight.svelte.js).
  import Section from '../hud/Section.svelte';
  import { did, flight } from '../lib/flight.svelte.js';
  import { jump } from '../lib/missions.svelte.js';
  import { hotkeyText } from '../lib/radio.js';
  import { radio } from '../lib/radio.svelte.js';
  import { app, remote } from '../lib/store.svelte.js';

  let view = $derived(app.view);
  const key = (id) => hotkeyText(view.settings.hotkeys[id]);
  const press = (id, does) => (key(id) ? `${key(id)} ${does}` : `Set a key under SETTINGS, HOTKEYS: it ${does}`);
  let steps = $derived(
    [
      view.activeOrg && ['org', 'See your wing', 'Everybody with their ship, health and place, as it happens.', 'org', 'ORG VIEW'],
      !remote && !view.wayland && ['overlay', 'Use the overlay', `It lies over the game and lets your clicks through. ${press('interact', 'makes it clickable, Esc gives the game back.')}`, 'settings', 'SETTINGS'],
      view.activeOrg && ['chat', 'Say something', `In ORG VIEW, or in game: ${press('chat', 'opens the chat.')} @Name calls someone.`, 'org', 'ORG VIEW'],
      ['map', 'Find yourself on the map', 'You, your wing, every place and its ores. Right-click a place to go there or send the others.', 'map', 'MAP'],
      !remote && ['radio', 'Tune in the radio', `Push to talk next to Discord, across its channels. ${key('radio') ? `Hold ${key('radio')} to talk.` : ''}`, 'radio', 'RADIO'],
      ['fleet', 'Park your ships', view.activeOrg ? "Add them or import your hangar. Together they are your org's fleet." : 'Add them or import your hangar.', 'fleet', 'FLEET'],
    ]
      .filter(Boolean)
      .map(([id, title, text, tab, where]) => ({ id, title, text, tab, where, done: Boolean(flight.done[id] || (id === 'radio' && radio.channels.length) || (id === 'fleet' && Object.keys(view.settings.fleet ?? {}).length)) })),
  );
  let left = $derived(steps.filter((step) => !step.done).length);
</script>

{#if left && !flight.done.hidden}
  <Section title="FIRST FLIGHT" accent="var(--green)">
    {#snippet stats()}{steps.length - left} of {steps.length}{/snippet}
    {#snippet actions()}<button title="SETTINGS, APP brings it back" onclick={() => did('hidden')}>HIDE</button>{/snippet}
    <ol>
      {#each steps as step (step.id)}
        <li class:done={step.done}>
          <span class="box" aria-hidden="true">{#if step.done}<svg viewBox="0 0 16 16"><polyline points="3,8.5 6.5,12 13,4.5" /></svg>{/if}</span>
          <div><b>{step.title}</b>{#if !step.done}<p>{step.text}</p>{/if}</div>
          {#if step.done}<span class="ok">DONE</span>{:else}<button onclick={() => (jump.tab = step.tab)}>{step.where}</button>{/if}
        </li>
      {/each}
    </ol>
    <p class="tip">Right-click things: tabs, places on the map, blueprints, materials and servers all have more to offer.</p>
  </Section>
{/if}

<style>
  ol {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(380px, 100%), 1fr));
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 6px 8px;
    border: 1px solid var(--line);
    border-left: 3px solid var(--orange);
  }
  li > div {
    flex: 1;
    min-width: 0;
  }
  li.done {
    align-items: center;
    border-left-color: var(--green);
  }
  b {
    font-size: 17px;
    font-weight: 600;
    color: var(--white);
  }
  .done b {
    color: var(--grey);
  }
  p {
    margin: 2px 0 0;
    font-size: 14px;
    color: var(--amber);
  }
  .tip {
    margin-top: 6px;
    color: var(--orange);
  }
  .box {
    flex: none;
    width: 20px;
    height: 20px;
    border: 2px solid var(--orange);
  }
  .done .box {
    border-color: var(--green);
    background: var(--green);
  }
  svg {
    display: block;
    width: 16px;
    fill: none;
    stroke: #000;
    stroke-width: 2.5;
  }
  .ok {
    color: var(--green);
    font-size: 13px;
  }
  button {
    flex: none;
  }
</style>
