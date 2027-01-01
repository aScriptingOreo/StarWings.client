<script>
  import Chat from '../hud/Chat.svelte';
  import Notice from '../hud/Notice.svelte';
  import { app } from '../lib/store.svelte.js';
  import { commsSource } from '../lib/hud.js';
  import { hotkeyText } from '../lib/radio.js';

  /**
   * Recent chat fades on the passive overlay. Interactive and chat mode (the chat hotkey) show
   * history and the input; chat mode puts the cursor in it, and Esc or the hotkey closes it.
   * It fills the box the player gave it (`size` in widgets.js): the newest line at the bottom, whatever comes.
   */
  let { background, mode } = $props();
  let view = $derived(app.view);
  let source = $derived(commsSource(view));
  let typing = $derived(mode === 'interactive' || mode === 'chat');
  let key = $derived(hotkeyText(view.settings.hotkeys.chat) || 'THE CHAT HOTKEY');
</script>

{#if mode === 'layout'}
  <Notice text="CHAT LINES SHOW HERE FOR 15 S · DRAG THE CORNER TO RESIZE" color="var(--grey)" {background} />
{:else}
  <Chat wing={source} {background} fade={!typing} input={typing}
    focus={mode === 'chat' ? view.chatFocus || 1 : 0}
    hint={mode === 'chat' ? `ENTER SENDS · TAB COMPLETES · ESC OR ${key} CLOSES` : null} />
{/if}
