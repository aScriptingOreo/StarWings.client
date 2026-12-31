<script>
  import Status from '../hud/Status.svelte';
  import { app, call } from '../lib/store.svelte.js';

  /** Wing link state; offers to take the link back when another client has it. */
  let { wing } = $props();

  const STATES = {
    connecting: ['CONNECTING…', 'var(--amber)'],
    offline: ['LOST · RETRYING…', 'var(--red)'],
    assignmentChanged: ['CHECKING WING ASSIGNMENT…', 'var(--amber)'],
    replaced: ['OPEN ON ANOTHER CLIENT', 'var(--red)'],
    sessionExpired: ['SESSION EXPIRED', 'var(--red)'],
  };
  let [value, color] = $derived(
    !wing
      ? ['NO WING ASSIGNMENT', 'var(--grey)']
      : wing.connection === 'connected' && !wing.orgView && !app.view.activeOrg?.wingId
        ? ['ORG CHAT ONLY · NO WING YET', 'var(--amber)']
      : wing.connection === 'connected'
        ? [wing.orgView ? 'ESTABLISHED · ORG VIEW' : 'ESTABLISHED', 'var(--green)']
        : STATES[wing.connection],
  );
</script>

<Status label="LINK" {value} {color}>
  {#if wing?.connection === 'replaced'}
    <button onclick={() => call('connect_here')}>CONNECT HERE</button>
  {/if}
</Status>
