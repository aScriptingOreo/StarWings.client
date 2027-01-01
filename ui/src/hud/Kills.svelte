<script>
  /** Shots and seconds to kill, per armor class and body part (`kills` in lib/iteminfo.js). `stock` = the same gun uncrafted, to compare with. */
  let { deadly, stock = null } = $props();
  const text = ({ shots, seconds }) => (seconds == null ? `${shots}` : `${shots} · ${seconds.toFixed(2)} s`);
  /** Below 0 = kills faster than stock. */
  const against = (cell, was) => (cell.seconds ?? cell.shots) - (was.seconds ?? was.shots);
</script>

<table>
  <thead><tr><th></th>{#each deadly.parts as part (part)}<th>{part}</th>{/each}</tr></thead>
  <tbody>
    {#each deadly.rows as [armor, cells], row (armor)}
      <tr>
        <td>{armor}</td>
        {#each cells as cell, at (at)}
          {@const was = stock?.rows[row][1][at]}
          {@const differs = was && text(was) !== text(cell)}
          <td class:better={differs && against(cell, was) < 0} class:worse={differs && against(cell, was) > 0}>
            {text(cell)}{#if stock}<span>{differs ? `was ${text(was)}` : 'as stock'}</span>{/if}
          </td>
        {/each}
      </tr>
    {/each}
  </tbody>
</table>

<style>
  table {
    align-self: stretch;
    width: 100%;
    margin-bottom: 8px;
    border-collapse: collapse;
    font-size: 14px;
  }
  th,
  td {
    padding: 2px 0 2px 10px;
    color: var(--amber);
    text-align: right;
    white-space: nowrap;
    border-bottom: 1px solid rgba(255, 153, 0, 0.12);
  }
  th,
  td:first-child {
    color: var(--orange);
  }
  td:first-child {
    padding-left: 0;
    text-align: left;
  }
  span {
    display: block;
    color: var(--grey);
    font-size: 12px;
  }
  .better {
    color: var(--green);
  }
  .worse {
    color: var(--red);
  }
</style>
