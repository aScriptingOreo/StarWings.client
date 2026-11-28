<script>
  import Status from '../hud/Status.svelte';
  import { app, call, openUrl } from '../lib/store.svelte.js';

  /** Admin panel mapping Discord roles to Ops and Wing Commander. */
  let view = $derived(app.view);
  let details = $derived(view.org);
  let guild = $derived(details.discordGuild);

  let ops = $state(app.view.org?.discordGuild?.opsRoleId ?? '');
  let commander = $state(app.view.org?.discordGuild?.commanderRoleId ?? '');
  // Reload the drafts when the saved mapping changes (after a save or a refresh).
  $effect(() => {
    ops = guild?.opsRoleId ?? '';
    commander = guild?.commanderRoleId ?? '';
  });

  let changed = $derived(ops !== (guild?.opsRoleId ?? '') || commander !== (guild?.commanderRoleId ?? ''));
  let available = $derived(
    [ops, commander].filter(Boolean).every((id) => details.discordRoles.some((role) => role.id === id)),
  );
</script>

{#if !guild}
  <p>Link a Discord server on the StarWing website to map roles.</p>
  {#if details.botInstallUrl}<button onclick={() => openUrl(details.botInstallUrl)}>Add StarWing bot</button>{/if}
{:else}
  <div class="row">
    <Status label="SERVER" value={guild.name.toUpperCase()} color="var(--green)" />
    <button disabled={view.orgLoading} onclick={() => call('refresh_org')}>Refresh Discord roles</button>
  </div>
  {#if !details.discordRoles.length}
    <p>No Discord roles found. Check that the StarWing bot is still in the server.</p>
  {:else}
    {#each [['OPS', 'ops'], ['WING COMMANDER', 'commander']] as [label, key]}
      <div class="row mapping">
        <span class="label">{label}</span>
        <select
          value={key === 'ops' ? ops : commander}
          disabled={view.orgLoading}
          onchange={(event) => (key === 'ops' ? (ops = event.currentTarget.value) : (commander = event.currentTarget.value))}
        >
          <option value="">None</option>
          {#each details.discordRoles as role (role.id)}<option value={role.id}>{role.name}</option>{/each}
        </select>
      </div>
    {/each}
    <div class="row">
      <button
        disabled={!changed || !available || view.orgLoading}
        onclick={() => call('org_action', { action: { type: 'setRoles', ops: ops || null, commander: commander || null } })}
      >Save roles</button>
      <span class="muted">Ops see every wing live. Wing Commanders manage their own wing.</span>
    </div>
  {/if}
{/if}

<style>
  p {
    margin: 4px 0;
  }
  .mapping {
    margin: 4px 0;
  }
  .mapping .label {
    width: 120px;
    font-size: 13px;
  }
  select {
    width: 200px;
  }
</style>
