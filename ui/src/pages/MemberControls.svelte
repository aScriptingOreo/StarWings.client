<script>
  import Tag from '../hud/Tag.svelte';
  import { call } from '../lib/store.svelte.js';
  import { ROLE_COLORS, ROLE_LABELS } from '../lib/hud.js';

  /** Role badge plus the wing controls the viewer is allowed to use on `member`. */
  let { details, member } = $props();

  let you = $derived(details.you);
  const assign = (wingId) =>
    call('org_action', { action: { type: 'assign', discordId: member.discordId, wingId } });
  let commander = $derived(
    you.role === 'commander' && member.role !== 'admin' && member.discordId !== you.discordId,
  );
</script>

<div class="controls">
  {#if member.role !== 'member'}<Tag text={ROLE_LABELS[member.role]} color={ROLE_COLORS[member.role]} />{/if}
  {#if you.role === 'admin' || (you.role === 'ops' && member.role !== 'admin')}
    <select value={member.wingId ?? ''} onchange={(event) => assign(event.currentTarget.value || null)}>
      <option value="">Unassigned</option>
      {#each details.wings as wing (wing.id)}<option value={wing.id}>{wing.name}</option>{/each}
    </select>
  {:else if commander && !member.wingId && you.wingId}
    <button onclick={() => assign(you.wingId)}>Add to my wing</button>
  {:else if commander && member.wingId && member.wingId === you.wingId}
    <button onclick={() => assign(null)}>Remove from wing</button>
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
  .controls:empty {
    display: none;
  }
</style>
