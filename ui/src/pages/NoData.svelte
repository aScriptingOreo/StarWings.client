<script>
  import Notice from '../hud/Notice.svelte';
  import { app } from '../lib/store.svelte.js';

  // Shown by TOOLS and MISSIONS while no game data is saved: says what's going on.
  let text = $derived(
    app.view.dataSyncing
      ? 'Downloading game data…'
      : app.view.session
        ? 'No game data yet. Press Ctrl+R to fetch it.'
        : 'Sign in to download game data. It stays saved for offline use.',
  );
</script>

<Notice {text} color="var(--amber)" />
