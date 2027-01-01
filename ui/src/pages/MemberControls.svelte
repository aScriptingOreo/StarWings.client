<script>
  import Tag from '../hud/Tag.svelte';
  import { app, orgAct } from '../lib/store.svelte.js';
  import { ROLE_COLORS, ROLE_LABELS, seesOrg } from '../lib/hud.js';

  /** Role badge plus the wing controls the viewer is allowed to use on `member`. */
  let { details, member } = $props();

  let you = $derived(details.you);
  const assign = (wingId) =>
    orgAct({ type: 'assign', discordId: member.discordId, wingId });
  let commander = $derived(
    you.role === 'commander' && member.role !== 'admin' && member.discordId !== you.discordId,
  );
  let wing = $derived(details.wings.find((one) => one.id === member.wingId));
  let paints = $derived(wing?.painter === member.memberId);
  let picks = $derived(wing && (seesOrg(you.role) || (you.role === 'commander' && you.wingId === wing.id)));
</script>

<div class="controls">
  {#if member.role !== 'member'}<Tag text={ROLE_LABELS[member.role]} color={ROLE_COLORS[member.role]} />{/if}
  {#if you.role === 'admin' || (you.role === 'ops' && member.role !== 'admin')}
    <select value={member.wingId ?? ''} onchange={(event) => assign(event.currentTarget.value || null)}>
      <option value="">Unassigned</option>
      {#each details.wings as wing (wing.id)}<option value={wing.id}>{wing.name}</option>{/each}
    </select>
  {:else if commander && !member.wingId && you.wingId}
    <button onclick={() => assign(you.wingId)}>ADD TO MY WING</button>
  {:else if commander && member.wingId && member.wingId === you.wingId}
    <button onclick={() => assign(null)}>REMOVE FROM WING</button>
  {/if}
  {#if picks}
    <button class:on={paints} aria-pressed={paints} title="Their targets are the wing's: only they call them then, by key or by themselves"
      onclick={() => orgAct({ type: 'editWing', wingId: wing.id, painter: paints ? null : member.memberId })}>TARGET PAINTER</button>
  {/if}
</div>

<style>
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-top: 2px;
  }
  .on,
  .on:hover:not(:disabled) {
    background: var(--orange);
    color: #000;
  }
  .controls:empty {
    display: none;
  }
</style>
