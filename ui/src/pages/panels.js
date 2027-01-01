// What DISPLAYS can show of StarWing besides the overlay's widgets: tiles made for it, and whole tabs (`page_…`, `org`: only in one).
import RadioTile from './RadioTile.svelte';
import RockTile from './RockTile.svelte';
import ShipTile from './ShipTile.svelte';
import TargetTile from './TargetTile.svelte';
import StarMap from './StarMap.svelte';
import Org from './Org.svelte';
import Me from './Me.svelte';
import Ops from './Ops.svelte';
import Logistics from './Logistics.svelte';
import Fleet from './Fleet.svelte';
import Tools from './Tools.svelte';
import Database from './Database.svelte';

export const PANELS = [
  { id: 'rock', label: 'ROCK BREAKER', component: RockTile },
  { id: 'ship', label: 'SHIP AND JUMP', component: ShipTile },
  { id: 'radio', label: 'RADIO', component: RadioTile },
  { id: 'autotarget', label: 'AUTO TARGET', component: TargetTile },
  { id: 'page_map', label: 'STAR MAP', component: StarMap },
  { id: 'page_me', label: 'ME', component: Me, org: true },
  { id: 'page_org', label: 'ORG VIEW', component: Org, org: true },
  { id: 'page_ops', label: 'OPS', component: Ops, org: true },
  { id: 'page_logistics', label: 'LOGISTICS', component: Logistics, org: true },
  { id: 'page_fleet', label: 'FLEET', component: Fleet },
  { id: 'page_tools', label: 'TOOLS', component: Tools },
  { id: 'page_database', label: 'DATABASE', component: Database },
];
