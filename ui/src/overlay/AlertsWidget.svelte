<script module>
  import { app, nameOf } from '../lib/store.svelte.js';
  import { clock } from '../lib/clock.svelte.js';
  import { watcher } from '../lib/alerts.js';
  import { timers } from '../lib/timers.svelte.js';
  import { marks } from '../lib/marks.svelte.js';
  import { dropsOf, missionPack, missionsFor, percent } from '../lib/missions.svelte.js';
  import { plain } from '../lib/markup.js';

  // One watcher per window: every visor strip shows the same plates (see lib/clock.svelte.js).
  const look = watcher();
  let plates = $state.raw([]);
  // Contracts are only looked up while something is wanted, so the overlay loads the pack no sooner.
  function wanted(title) {
    const pack = Object.values(marks()).includes('want') ? missionPack() : null;
    const drops = new Map();
    for (const mission of pack ? missionsFor(pack, title) : []) {
      for (const drop of dropsOf(pack, mission)) if (marks()[drop.id] === 'want') drops.set(drop.id, `${plain(drop.name)} ${percent(drop.share * (drop.chance ?? 1))}`);
    }
    return [...drops.values()];
  }
  $effect.root(() => {
    $effect(() => {
      if (Object.values(marks()).includes('want')) missionPack(); // ready before the first contract
    });
    $effect(() => {
      if (app.view) plates = look(app.view, clock.now, { nameOf: (id) => nameOf(app.view.wing, id), wanted, timers: timers.list });
    });
  });
</script>

<script>
  import Panel from '../hud/Panel.svelte';
  import Tag from '../hud/Tag.svelte';
  import Notice from '../hud/Notice.svelte';

  /** Warnings from lib/alerts.js, each up for a few seconds. */
  let { background, mode } = $props();
</script>

{#if plates.length}
  <div class="alerts">
    {#each plates.slice(0, 4) as plate (plate.key)}
      <Panel accent={plate.color} {background}>
        <div class="alert"><Tag text="警告 ALERT" color={plate.color} size={13} /><span>{plate.text}</span></div>
      </Panel>
    {/each}
  </div>
{:else if mode === 'layout'}
  <Notice text="WARNINGS SHOW HERE FOR A FEW SECONDS" color="var(--grey)" {background} />
{/if}

<style>
  .alerts {
    display: grid;
    gap: 4px;
    width: max-content;
    max-width: 640px;
  }
  .alert {
    display: flex;
    align-items: center;
    gap: 10px;
    white-space: nowrap;
    font-size: 20px;
    color: var(--white);
  }
</style>
