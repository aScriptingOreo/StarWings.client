<script>
  import RequestInfo from './RequestInfo.svelte';
  import Rich from '../hud/Rich.svelte';
  import Section from '../hud/Section.svelte';
  import Tag from '../hud/Tag.svelte';
  import { board } from '../lib/board.svelte.js';
  import { askFor, blueprintMenu } from '../lib/dialogs.svelte.js';
  import { goods } from '../lib/goods.svelte.js';
  import { nav } from '../lib/nav.svelte.js';
  import { requestState } from '../lib/requests.js';

  // Craft requests: what members want made, in which quality, and who is on it.
  let recipes = $derived(goods().recipes);
  let you = $derived(board.data.you);
  const ORDER = { open: 0, taken: 1, declined: 2, done: 3 };
  let requests = $derived(board.of('request').sort((a, b) => (b.targetId === you) - (a.targetId === you) || ORDER[a.state] - ORDER[b.state] || b.at - a.at));
  let picked = $state('');
  nav('request', () => picked, (was) => (picked = was));
  let open = $derived(requests.find((one) => one.id === picked));
  const nameOf = (id) => recipes.get(id)?.text.name ?? id;
  const wants = ({ quality, parts }) => (parts ? 'set qualities' : quality ? `quality ${quality}+` : 'any quality');
</script>

<div class="bar"><button class="main" onclick={() => askFor()}>+ REQUEST A CRAFT</button></div>
<Section title="CRAFT REQUESTS" hint="Click one for what it takes and who has it. Right-click for its recipe, or to put its materials on your shopping list.">
  {#snippet stats()}{requests.filter((one) => one.state === 'open' || one.state === 'taken').length} open{/snippet}
  {#each requests as one (one.id)}
    {@const [color, says] = requestState(one, you)}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="row" class:faded={one.state === 'done'} onclick={() => (picked = one.id)} oncontextmenu={(event) => recipes.has(one.item) && blueprintMenu(event, recipes.get(one.item), one.parts)}>
      <button class="name" title="What it takes and who has it">{#if one.qty > 1}{one.qty}×&nbsp;{/if}<Rich text={nameOf(one.item)} /></button>
      <span>for {one.authorId === you ? 'you' : one.author}</span>
      <span class="dim">{wants(one)}</span>
      <span class="grow dim">{one.note ?? ''}</span>
      <Tag text={says} {color} size={11} />
    </div>
  {:else}
    <p class="dim">No requests. Press the button, or right-click a blueprint in DATABASE › BLUEPRINTS or CRAFTING.</p>
  {/each}
</Section>
{#if open}<RequestInfo request={open} onclose={() => (picked = '')} />{/if}

<style>
  .bar {
    margin: 4px 0;
  }
  .main {
    background: var(--orange);
    color: #000;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 14px;
    padding: 4px;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
    font-size: 15px;
    cursor: pointer;
  }
  .row:hover {
    background: rgba(255, 153, 0, 0.1);
  }
  .name,
  .name:hover:not(:disabled),
  .name:active:not(:disabled) {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--white);
    text-align: left;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .faded {
    opacity: 0.5;
  }
  .dim {
    color: var(--grey);
  }
  p {
    margin: 4px;
    font-size: 13px;
  }
</style>
