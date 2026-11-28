<script>
  import Panel from './Panel.svelte';
  import Tag from './Tag.svelte';
  import { call } from '../lib/store.svelte.js';
  import { serverNow } from '../lib/hud.js';

  /**
   * A wing ready check, drawn as a MAGI vote: one hex per pilot in the game, 承認 READY / 否定 NOT READY,
   * pending ones blink. The verdict stays up for LINGER_MS after the check closes.
   * `controls`: answer buttons, and a call button for commanders and up (`canCall`).
   */
  let { wing, wingId, ownId, canCall = false, controls = false, background, idle = false } = $props();

  const LINGER_MS = 8000;

  let check = $derived(wing?.ready?.[wingId] ?? null);
  let now = $state(Date.now());
  $effect(() => {
    if (!check) return;
    now = serverNow(wing);
    const tick = setInterval(() => (now = serverNow(wing)), 250);
    return () => clearInterval(tick);
  });
  let open = $derived(Boolean(check) && now < check.deadline);
  let shown = $derived(Boolean(check) && now < check.deadline + LINGER_MS);
  // Only pilots in the game vote and count for the verdict. One who voted and then left the
  // game stays; the caller's automatic yes doesn't count when they aren't in the game.
  let pilots = $derived(
    (wing?.members ?? []).filter(
      (member) =>
        (!wing.orgView || member.wingId === wingId) &&
        ((member.connected && member.hud) ||
          (check?.answers?.[member.memberId] !== undefined && check.by !== member.memberId)),
    ),
  );
  let voter = $derived(pilots.some((pilot) => pilot.memberId === ownId));
  let answers = $derived(pilots.map((pilot) => check?.answers?.[pilot.memberId]));
  let verdict = $derived(
    !pilots.length
      ? ['無人 NO PILOTS IN GAME', 'var(--grey)']
      : answers.some((answer) => answer === false)
        ? ['否決 NOT READY', 'var(--red)']
        : answers.every((answer) => answer === true)
          ? ['全員承認 ALL READY', 'var(--green)']
          : open
            ? [`${Math.ceil((check.deadline - now) / 1000)} S`, 'var(--amber)']
            : ['時間切れ TIMEOUT', 'var(--amber)'],
  );
  let mine = $derived(check?.answers?.[ownId]);

  const answer = (ready) => call('comms', { command: { type: 'readyAnswer', ready } });
</script>

{#if shown}
  <div class="ready">
    <Panel accent={verdict[1]} {background}>
      <div class="title">
        <Tag text="審議 READY CHECK" color="var(--orange)" size={13} />
        <span class="line"></span>
        <Tag text={verdict[0]} color={verdict[1]} size={13} />
      </div>
      <div class="votes">
        {#each pilots as pilot, index (pilot.memberId)}
          {@const vote = answers[index]}
          <div class="vote" class:yes={vote === true} class:no={vote === false} class:pending={vote === undefined && open}>
            <span class="kanji">{vote === true ? '承認' : vote === false ? '否定' : '—'}</span>
            <span class="name">{pilot.displayName.toUpperCase()}</span>
          </div>
        {/each}
      </div>
      {#if controls && open && wing?.comms && voter}
        <div class="controls">
          <button class:picked={mine === true} onclick={() => answer(true)}>Ready</button>
          <button class:picked={mine === false} onclick={() => answer(false)}>Not ready</button>
        </div>
      {/if}
    </Panel>
  </div>
{:else if controls && canCall && wing?.comms}
  <button onclick={() => call('comms', { command: { type: 'readyCall' } })}>Call ready check</button>
{:else if idle}
  <div class="muted">No ready check running.</div>
{/if}

<style>
  .ready {
    width: max-content;
    min-width: 260px;
    max-width: 640px;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 5px;
  }
  .line {
    flex: 1;
    min-width: 12px;
    height: 1px;
    background: rgba(255, 153, 0, 0.4);
  }
  .votes {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  /* A flat-topped hex, like the MAGI units' panels. */
  .vote {
    --c: var(--grey);
    width: 92px;
    height: 58px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    clip-path: polygon(14px 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 14px 100%, 0 50%);
    background: color-mix(in srgb, var(--c) 22%, #000);
    border-top: 2px solid var(--c);
  }
  .yes {
    --c: var(--green);
  }
  .no {
    --c: var(--red);
  }
  .pending {
    --c: var(--amber);
    animation: vote-blink 1s steps(1) infinite;
  }
  @keyframes vote-blink {
    50% {
      background: #000;
    }
  }
  .kanji {
    font: 700 20px 'Yu Mincho', 'MS Mincho', serif;
    color: var(--c);
    line-height: 1;
  }
  .name {
    font-size: 11px;
    color: var(--white);
    max-width: 70px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .controls {
    display: flex;
    gap: 6px;
    margin-top: 6px;
  }
  .picked {
    background: var(--orange);
    color: #000;
  }
</style>
