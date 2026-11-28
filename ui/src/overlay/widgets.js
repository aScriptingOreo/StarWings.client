// Overlay widgets: id → title and component. Ids and default spots live in Rust (`WIDGETS` in
// app/src/state.rs); a widget missing from settings simply isn't drawn.
import WingWidget from './WingWidget.svelte';
import FeedWidget from './FeedWidget.svelte';
import HostilesWidget from './HostilesWidget.svelte';
import ChronoWidget from './ChronoWidget.svelte';
import ChatWidget from './ChatWidget.svelte';
import ReadyWidget from './ReadyWidget.svelte';

export const WIDGET_SCALE = [0.6, 1.6];

export const WIDGETS = [
  { id: 'wing', label: 'WING', component: WingWidget },
  { id: 'feed', label: 'INTEL FEED', component: FeedWidget },
  { id: 'hostiles', label: 'HOSTILES', component: HostilesWidget },
  { id: 'chrono', label: 'CHRONO', component: ChronoWidget },
  { id: 'chat', label: 'CHAT', component: ChatWidget },
  { id: 'ready', label: 'READY CHECK', component: ReadyWidget },
];
