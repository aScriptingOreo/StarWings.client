<script module>
  import { app, nameOf } from '../lib/store.svelte.js';
  import { clock } from '../lib/clock.svelte.js';
  import { watcher } from '../lib/alerts.js';
  import { timers } from '../lib/timers.svelte.js';
  import { marks } from '../lib/marks.svelte.js';
  import { dropsOf, missionPack, missionsFor, percent } from '../lib/missions.svelte.js';
  import { plain } from '../lib/markup.js';
  import { hhmm } from '../lib/hud.js';
  import { elsewhere, mark } from '../lib/board.js';
  import { board, followBoard } from '../lib/board.svelte.js';
  import { called } from '../lib/map.js';
  import { groundMap } from '../lib/ground.svelte.js';

  // One watcher per window, so hiding and showing the widget doesn't repeat old plates.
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
  // Marks the org put on the map, and notes about the server you're on; the map's files are only read once there is one.
  let orders = $derived.by(() => {
    if (!board.data.you) return null;
    const shard = app.view.local.presence.shard;
    const marks = [...board.of('marker'), ...board.of('note').filter((note) => !elsewhere(note, shard))];
    const map = marks.length ? groundMap(app.view.dataVersion) : null;
    return marks.map((entry) => {
      const name = map && called(map, entry.item);
      return { ...entry, ...mark(entry), where: map ? (name && plain(name)) : undefined };
    });
  });
  $effect.root(() => {
    $effect(followBoard);
    $effect(() => {
      if (Object.values(marks()).includes('want')) missionPack(); // ready before the first contract
    });
    $effect(() => {
      if (app.view) plates = look(app.view, clock.now, { nameOf: (id) => nameOf(app.view.wing, id), wanted, timers: timers.list, orders });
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
        <div class="alert">{#if plate.stamp}<small>{hhmm(plate.stamp)}</small>{/if}<Tag text={plate.tag ?? 'ALERT'} color={plate.color} size={13} /><span>{plate.text}</span></div>
      </Panel>
    {/each}
  </div>
{:else if mode === 'layout'}
  <Notice text="WARNINGS AND ORDERS SHOW HERE FOR A FEW SECONDS" color="var(--grey)" {background} />
{/if}

<style>
  .alerts {
    display: grid;
    gap: 4px;
    width: max-content;
    max-width: 640px;
  }
  .alert span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  small {
    color: var(--grey);
    font-size: 15px;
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
