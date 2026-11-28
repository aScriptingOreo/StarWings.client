<script>
  import Section from '../hud/Section.svelte';
  import { app, call, openUrl } from '../lib/store.svelte.js';
  import { ROLE_LABELS } from '../lib/hud.js';

  let view = $derived(app.view);
  let session = $derived(view.session);
</script>

<Section title="ORGANIZATION" accent="var(--amber)">
  {#if session.organizations.length}
    <div class="label">CHOOSE AN ORGANIZATION</div>
  {:else}
    <p>You haven’t joined a StarWing organization yet.</p>
  {/if}
  {#each session.organizations as org (org.orgId)}
    <button class="wide" onclick={() => call('select_org', { orgId: org.orgId })}>
      {org.name.toUpperCase()} &nbsp;·&nbsp; {ROLE_LABELS[org.role]} · {(org.wingName ?? 'NO WING').toUpperCase()}
    </button>
  {/each}
  {#if session.discordOrganizations.length}
    <div class="label gap">AVAILABLE THROUGH DISCORD</div>
    {#each session.discordOrganizations as org (org.guildId)}
      <button class="wide" disabled={view.busy} onclick={() => call('join_discord', { guildId: org.guildId })}>
        Join {org.name}
      </button>
    {/each}
  {/if}
  {#if view.origin}
    <button class="gap" title="Pick a Discord server you manage and add the StarWing bot."
      onclick={() => openUrl(`${view.origin}dashboard`)}>Create an organization on the web</button>
  {/if}
</Section>

<style>
  .wide {
    display: block;
    width: 100%;
    min-height: 28px;
    text-align: left;
    margin: 3px 0;
  }
  .gap {
    margin-top: 6px;
  }
  p {
    margin: 4px 0;
  }
</style>
