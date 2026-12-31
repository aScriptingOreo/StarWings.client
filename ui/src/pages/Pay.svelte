<script>
  import Section from '../hud/Section.svelte';
  import { pay, recount } from '../lib/pay.svelte.js';
  import { hourly } from '../lib/pay.js';
  import { spent } from '../lib/recap.js';

  /** What you make an hour, from your balance as the game says it. */
  let count = $derived(pay.count);
  let rate = $derived(hourly(count));
  const money = (value) => value.toLocaleString('en-US');
</script>

{#if count}
  <Section title="aUEC / HOUR" accent="var(--green)" hint="What came in minus what went out, over the time you were in game. It counts every change of your balance, transfers and new ships too, and starts anew after three hours without the game or with COUNT ANEW. Your balance stays on your own devices.">
    <div class="pay">
      <b class="rate" class:bad={rate < 0} class:early={rate == null}>{rate == null ? 'COUNTING…' : `${rate > 0 ? '+' : ''}${money(rate)}`}</b>
      {#each [['IN', money(count.earned)], ['OUT', money(count.spent)], ['BALANCE', money(count.last)], ['TIME IN GAME', spent(count.played / 60_000)]] as [label, value] (label)}
        <div><span class="label">{label}</span><b>{value}</b></div>
      {/each}
      <button onclick={recount}>COUNT ANEW</button>
    </div>
  </Section>
{/if}

<style>
  .pay {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 26px;
    align-items: center;
  }
  .pay div {
    display: grid;
  }
  .rate {
    min-width: 5em;
    color: var(--green);
    font-size: 34px;
    line-height: 1;
  }
  .rate.bad {
    color: var(--red);
  }
  .rate.early {
    color: var(--grey);
  }
  button {
    margin-left: auto;
  }
</style>
