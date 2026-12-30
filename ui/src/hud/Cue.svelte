<script>
  import { state as hudState, health, mode } from '../lib/hud.js';
  import { change, dress, PLATES, MODE_KANJI } from '../lib/fx.js';
  import { quiet } from '../lib/move.js';

  /**
   * What just happened to a pilot, over whatever shows them (lib/fx.js `change`): a status plate for
   * coming online, in game, offline, a mode change, damage, healing, going down and getting up; a lit
   * frame for a new wing. `line`: over one line of a list, beside the name, so it says who.
   * Nothing without an `id`.
   */
  let { id, hud, status = '', wing, line = false } = $props();

  let [label, accent] = $derived(hudState(hud, status));
  let now = $derived({ status, inGame: Boolean(hud), wing, mode: mode(hud), health: hud ? health(hud) : null, life: hud?.life ?? null });
  let cue = $state(null); // a new object replays the animation
  let first = true;
  $effect(() => {
    const kind = id && change(id, now);
    // A fold or tab switch remounts these: no stale news then (a fold plays its own plates). Coming back
    // into a filtered list is no news about health either.
    if (kind && !quiet() && !(first && ['hurt', 'healed', 'down', 'up', 'mode'].includes(kind))) cue = { kind };
    first = false;
  });
  let [text, kanji, color] = $derived(
    cue?.kind === 'mode' ? [label, MODE_KANJI[mode(hud)], accent] : cue?.kind === 'down' ? [label, PLATES.down[1], PLATES.down[2]] : (PLATES[cue?.kind] ?? []),
  );
</script>

{#key cue}
  {#if cue?.kind === 'moved'}
    <div class="cue" class:line style:--c="var(--orange)"><span>REASSIGNED</span></div>
  {:else if cue}
    <div class="plate {cue.kind}" class:line style:--c={color} use:dress={[text, kanji]} onanimationend={(event) => event.animationName === 'plate-wipe-out' && (cue = null)}></div>
  {/if}
{/key}

<style>
  .cue {
    position: absolute;
    inset: -5px -8px;
    z-index: 3;
    pointer-events: none;
    animation: cue-edge 1600ms ease-out both;
    animation-delay: 450ms; /* once the card has wiped in at its new spot (lib/move.js) */
  }
  .cue.line {
    inset: 0;
  }
  .cue span {
    position: absolute;
    right: 6px;
    bottom: 4px;
    padding: 0 10px;
    background: var(--c);
    color: #000;
    font-size: 12px;
    letter-spacing: 0.12em;
    clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%);
    animation: cue-tag 1600ms ease-out both;
    animation-delay: inherit;
  }
  @keyframes cue-edge {
    from {
      box-shadow: inset 0 0 0 1px var(--c);
    }
    to {
      box-shadow: inset 0 0 0 1px transparent;
    }
  }
  @keyframes cue-tag {
    0% {
      opacity: 0;
    }
    10%,
    75% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }
</style>
