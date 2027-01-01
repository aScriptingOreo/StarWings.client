<script>
  import { spent } from '../lib/recap.js';
  import { hhmm } from '../lib/hud.js';
  import { sunAt } from '../lib/spot.js';
  import { spotSays, starts } from '../lib/spot.svelte.js';

  /** When the sun next sets (by day) or rises (by night) at a place on `body`, worked out from how far the body has turned. */
  let { place, body, star } = $props();
  let now = $state(Date.now());
  $effect(() => {
    const clock = setInterval(() => (now = Date.now()), 10_000);
    return () => clearInterval(clock);
  });
  // A new `/showlocation` may have measured the body's turn.
  let sun = $derived((spotSays(), sunAt(body, place.at, star.at, starts(), now)));
</script>

{#if sun?.unknown}
  <span class="dim" title="Known once any StarWing player has used /showlocation at a settlement there"><i>SUN</i> not known on {body.text.name} yet</span>
{:else if sun}
  <span><i>{sun.day ? 'DAY' : 'NIGHT'}</i> {#if sun.left == null}the sun never {sun.day ? 'sets' : 'rises'} here{:else}{sun.day ? 'sunset' : 'sunrise'} in {spent(sun.left / 60_000)}, at {hhmm(now + sun.left)}{/if}</span>
{/if}

<style>
  i {
    color: var(--orange);
    font-style: normal;
    font-size: 12px;
  }
  .dim {
    color: var(--grey);
  }
</style>
