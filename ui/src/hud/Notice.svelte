<script>
  import Panel from './Panel.svelte';
  let { text, color, background } = $props();
</script>

<Panel accent={color} {background}>
  <span style:color style:font-size="13px">{text}</span>
</Panel>
