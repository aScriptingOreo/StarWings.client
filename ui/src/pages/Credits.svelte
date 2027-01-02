<script>
  import Modal from '../hud/Modal.svelte';
  import { openUrl } from '../lib/store.svelte.js';

  /** Everyone whose work StarWing stands on. Whoever's data or code comes in gets a line here. */
  let { onclose } = $props();
  const GROUPS = {
    'DATA AND TEXT': [
      ['Citizen Starter Guide', "CMDR Quattro's fit checker: what goes in which ship (CARGO FIT)", 'https://citizen-starter-guide.com/what-fits-in-star-citizen-ships/'],
      ['UEX', 'Shops, prices, cargo sizes and the marketplace, reported by players', 'https://uexcorp.space'],
      ['StarStrings', "MrKraken's ship, item and place names", 'https://github.com/MrKraken/StarStrings'],
      ['FleetYards', "Models of ships that aren't in the game yet, and the hangar format we import and export", 'https://fleetyards.net'],
      ['Roberts Space Industries', 'The ship matrix: which ships are still to come', 'https://robertsspaceindustries.com/ship-matrix'],
    ],
    'TOOLS AND IDEAS': [
      ['StarBreaker', "diogotr7's reader of the game's files, behind the maps, ships and databases", 'https://github.com/diogotr7/StarBreaker'],
      ['Star Citizen SDK', "Cloud Imperium's telemetry interface", 'https://github.com/cig-oss/starcitizen-sdk'],
      ['Erkul', 'The yardstick our power and damage numbers are checked against', 'https://www.erkul.games'],
      ['nerv-magi', "anomius' console, which the look of StarWing takes after", 'https://github.com/anomius/nerv-magi'],
    ],
    'BUILT WITH': [
      ['Tauri', 'The app around it all', 'https://tauri.app'],
      ['Svelte', 'Everything you see', 'https://svelte.dev'],
      ['three.js', 'Everything in 3D', 'https://threejs.org'],
      ['RNNoise', "The radio's noise suppression, by Xiph.Org, through nnnoiseless", 'https://github.com/jneem/nnnoiseless'],
      ['Barlow', "Jeremy Tribby's typeface, SIL Open Font License", 'https://tribby.com/fonts/barlow/'],
    ],
  };
</script>

<Modal title="Credits" sub="The people and projects StarWing stands on" {onclose}>
  {#each Object.entries(GROUPS) as [title, list] (title)}
    <h4 class="label">{title}</h4>
    {#each list as [name, what, url] (name)}
      <p><button class="link" title={url} onclick={() => openUrl(url)}>{name}</button><span>{what}</span></p>
    {/each}
  {/each}
  <p class="own">And the players who flew, measured and reported what the game doesn't tell. StarWing is an independent fan project, neither endorsed nor supported by Roberts Space Industries or Cloud Imperium Games. Star Citizen and its content belong to them.</p>
</Modal>

<style>
  h4 {
    margin: 10px 0 2px;
  }
  h4:first-child {
    margin-top: 0;
  }
  p {
    display: grid;
    grid-template-columns: 170px 1fr;
    gap: 0 12px;
    margin: 0;
    padding: 3px 0;
    font-size: 14px;
  }
  .link {
    justify-self: start;
    text-align: left;
  }
  .own {
    display: block;
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px solid var(--line);
    font-size: 13px;
  }
</style>
