<script module>
  import { app, nameOf } from '../lib/store.svelte.js';
  import { clock } from '../lib/clock.svelte.js';
  import { limitsOf, towards, watcher } from '../lib/alerts.js';
  import { chatLines } from '../lib/mentions.svelte.js';
  import { timers } from '../lib/timers.svelte.js';
  import { marks } from '../lib/marks.svelte.js';
  import { dropsOf, missionPack, missionsFor, percent } from '../lib/missions.svelte.js';
  import { plain } from '../lib/markup.js';
  import { hhmm } from '../lib/hud.js';
  import { elsewhere, mark } from '../lib/board.js';
  import { board, followBoard } from '../lib/board.svelte.js';
  import { called, ordered, resolve } from '../lib/map.js';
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
      const name = map && (entry.kind === 'marker' ? ordered : called)(map, entry.item);
      return { ...entry, ...mark(entry), where: map ? (name && plain(name)) : undefined };
    });
  });
  const placed = (map, presence, code = presence?.placeCode) => resolve(map, code, { jurisdiction: presence?.jurisdiction });
  // Your own wing in game, and which of their jumps end where you are. While you jump yourself nobody is on the way to you.
  let mates = $derived.by(() => {
    const { wing, activeOrg, ownId, local, dataVersion, settings } = app.view;
    if (!limitsOf(settings).mates || wing?.connection !== 'connected') return [];
    const others = wing.members.filter((one) => one.memberId !== ownId && one.connected && one.hud && !(wing.orgView && one.wingId !== activeOrg?.wingId));
    const map = others.length ? groundMap(dataVersion) : null;
    if (!map) return [];
    const { presence, hud } = local;
    const here = hud && !hud.jump ? placed(map, presence) : null;
    return others.map(({ memberId, displayName, hud: { jump }, presence: theirs }) => {
      const from = placed(map, theirs);
      const same = !(presence.shard && theirs?.shard && theirs.shard !== presence.shard);
      const to = jump && same ? resolve(map, jump.to ?? theirs?.qtCode, { system: from?.system }) : null;
      return { id: memberId, name: displayName, way: towards(map, here, to), eta: jump?.eta, system: same ? from?.system : null, shard: theirs?.shard };
    });
  });
  let you = $derived({ shard: app.view.local.presence.shard, system: mates.length ? placed(groundMap(app.view.dataVersion), app.view.local.presence)?.system : null });
  $effect.root(() => {
    $effect(followBoard);
    $effect(() => {
      if (Object.values(marks()).includes('want')) missionPack(); // ready before the first contract
    });
    $effect(() => {
      if (app.view) plates = look(app.view, clock.now, { nameOf: (id) => nameOf(app.view.wing, id), wanted, timers: timers.list, orders, mates, you, chat: chatLines(app.view) });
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
      <Panel accent={plate.color} background={plate.loud ? plate.color : background}>
        <div class="alert" class:loud={plate.loud}>{#if plate.stamp}<small>{hhmm(plate.stamp)}</small>{/if}{#if !plate.loud}<Tag text={plate.tag ?? 'ALERT'} color={plate.color} size={13} />{/if}<span>{plate.text}</span></div>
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
  .alert.loud {
    padding: 6px 10px;
    color: #000;
    font-size: 40px;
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
