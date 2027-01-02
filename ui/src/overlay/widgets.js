// Overlay widgets: id → title and component. Ids and default spots live in Rust (`WIDGETS` in
// app/src/state.rs); a widget missing from settings simply isn't drawn.
import WingWidget from './WingWidget.svelte';
import FeedWidget from './FeedWidget.svelte';
import HostilesWidget from './HostilesWidget.svelte';
import ChronoWidget from './ChronoWidget.svelte';
import ChatWidget from './ChatWidget.svelte';
import ReadyWidget from './ReadyWidget.svelte';
import AlertsWidget from './AlertsWidget.svelte';
import TimersWidget from './TimersWidget.svelte';
import NotesWidget from './NotesWidget.svelte';
import MaterialsWidget from './MaterialsWidget.svelte';
import GillyWidget from './GillyWidget.svelte';
import RadioWidget from './RadioWidget.svelte';
import CompassWidget from './CompassWidget.svelte';
import TargetWidget from './TargetWidget.svelte';
import { chronoRuns, commsSource } from '../lib/hud.js';
import { isCall } from '../lib/target.js';

export const WIDGET_SCALE = [0.6, 1.6];

// "Only on update" (`layout.onUpdate`, unset = `updates`): in passive mode the widget wipes out
// `hold` ms after `update(view)` last changed and back in when it changes again; while `busy(view, now)` it stays. Widgets without
// `update` (ready checks only appear while one runs, the radio while someone talks, alerts for a few seconds) are always on.
const roster = (view) =>
  (view.wing?.members ?? []).map((m) => [m.memberId, m.connected, m.hud?.type, m.hud?.life, m.presence?.place].join()).join('|');
const last = (list) => JSON.stringify(list?.at(-1) ?? null);

// `down`: a list that grows downward from a fixed top edge. `options(settings)`: its own lines in the layout mode's menu, `[text, settings to change]`.
// `size`: `[width, height]` to begin with, for a widget that fills a box the player stretches by its corner, instead of growing with its content.
// Right of the screen's middle Widget.svelte mirrors what a widget shows, except where `mirror` is false: the wing list does it itself, the compass and the target call are the same both ways.
export const WIDGETS = [
  { id: 'wing', label: 'WING', component: WingWidget, down: true, mirror: false, update: roster, hold: 15_000, updates: false,
    options: ({ overlayDetailed, overlayHideOthers }) => [
      [overlayDetailed ? 'LEAVE OUT SHIP NAMES' : 'SHOW SHIP NAMES', { overlayDetailed: !overlayDetailed }],
      [overlayHideOthers ? 'SHOW OTHER SERVERS' : 'HIDE OTHER SERVERS', { overlayHideOthers: !overlayHideOthers }],
    ] },
  { id: 'feed', label: 'INTEL FEED', component: FeedWidget, update: (view) => last(view.wing?.feed?.map(({ event }) => event)), hold: 60_000, updates: true },
  { id: 'hostiles', label: 'HOSTILES', component: HostilesWidget, update: (view) => last(view.wing?.feed?.filter((e) => e.event.who)), hold: 30_000, updates: false },
  { id: 'chrono', label: 'CHRONO', component: ChronoWidget, update: (view) => JSON.stringify(commsSource(view).chronos), busy: (view, now) => chronoRuns(commsSource(view), now), hold: 15_000, updates: false },
  { id: 'chat', label: 'CHAT', component: ChatWidget, update: (view) => last(commsSource(view).chat.filter((line) => !isCall(line))), hold: 20_000, updates: false, size: [420, 210] },
  { id: 'ready', label: 'READY CHECK', component: ReadyWidget },
  { id: 'alerts', label: 'ALERTS', component: AlertsWidget },
  { id: 'materials', label: 'MATERIALS', component: MaterialsWidget },
  { id: 'gilly', label: 'GILLY HELPER', component: GillyWidget },
  { id: 'timers', label: 'TIMERS', component: TimersWidget },
  { id: 'notes', label: 'NOTES', component: NotesWidget },
  { id: 'radio', label: 'RADIO', component: RadioWidget },
  { id: 'compass', label: 'COMPASS', component: CompassWidget, mirror: false },
  { id: 'target', label: 'TARGET CALL', component: TargetWidget, mirror: false },
];

/** Whether a widget's layout says "only on update" (its default until the user picks). */
export const updatesOnly = (layout, id = null) =>
  layout?.onUpdate ?? WIDGETS.find((widget) => widget.id === id)?.updates ?? false;
