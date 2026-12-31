<script>
  import Tag from './Tag.svelte';
  import { placeText } from '../lib/hud.js';

  /** A heading line: `children` (name, state) then, pinned right, where they are. */
  let { presence, myShard = null, children } = $props();

  let elsewhere = $derived(presence?.shard && myShard && presence.shard !== myShard);
</script>

<div class="line">
  <div class="left">{@render children()}</div>
  <div class="right">
    {#if elsewhere}<Tag text="OTHER SHARD" color="var(--red)" />{/if}
    {#if presence?.place}<span class="place">{placeText(presence.place, presence.placeCode)}</span>{/if}
    {#if presence?.armistice}<Tag text="ARMS" color="var(--green)" />{/if}
  </div>
</div>

<style>
  .line {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 22px;
  }
  .left,
  .right {
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  /* Always one line: names and places too long for it are cut. */
  .left {
    min-width: 0;
    overflow: hidden;
  }
  .right {
    margin-left: auto;
    min-width: 0;
    max-width: 55%;
  }
  .place {
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 13px;
  }
</style>
