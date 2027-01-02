//! Everything the windows show, owned on the Rust side. The front end gets a JSON
//! snapshot (`View`) whenever it changes and calls commands for anything it wants done.
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use starwing_core::{
    auth::{Api, ApiError, OrgAction, OrgDetails, Organization, Profile, Role, Wing},
    game::{self, HudTelemetry},
    gamelog::{self, LogEvent, LogIntel, Mission, Presence, place_name},
    intel::{self, ago_iso},
    live::{self, ChatLine, Chrono, Command, Connection, ReadyCheck, WingView, wall_ms},
};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
    sync::mpsc,
};
use tauri::{AppHandle, Manager};
use tokio::{runtime::Runtime, sync::watch, task::JoinHandle};
use url::Url;

pub const UI_ZOOM: (f64, f64) = (0.5, 2.0);
pub const WIDGET_SCALE: (f64, f64) = (0.6, 1.6);
/// Overlay widgets and where they start: (id, on, x, y). x/y run 0–1 across the monitor
/// (0 = flush left/top, 1 = flush right/bottom), so a layout survives a resolution change.
const WIDGETS: [(&str, bool, f64, f64); 14] = [
    ("wing", true, 0.02, 0.04),
    ("feed", true, 0.02, 0.6),
    ("hostiles", false, 0.98, 0.04),
    ("chrono", true, 0.5, 0.02),
    ("chat", true, 0.02, 0.98),
    ("ready", true, 0.5, 0.3),
    ("alerts", true, 0.5, 0.72),
    ("materials", false, 0.98, 0.5),
    ("gilly", false, 0.98, 0.4),
    ("timers", false, 0.98, 0.98),
    ("notes", false, 0.98, 0.25),
    ("radio", true, 0.98, 0.75),
    ("compass", true, 0.5, 0.15),
    ("target", true, 0.5, 0.2),
];

#[derive(Clone, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub server: String,
    /// Monitor the overlay covers, by name; `None` (or a monitor that's gone) means the primary.
    pub overlay_monitor: Option<String>,
    /// Layout per overlay widget id; `clamp` adds any that are missing.
    pub overlay_widgets: BTreeMap<String, WidgetLayout>,
    /// Layouts of their own over that one, per ship name and on foot (ui/src/lib/layouts.js).
    pub overlay_sets: BTreeMap<String, BTreeMap<String, WidgetLayout>>,
    pub hotkeys: Hotkeys,
    pub hud_background_transparency: f64,
    /// The voice pack that speaks (`voices/<id>.zip` on the server); empty is the Windows voice.
    pub voice_pack: String,
    /// Packs play through a radio effect unless this is set.
    pub voice_clean: bool,
    /// How loud Wingman talks, 1 = as recorded.
    pub voice_volume: f64,
    /// What voice doesn't hear or say, by the keys of ui/src/lib/voicemenu.js.
    pub voice_off: BTreeSet<String>,
    /// Game Telemetry Passphrase, from the game's options.
    pub passphrase: String,
    /// Whether the game ever took a passphrase from here. Unset for those who set theirs up before this was asked.
    pub telemetry_proven: Option<bool>,
    /// How much the overlay bends toward the screen edge, like the game's visor HUD.
    pub visor_curve: f64,
    /// Full cards in the overlay instead of one line per pilot.
    pub overlay_detailed: bool,
    /// Wingmates on another game server are left off the overlay instead of greyed out.
    pub overlay_hide_others: bool,
    /// Take the position the game copies for `/showlocation` (`spot.rs`). Off until the player asks for it.
    pub exact_spot: bool,
    /// Call the boxed target to the wing by itself while in a combat mode (`callout::Auto`). Off until the player asks for it.
    pub auto_target: bool,
    /// Shards the player wants to hear about when they land on one again (`reached`).
    pub flagged_servers: BTreeSet<String>,
    /// Game.log path; empty means find it.
    pub game_log: String,
    /// Main window zoom, for high-DPI screens. The overlay has its own size.
    pub ui_zoom: f64,
    /// The Org View's intel column is expanded.
    pub intel_open: bool,
    /// The Org View's intel sits under the wings instead of in a right column.
    pub intel_bottom: bool,
    pub show_overlay: bool,
    /// The close button hides StarWing to the tray instead of quitting.
    pub close_to_tray: bool,
    /// Where the main window was left, in physical pixels.
    pub main_window: Option<WindowPlace>,
    /// Tabs with a window of their own, and where it was left; they open again at the next start.
    pub pop_outs: BTreeMap<String, WindowPlace>,
    /// Vehicles marked as owned (DATABASE > VEHICLES): vehicle id -> how, "pledge" or "auec".
    pub fleet: BTreeMap<String, String>,
    /// Vehicles they wish for (FLEET). Never sent to the server.
    pub wishlist: Vec<String>,
    /// Blueprints marked in the app: blueprint id -> "owned" or "want".
    pub blueprints: BTreeMap<String, String>,
    /// Linux: the sound server's name for the speakers StarWing plays on, from the next start (`mic::use_speakers`).
    pub speakers: String,
    /// The front end for other devices on the player's own network (`remote.rs`).
    pub remote: bool,
    /// What devices that were let in are known by; gone when it's switched off, and they with it.
    pub remote_key: String,
    /// Overlay alert limits the player changed (`DEFAULTS` in ui/src/lib/alerts.js has the rest); 0 = off.
    pub alerts: BTreeMap<String, f64>,
    /// The DISPLAYS tab's pages, as `ui/src/lib/displays.js` writes and checks them; null until there are any.
    pub displays: serde_json::Value,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct WidgetLayout {
    pub on: bool,
    pub x: f64,
    pub y: f64,
    pub scale: f64,
    /// "Only on update": shown for a while after something changes. Unset = the widget's own
    /// default (`updates` in ui/src/overlay/widgets.js), so older settings files keep their behavior.
    #[serde(default, rename = "onUpdate", skip_serializing_if = "Option::is_none")]
    pub on_update: Option<bool>,
    /// Width and height in px before `scale`, for a widget the player can stretch. Unset = its own (`size` in widgets.js).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<[f64; 2]>,
}

/// Global shortcuts, as accelerator strings ("Ctrl+Shift+Space"). Empty turns one off.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Hotkeys {
    /// Toggles the overlay between click-through and interactive.
    pub interact: String,
    /// Interactive, with the cursor in the chat box.
    pub chat: String,
    /// Starts or stops the wing chronometer.
    pub chrono_toggle: String,
    pub ready_yes: String,
    pub ready_no: String,
    /// Copies `/showlocation` for you to paste in the game (`spot::ask`), whether `exact_spot` is on or not.
    pub locate: String,
    /// Calls the target you have boxed to your wing, or takes the call back when there is none (`callout.rs`).
    pub callout: String,
    /// Listens for one voice command (`voice.rs`). Off until the player picks a key.
    pub voice: String,
    /// Held down to talk on the radio (ui/src/lib/radio.svelte.js), on the frequency picked there. Off
    /// until the player picks a key.
    pub radio: String,
    /// The same for one frequency each: its id (the wing's, for a wing's own) -> key.
    pub radio_keys: BTreeMap<String, String>,
}

impl Default for Hotkeys {
    fn default() -> Self {
        Self {
            interact: "Ctrl+Shift+Space".into(),
            chat: "Ctrl+Shift+Enter".into(),
            chrono_toggle: "Ctrl+Shift+T".into(),
            ready_yes: "Ctrl+Shift+Y".into(),
            ready_no: "Ctrl+Shift+N".into(),
            // One the game leaves free (F5 to F10 are ship power).
            locate: "F3".into(),
            callout: "Ctrl+Shift+X".into(),
            voice: String::new(),
            radio: String::new(),
            radio_keys: BTreeMap::new(),
        }
    }
}

impl Hotkeys {
    pub fn all(&self) -> Vec<(Hotkey, &str)> {
        let mut all: Vec<(Hotkey, &str)> = vec![
            (Hotkey::Interact, &self.interact),
            (Hotkey::Chat, &self.chat),
            (Hotkey::ChronoToggle, &self.chrono_toggle),
            (Hotkey::ReadyYes, &self.ready_yes),
            (Hotkey::ReadyNo, &self.ready_no),
            (Hotkey::Locate, &self.locate),
            (Hotkey::Callout, &self.callout),
            (Hotkey::Voice, &self.voice),
            // Last: these also fire with other modifiers held, so exact combinations go first.
            (Hotkey::Radio(0), &self.radio),
        ];
        let keys = self.radio_keys.values().enumerate();
        all.extend(keys.map(|(index, key)| (Hotkey::Radio(index + 1), key.as_str())));
        all
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Hotkey {
    Interact,
    Chat,
    ChronoToggle,
    ReadyYes,
    ReadyNo,
    Locate,
    Callout,
    Voice,
    /// Push-to-talk, the only ones that also report their release: 0 is the main key, the rest are
    /// `Hotkeys::radio_keys` in order.
    Radio(usize),
}

/// What the overlay does with the mouse and keyboard. Runtime only, never saved.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum OverlayMode {
    /// Click-through: everything goes to the game.
    #[default]
    Passive,
    /// Takes the mouse and keyboard so widgets can be used.
    Interactive,
    /// Widgets can be dragged, toggled and resized.
    Layout,
    /// Just the chat box, with the keyboard; the mouse still goes to the game.
    /// Only the chat hotkey closes it.
    Chat,
}

/// A window's last spot. Position and size are from before it was maximized.
#[derive(Clone, Copy, Default, Deserialize, PartialEq, Serialize)]
pub struct WindowPlace {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            server: String::new(),
            overlay_monitor: None,
            overlay_widgets: BTreeMap::new(),
            overlay_sets: BTreeMap::new(),
            hotkeys: Hotkeys::default(),
            hud_background_transparency: 0.,
            voice_pack: String::new(),
            voice_clean: false,
            voice_volume: 1.,
            voice_off: BTreeSet::new(),
            passphrase: String::new(),
            telemetry_proven: None,
            visor_curve: 0.12,
            overlay_detailed: false,
            overlay_hide_others: false,
            exact_spot: false,
            auto_target: false,
            flagged_servers: BTreeSet::new(),
            game_log: String::new(),
            ui_zoom: 1.,
            intel_open: true,
            intel_bottom: false,
            show_overlay: true,
            close_to_tray: true,
            main_window: None,
            pop_outs: BTreeMap::new(),
            fleet: BTreeMap::new(),
            wishlist: Vec::new(),
            blueprints: BTreeMap::new(),
            speakers: String::new(),
            remote: false,
            remote_key: String::new(),
            alerts: BTreeMap::new(),
            displays: serde_json::Value::Null,
        }
    }
}

impl Settings {
    /// The player shares their telemetry: nobody gets in without it, since everyone here sees everyone else's.
    pub fn sharing(&self) -> bool {
        !self.passphrase.is_empty() && self.telemetry_proven != Some(false)
    }

    fn chosen_log(&self) -> Option<PathBuf> {
        let path = self.game_log.trim();
        (!path.is_empty()).then(|| path.into())
    }

    fn clamp(&mut self) {
        self.ui_zoom = self.ui_zoom.clamp(UI_ZOOM.0, UI_ZOOM.1);
        for (id, on, x, y) in WIDGETS {
            self.overlay_widgets
                .entry(id.into())
                .or_insert(WidgetLayout {
                    on,
                    x,
                    y,
                    scale: 1.,
                    on_update: None,
                    size: None,
                });
        }
        let own = self
            .overlay_sets
            .values_mut()
            .flat_map(BTreeMap::values_mut);
        for widget in self.overlay_widgets.values_mut().chain(own) {
            widget.x = widget.x.clamp(0., 1.);
            widget.y = widget.y.clamp(0., 1.);
            widget.scale = widget.scale.clamp(WIDGET_SCALE.0, WIDGET_SCALE.1);
            widget.size = widget
                .size
                .map(|size| size.map(|side| side.clamp(60., 4000.)));
        }
        self.visor_curve = self.visor_curve.clamp(0., 0.4);
        self.hud_background_transparency = self.hud_background_transparency.clamp(0., 1.);
    }
}

struct Session {
    token: String,
    profile: Profile,
    active_org_id: Option<String>,
}

impl Session {
    fn active_org(&self) -> Option<&Organization> {
        let active = self.active_org_id.as_ref()?;
        self.profile
            .organizations
            .iter()
            .find(|org| &org.org_id == active)
    }

    fn replace_profile(&mut self, profile: Profile) {
        self.profile = profile;
        if self.active_org().is_none() {
            self.active_org_id = None;
        }
    }
}

enum AccountEvent {
    Pairing(String, Url),
    SignedIn(String, Profile),
    Profile(Profile),
    /// Org management view; `None` when your role can't open it.
    Org(Option<OrgDetails>),
    Expired,
    Error(String),
    /// Startup found no saved session.
    NoSession,
    /// Startup has a saved session, but the server didn't answer: ask again later.
    Unreachable(String),
}

struct Live {
    task: JoinHandle<()>,
    view: watch::Receiver<WingView>,
    commands: tokio::sync::mpsc::UnboundedSender<Command>,
}

/// What a target call says to take the last one back.
const CLEAR: &str = "clear";

pub struct Core {
    runtime: Runtime,
    pub settings: Settings,
    /// Settings changed since they were last written to disk.
    pub dirty: bool,
    pub wayland: bool,
    pub overlay_mode: OverlayMode,
    /// Bumped by the chat hotkey; the chat box takes focus when it changes.
    pub chat_focus: u32,
    /// Chat and chrono while no comms link is up: they work, only you see them.
    solo_chrono: Option<Chrono>,
    solo_chat: std::collections::VecDeque<ChatLine>,
    auto: crate::callout::Auto,
    api: Option<Api>,
    session: Option<Session>,
    pairing: Option<(String, Url)>,
    pub message: Option<String>,
    /// The flagged server just joined, for the ticker to announce.
    pub flagged_reached: Option<String>,
    /// The shard you were last on, and when that stay was first seen (`reached`).
    stay: Option<(String, String)>,
    /// A newer release being downloaded or waiting for a click (`updates` in main.rs).
    pub update: Option<UpdateView>,
    pub remote: Option<RemoteView>,
    /// How the main window's radio stands, for DISPLAYS in other windows and on other devices; only the front end reads it.
    pub radio: serde_json::Value,
    account_task: Option<JoinHandle<()>>,
    /// The saved session is being restored at startup and its result isn't applied yet: the
    /// window waits for it, so it opens straight on the remembered tab.
    restoring: bool,
    /// The saved session couldn't be checked yet (offline): `tick` retries.
    unreachable: bool,
    events: mpsc::Receiver<AccountEvent>,
    notify: mpsc::Sender<AccountEvent>,
    game: watch::Receiver<game::GameState>,
    intel: watch::Receiver<LogIntel>,
    game_log: watch::Sender<Option<PathBuf>>,
    passphrase: watch::Sender<String>,
    anchor: watch::Sender<String>,
    goal: watch::Sender<Option<game::Goal>>,
    /// The last `/showlocation`.
    pub spot: Option<crate::spot::Spot>,
    /// The latest word on it: what to do, or what became of it.
    spot_said: Option<Said>,
    pub telemetry_setup: bool,
    /// What the setup's checklist can tick off by itself.
    pub game_seen: GameSeen,
    live: Option<Live>,
    /// The last wing view before an access change, shown until the new link has a roster.
    held: Option<(WingView, std::time::Instant)>,
    /// Each wingmate's last row with a link (and telemetry, if they had it), and when they lost it.
    steady: std::sync::Mutex<Kept>,
    org: Option<OrgDetails>,
    org_task: Option<JoinHandle<()>>,
    /// Last profile poll while there's no live link (see `tick`).
    profile_polled: std::time::Instant,
}

/// Without a live link (no org chosen, or waiting for a wing) nothing tells the app that
/// an admin assigned you or that the Discord join went through, so it asks this often.
const PROFILE_POLL: std::time::Duration = std::time::Duration::from_secs(30);
/// The same in the tray: an app left open for days shouldn't cost the server a request every half minute.
const PROFILE_REST: std::time::Duration = std::time::Duration::from_secs(600);
/// How long a wing view stays on screen across an access change (profile fetch + reconnect).
const HOLD: std::time::Duration = std::time::Duration::from_secs(5);
/// How long a wingmate who lost their link or their telemetry keeps their last card, marked
/// `stale` (a cable icon on the card), before it shows them offline or out of the game. Rides on
/// top of the server's own 3 s grace, so short drops never print OFFLINE / IN GAME plates.
const STEADY: std::time::Duration = std::time::Duration::from_secs(7);

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("settings.json"))
}

/// The front end's localStorage, mirrored next to the settings.
pub fn local_path(app: &AppHandle) -> Option<PathBuf> {
    Some(settings_path(app)?.with_file_name("local.json"))
}

/// Replaces `path` with `local` as pretty JSON, by way of `<path>.tmp` so it is never half written.
pub fn write_local(
    path: &Path,
    local: &serde_json::Map<String, serde_json::Value>,
) -> std::io::Result<()> {
    // One writer at a time: they share the tmp file.
    static WRITING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _writing = WRITING
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(local)?)?;
    std::fs::rename(tmp, path)
}

/// Whether a stay on a flagged server has just begun. `last` is the shard of the stay before and when that was first seen:
/// the join time of one stay can move back a little (telemetry names the shard, then the log does), never past that.
fn reached(
    last: &mut Option<(String, String)>,
    presence: &Presence,
    flagged: &BTreeSet<String>,
) -> bool {
    let (Some(shard), Some(since)) = (&presence.shard, &presence.shard_since) else {
        return false;
    };
    if last
        .as_ref()
        .is_some_and(|(known, seen)| known == shard && since <= seen)
    {
        return false;
    }
    let now = ago_iso(std::time::Duration::ZERO);
    *last = Some((shard.clone(), now.max(since.clone())));
    // Starting the app hours into a stay is no arrival.
    flagged.contains(shard) && *since >= ago_iso(ARRIVAL)
}
const ARRIVAL: std::time::Duration = std::time::Duration::from_secs(300);

impl Core {
    pub fn new(app: &AppHandle) -> Self {
        let runtime = Runtime::new().expect("start network runtime");
        let mut settings: Settings = settings_path(app)
            .and_then(|path| std::fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        if settings.server.is_empty() {
            settings.server = option_env!("STARWING_SERVER")
                .unwrap_or("https://starwing.dev")
                .into();
        }
        settings.clamp();
        let (notify, events) = mpsc::channel();
        let (game_output, game) = watch::channel(game::GameState::default());
        let (passphrase, pass) = watch::channel(settings.passphrase.clone());
        let (anchor, anchors) = watch::channel(String::new());
        let (goal, goals) = watch::channel(None);
        runtime.spawn(game::collect(game_output, pass, anchors, goals));
        let (log_output, log) = watch::channel(LogIntel::default());
        let (game_log, chosen_log) = watch::channel(settings.chosen_log());
        runtime.spawn(gamelog::collect(log_output, chosen_log));
        let (intel_output, intel) = watch::channel(LogIntel::default());
        runtime.spawn(intel::merge(log, game.clone(), intel_output));
        let telemetry_setup = !settings.sharing();
        let mut core = Self {
            anchor,
            goal,
            spot: None,
            spot_said: None,
            runtime,
            settings,
            dirty: false,
            wayland: cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some(),
            overlay_mode: OverlayMode::Passive,
            chat_focus: 0,
            solo_chrono: None,
            solo_chat: std::collections::VecDeque::new(),
            auto: crate::callout::Auto::default(),
            api: None,
            session: None,
            pairing: None,
            message: None,
            flagged_reached: None,
            stay: None,
            update: None,
            remote: None,
            radio: serde_json::Value::Null,
            account_task: None,
            restoring: false,
            unreachable: false,
            events,
            notify,
            game,
            intel,
            game_log,
            passphrase,
            telemetry_setup,
            game_seen: GameSeen::default(),
            live: None,
            held: None,
            steady: Default::default(),
            org: None,
            org_task: None,
            profile_polled: std::time::Instant::now(),
        };
        core.restore_session();
        core
    }

    /// What a problem report says. Only settings named here go in: nothing secret, nothing about other people.
    pub fn report(&self, version: &str) -> String {
        const SHARED: [&str; 18] = [
            "voiceOff",
            "voicePack",
            "voiceClean",
            "voiceVolume",
            "overlayWidgets",
            "overlaySets",
            "overlayMonitor",
            "hotkeys",
            "uiZoom",
            "showOverlay",
            "visorCurve",
            "hudBackgroundTransparency",
            "overlayDetailed",
            "exactSpot",
            "autoTarget",
            "closeToTray",
            "remote",
            "alerts",
        ];
        let mut settings = serde_json::to_value(&self.settings).expect("serialize settings");
        if let Some(all) = settings.as_object_mut() {
            all.retain(|key, _| SHARED.contains(&key.as_str()));
        }
        // Keyed by radio frequencies.
        if let Some(hotkeys) = settings["hotkeys"].as_object_mut() {
            hotkeys.remove("radioKeys");
        }
        let game = self.game.borrow();
        format!(
            "StarWing {version} on {} {}\nGame feed: {}\nPassphrase: {}\n\nSettings:\n{settings:#}\n",
            std::env::consts::OS,
            std::env::consts::ARCH,
            if game.denied {
                "refused"
            } else if self.game_seen.telemetry {
                "port answers"
            } else {
                "see below"
            },
            if self.settings.passphrase.is_empty() {
                "none"
            } else {
                "set"
            },
        )
    }

    pub fn save(&mut self, app: &AppHandle) {
        if !std::mem::take(&mut self.dirty) {
            return;
        }
        if let Some(path) = settings_path(app) {
            let _ = std::fs::create_dir_all(path.parent().expect("settings file has a folder"));
            let _ = std::fs::write(
                path,
                serde_json::to_vec_pretty(&self.settings).expect("serialize settings"),
            );
        }
    }

    /// Takes new settings from the front end. Returns the previous ones so the caller can
    /// apply window changes.
    pub fn replace_settings(&mut self, mut settings: Settings) -> Settings {
        settings.clamp();
        // Window spots are tracked here; the front end's copy may be a tick old.
        settings.main_window = self.settings.main_window;
        settings.pop_outs = std::mem::take(&mut self.settings.pop_outs);
        if settings.chosen_log() != self.settings.chosen_log() {
            self.game_log.send_replace(settings.chosen_log());
        }
        settings.telemetry_proven = self.settings.telemetry_proven;
        settings.remote_key = std::mem::take(&mut self.settings.remote_key);
        if !settings.remote {
            settings.remote_key.clear();
        } else if settings.remote_key.is_empty() {
            settings.remote_key = crate::remote::new_key();
        }
        if settings.passphrase != self.settings.passphrase {
            // A first one counts once the game has taken it; later ones don't lock anybody out again.
            if self.settings.passphrase.is_empty() && settings.telemetry_proven.is_none() {
                settings.telemetry_proven = Some(false);
            }
            self.passphrase.send_replace(settings.passphrase.clone());
        }
        self.dirty |= settings != self.settings;
        std::mem::replace(&mut self.settings, settings)
    }

    /// A passphrase copied in the game while its setup is open. Never replaces one the game takes.
    pub fn paste_passphrase(&mut self, passphrase: &str) {
        if self.settings.passphrase == passphrase
            || (self.settings.sharing() && !self.game.borrow().denied)
        {
            return;
        }
        let mut settings = self.settings.clone();
        settings.passphrase = passphrase.into();
        self.replace_settings(settings);
    }

    fn restore_session(&mut self) {
        let Ok(api) = Api::new(&self.settings.server) else {
            return;
        };
        self.api = Some(api.clone());
        self.restoring = true;
        let (notify, own) = (self.notify.clone(), self.settings.sharing());
        self.account_task = Some(self.runtime.spawn(async move {
            let reader = api.clone();
            let token = tokio::task::spawn_blocking(move || reader.load_token())
                .await
                .ok()
                .flatten();
            let Some(token) = token else {
                let _ = notify.send(AccountEvent::NoSession);
                return;
            };
            // Game data at startup, next to (not after) the profile and Discord joins.
            tokio::spawn(sync_data(api.clone(), token.clone()));
            let event = match api.profile_sharing(&token, own).await {
                Ok(profile) => AccountEvent::SignedIn(token, profile),
                Err(error) => match profile_error(error) {
                    AccountEvent::Error(message) => AccountEvent::Unreachable(message),
                    other => other,
                },
            };
            let _ = notify.send(event);
        }));
    }

    /// Ctrl+R: fetch game data again with the current (or saved) session.
    pub fn refresh_data(&mut self) {
        let Some((api, token)) = self.data_access() else {
            return;
        };
        self.runtime.spawn(async move {
            if let Some(token) = token_or_saved(&api, token).await {
                sync_data(api, token).await;
            }
        });
    }

    /// The player shares their telemetry, from here or from another device of theirs: a laptop beside the gaming PC
    /// has no game to take a passphrase.
    pub fn sharing(&self) -> bool {
        self.settings.sharing()
            || self
                .session
                .as_ref()
                .is_some_and(|session| session.profile.sharing)
    }

    /// Signed in with Discord and sharing telemetry. The app does nothing without both (closed beta).
    pub fn signed_in(&self) -> bool {
        self.session.is_some() && self.sharing()
    }

    /// The org picked now, for calls that act on it (`org_fleet`).
    pub fn active_org_id(&self) -> Option<String> {
        self.active_org().map(|org| org.org_id.clone())
    }

    /// Everything the game says right now, for the DISPLAYS tab.
    pub fn panel(&self) -> Option<game::panel::Frame> {
        self.game.borrow().panel(tokio::time::Instant::now())
    }

    /// The Game.log being read.
    pub fn log_source(&self) -> Option<PathBuf> {
        self.intel.borrow().source.clone()
    }

    pub fn data_access(&self) -> Option<(Api, Option<String>)> {
        let api = self
            .api
            .clone()
            .map_or_else(|| Api::new(&self.settings.server), Ok)
            .ok()?;
        let token = self.session.as_ref().map(|session| session.token.clone());
        Some((api, token))
    }

    pub fn begin_signin(&mut self, server: String) {
        self.settings.server = server;
        let api = match Api::new(&self.settings.server) {
            Ok(api) => api,
            Err(error) => {
                self.message = Some(error.to_string());
                return;
            }
        };
        self.settings.server = api.origin().into();
        self.dirty = true;
        self.api = Some(api.clone());
        self.message = None;
        self.unreachable = false;
        let (notify, own) = (self.notify.clone(), self.settings.sharing());
        self.account_task = Some(self.runtime.spawn(async move {
            if let Err(error) = link_desktop(api, &notify, own).await {
                let _ = notify.send(AccountEvent::Error(error.to_string()));
            }
        }));
    }

    pub fn refresh_profile(&mut self) {
        let (Some(api), Some(session)) = (&self.api, &self.session) else {
            return;
        };
        if self.account_busy() {
            return;
        }
        let (api, token, notify) = (api.clone(), session.token.clone(), self.notify.clone());
        let own = self.settings.sharing();
        self.account_task = Some(self.runtime.spawn(async move {
            let event = match api.profile_sharing(&token, own).await {
                Ok(profile) => AccountEvent::Profile(profile),
                Err(error) => profile_error(error),
            };
            let _ = notify.send(event);
        }));
    }

    fn account_busy(&self) -> bool {
        self.account_task
            .as_ref()
            .is_some_and(|task| !task.is_finished())
    }

    pub fn abort_account(&mut self) {
        self.restoring = false;
        self.unreachable = false;
        if let Some(task) = self.account_task.take() {
            task.abort();
        }
        let (sender, events) = mpsc::channel();
        self.notify = sender;
        self.events = events;
        self.pairing = None;
    }

    pub fn sign_out(&mut self, revoke: bool) {
        self.abort_account();
        self.stop_live();
        self.org = None;
        let session = self.session.take();
        let Some(api) = self.api.clone() else { return };
        let notify = self.notify.clone();
        self.account_task = Some(self.runtime.spawn(async move {
            let credentials = api.clone();
            let _ = tokio::task::spawn_blocking(move || credentials.forget_token()).await;
            if let (true, Some(session)) = (revoke, session)
                && api.sign_out(&session.token).await.is_err()
            {
                let _ = notify.send(AccountEvent::Error(
                    "Signed out locally. The server could not be reached.".into(),
                ));
            }
        }));
    }

    /// Applies finished account work and reacts to the wing link. Called every tick.
    /// `watched`: the main window is on screen.
    pub fn tick(&mut self, watched: bool) {
        if self.settings.telemetry_proven == Some(false) && self.game.borrow().accepted {
            self.settings.telemetry_proven = Some(true);
            self.dirty = true;
            self.start_live();
            self.refresh_profile(); // tells the server, so other devices of theirs get in
        }
        let presence = self.intel.borrow().presence.clone();
        if reached(&mut self.stay, &presence, &self.settings.flagged_servers) && self.signed_in() {
            self.flagged_reached = presence.shard;
        }
        while let Ok(event) = self.events.try_recv() {
            // Whatever the restore task sends first is its result.
            self.restoring = false;
            match event {
                AccountEvent::NoSession => self.unreachable = false,
                AccountEvent::Unreachable(message) => {
                    self.unreachable = true;
                    self.profile_polled = std::time::Instant::now();
                    self.message = Some(format!("{message} Trying again shortly."));
                }
                AccountEvent::Pairing(code, url) => self.pairing = Some((code, url)),
                AccountEvent::SignedIn(token, profile) => {
                    self.pairing = None;
                    self.message = None;
                    self.unreachable = false;
                    self.stop_live();
                    // One org (the usual case): open it instead of showing the picker.
                    let only = match profile.organizations.as_slice() {
                        [org] => Some(org.org_id.clone()),
                        _ => None,
                    };
                    self.session = Some(Session {
                        token,
                        profile,
                        active_org_id: None,
                    });
                    self.telemetry_setup = !self.sharing();
                    if only.is_some() {
                        self.select_org(only);
                    }
                }
                AccountEvent::Profile(profile) => self.apply_profile(profile),
                AccountEvent::Org(details) => self.org = details,
                AccountEvent::Expired => {
                    self.sign_out(false);
                    self.message = Some("Your desktop session expired. Sign in again.".into());
                }
                AccountEvent::Error(message) => {
                    self.pairing = None;
                    self.message = Some(message);
                }
            }
        }
        let connection = self.live.as_ref().map(|live| live.view.borrow().connection);
        match connection {
            Some(Connection::SessionExpired) => {
                self.sign_out(false);
                self.message = Some("Your desktop session expired. Sign in again.".into());
            }
            Some(Connection::AssignmentChanged) => {
                self.held = self.live.as_ref().map(|live| {
                    let mut view = live.view.borrow().clone();
                    view.connection = Connection::Connected;
                    (view, std::time::Instant::now())
                });
                self.stop_live();
                self.abort_account();
                self.refresh_profile();
            }
            _ => {}
        }
        // Org viewers get every wing and member pushed: a wing created or deleted, or a member
        // joining or moving, somewhere else means the management roster needs a reload.
        if let (Some(live), Some(details)) = (&self.live, &self.org) {
            let view = live.view.borrow();
            let wings_changed = !view.wings.is_empty()
                && (view.wings.len() != details.wings.len()
                    || view
                        .wings
                        .iter()
                        .any(|w| !details.wings.iter().any(|d| d.id == w.id)));
            let members_changed = view.members.iter().any(|m| {
                !details
                    .members
                    .iter()
                    .any(|d| d.member_id == m.member_id && d.wing_id == m.wing_id)
            });
            let stale = view.org_view && (wings_changed || members_changed);
            drop(view);
            if stale && !self.org_loading() {
                self.load_org(None);
            }
        }
        if self.unreachable && !self.account_busy() && self.profile_polled.elapsed() >= PROFILE_POLL
        {
            self.profile_polled = std::time::Instant::now();
            self.restore_session();
        }
        // Linked for org chat only: the server tells nobody without a wing that they got one while the link was down.
        let loose = self
            .active_org()
            .is_some_and(|org| org.wing_id.is_none() && !org.role.sees_org());
        let astray = |live: &Live| {
            let view = live.view.borrow();
            view.connection != Connection::Connected || !view.wings.is_empty()
        };
        if self.session.is_some()
            && self.live.as_ref().is_none_or(|live| loose && astray(live))
            && !self.account_busy()
            && self.profile_polled.elapsed() >= if watched { PROFILE_POLL } else { PROFILE_REST }
        {
            self.profile_polled = std::time::Instant::now();
            self.refresh_profile();
        }
    }

    fn apply_profile(&mut self, profile: Profile) {
        let access = |core: &Self| core.active_org().map(|org| (org.wing_id.clone(), org.role));
        let previous = access(self);
        let locked = !self.sharing();
        let mut first_org = None;
        if let Some(session) = &mut self.session {
            // Your first org just showed up (Discord join went through, or an invite): open it.
            if session.active_org_id.is_none()
                && session.profile.organizations.is_empty()
                && let [org] = profile.organizations.as_slice()
            {
                first_org = Some(org.org_id.clone());
            }
            session.replace_profile(profile);
        }
        if locked && self.sharing() {
            self.telemetry_setup = false;
        }
        self.message = None;
        if first_org.is_some() {
            self.select_org(first_org);
        } else if previous != access(self) || self.live.is_none() {
            self.start_live();
            self.load_org(None);
        }
    }

    /// Opens an org (or returns to the picker with `None`).
    pub fn select_org(&mut self, org_id: Option<String>) {
        if let Some(session) = self.session.as_mut() {
            session.active_org_id = org_id;
        }
        if let Some(task) = self.org_task.take() {
            task.abort();
        }
        self.org = None;
        self.held = None;
        self.start_live();
        self.load_org(None);
    }

    fn org_loading(&self) -> bool {
        self.org_task
            .as_ref()
            .is_some_and(|task| !task.is_finished())
    }

    /// Loads the org management view, applying `action` first.
    pub fn load_org(&mut self, action: Option<OrgAction>) {
        let (Some(api), Some(session), Some(org)) = (&self.api, &self.session, self.active_org())
        else {
            return;
        };
        if action.is_none() && self.org_loading() {
            return;
        }
        let reading = action.is_none();
        let (api, token, org_id) = (api.clone(), session.token.clone(), org.org_id.clone());
        let notify = self.notify.clone();
        self.org_task = Some(self.runtime.spawn(async move {
            let event = match api.organization(&token, &org_id, action).await {
                Ok(details) => AccountEvent::Org(Some(details)),
                Err(error) if reading && error.status == Some(StatusCode::FORBIDDEN) => {
                    AccountEvent::Org(None)
                }
                Err(error) => profile_error(error),
            };
            let _ = notify.send(event);
        }));
    }

    fn active_org(&self) -> Option<&Organization> {
        self.session.as_ref()?.active_org()
    }

    fn stop_live(&mut self) {
        if let Some(live) = self.live.take() {
            live.task.abort();
        }
    }

    pub fn start_live(&mut self) {
        self.stop_live();
        let (Some(api), Some(session), Some(org)) = (&self.api, &self.session, self.active_org())
        else {
            return;
        };
        if !self.sharing() {
            return;
        }
        let (output, view) = watch::channel(WingView::default());
        let (commands, received) = tokio::sync::mpsc::unbounded_channel();
        let task = self.runtime.spawn(live::run(
            api.clone(),
            org.org_id.clone(),
            session.token.clone(),
            org.wing_id.is_none() && !org.role.sees_org(),
            self.game.clone(),
            self.intel.clone(),
            output,
            received,
        ));
        self.live = Some(Live {
            task,
            view,
            commands,
        });
    }

    /// The wing link is up and relays chat and chrono (`StarWing-Comms`).
    fn comms_linked(&self) -> bool {
        self.live.as_ref().is_some_and(|live| {
            let view = live.view.borrow();
            view.comms && view.connection == Connection::Connected
        })
    }

    /// Chrono, chat and ready-check requests. Over the wing link when it relays them;
    /// otherwise chat and chrono run locally (only you see them) and ready answers are dropped.
    pub fn command(&mut self, command: Command) {
        // The wing's chronometer, for someone without a wing: their own.
        let own = matches!(&command, Command::Chrono { scope, .. } if scope.as_deref() != Some("org"))
            && self.active_org().is_some_and(|org| org.wing_id.is_none());
        if self.comms_linked() && !own {
            if let Some(live) = &self.live {
                let _ = live.commands.send(command);
            }
            return;
        }
        let me = self.own_member_id().unwrap_or_else(|| "you".into());
        match command {
            Command::Chrono { action, ms, .. } => {
                let chrono = self.solo_chrono.clone().unwrap_or_else(Chrono::idle);
                self.solo_chrono = Some(chrono.apply(&action, ms, wall_ms(), &me));
            }
            Command::Chat { text, .. } => {
                let line = ChatLine {
                    channel: "local".into(),
                    member_id: me,
                    name: Some("YOU".into()),
                    wing_id: None,
                    text: text.trim().chars().take(200).collect(),
                    at: wall_ms(),
                };
                live::keep_line(&mut self.solo_chat, line);
            }
            Command::ReadyCall | Command::ReadyAnswer { .. } => {}
        }
    }

    pub fn say_spot(&mut self, text: String) {
        let at = crate::spot::now();
        self.spot_said = Some(Said { at, text });
    }

    pub fn set_anchor(&self, place: String) {
        if place.len() <= 100 {
            self.anchor.send_replace(place);
        }
    }

    /// Where you say you're headed; your wingmates see it.
    pub fn set_goal(&self, goal: Option<game::Goal>) {
        self.goal
            .send_replace(goal.filter(|goal| goal.id.len() <= 100 && goal.name.len() <= 400));
    }

    /// Starts your wing's chronometer (or the local one), or stops it if it's running.
    pub fn toggle_chrono(&mut self) {
        let wing_id = self.active_org().and_then(|org| org.wing_id.clone());
        let running = match (&self.live, wing_id) {
            (Some(live), Some(wing_id)) if self.comms_linked() => live
                .view
                .borrow()
                .chronos
                .get(&wing_id)
                .is_some_and(|chrono| chrono.running),
            _ => self
                .solo_chrono
                .as_ref()
                .is_some_and(|chrono| chrono.running),
        };
        let action = if running { "stop" } else { "start" };
        self.command(Command::Chrono {
            action: action.into(),
            ms: None,
            scope: None,
        });
    }

    /// Whether you may call targets: your wing's painter, without one its commander and up, or anybody while only they see it.
    pub fn may_call(&self) -> Result<(), &'static str> {
        match self.active_org().filter(|_| self.comms_linked()) {
            Some(org) if org.wing_id.is_none() => Err("You need a wing to call targets"),
            Some(_) if self.painter().is_some() => (self.painter() == self.own_member_id())
                .then_some(())
                .ok_or("Your wing has a target painter: only they call targets"),
            Some(org) if org.role == Role::Member => {
                Err("Only wing commanders and up call targets")
            }
            _ => Ok(()),
        }
    }

    /// Your wing's target painter.
    fn painter(&self) -> Option<String> {
        let own = self.active_org()?.wing_id.as_deref()?;
        let view = self.live.as_ref()?.view.borrow();
        view.painter(own).map(Into::into)
    }

    /// The target your wing is called on.
    fn called(&self) -> Option<String> {
        /// As in ui/src/lib/target.js.
        const LASTS: f64 = 300_000.;
        let own = self.active_org().and_then(|org| org.wing_id.as_deref());
        let painter = self.painter();
        let last = |chat: &std::collections::VecDeque<ChatLine>, now: f64| {
            let ours = |line: &&ChatLine| {
                line.channel == "local"
                    || line.wing_id.as_deref() == own
                        && painter.as_ref().is_none_or(|one| *one == line.member_id)
            };
            let mut calls = chat.iter().rev().filter(ours);
            let (name, at) = calls.find_map(|line| Some((line.target()?, line.at)))?;
            (name != CLEAR && now - at < LASTS).then(|| name.to_owned())
        };
        match self.live.as_ref().filter(|_| self.comms_linked()) {
            Some(live) => {
                let view = live.view.borrow();
                last(&view.chat, wall_ms() + view.clock_offset_ms)
            }
            None => last(&self.solo_chat, wall_ms()),
        }
    }

    /// The callout key with this target boxed, or none: calls it to your wing, or takes the last call back. While
    /// targets are called by themselves, the key takes back the one already called.
    pub fn press_target(&mut self, name: Option<String>) {
        let called = self.called();
        if let Some(name) = &name {
            self.auto.deal(name);
        } else if called.is_none() {
            return self.say_spot("No target boxed".into());
        }
        let called_already = |name: &String| {
            called
                .as_ref()
                .is_some_and(|called| crate::callout::same(called, name))
        };
        let back = self.settings.auto_target && name.as_ref().is_some_and(called_already);
        self.call_target(name.filter(|_| !back));
    }

    /// Whether to look for your target unasked: you want it, may call, and fly in a combat mode.
    pub fn auto_calls(&self) -> bool {
        let fights = |hud: &game::HudTelemetry| {
            matches!(hud, game::HudTelemetry::Ship(ship)
                if matches!(ship.mode, Some("SCM" | "Stealth")) && !ship.landed)
        };
        self.settings.auto_target
            && self.signed_in()
            && self.sharing()
            && self.may_call().is_ok()
            && game_hud(&self.game).as_ref().is_some_and(fights)
    }

    /// What a look unasked saw.
    pub fn auto_target(&mut self, name: String) {
        if !self.auto_calls() {
            return;
        }
        // Your wing is on it already, whoever called it.
        if self
            .called()
            .is_some_and(|called| crate::callout::same(&called, &name))
        {
            return self.auto.deal(&name);
        }
        if self.auto.calls(&name) {
            self.call_target(Some(name));
        }
    }

    fn call_target(&mut self, name: Option<String>) {
        self.command(Command::Chat {
            channel: "wing".into(),
            text: format!("{}{}", live::TARGET, name.as_deref().unwrap_or(CLEAR)),
        });
    }

    fn own_member_id(&self) -> Option<String> {
        let org = self.active_org()?;
        org.member_id.clone().or_else(|| {
            // Older servers return member IDs in the management roster.
            let details = self.org.as_ref()?;
            details
                .members
                .iter()
                .find(|member| member.discord_id == details.you.discord_id)
                .map(|member| member.member_id.clone())
        })
    }

    pub fn origin(&self) -> Option<String> {
        self.api.as_ref().map(|api| api.origin().to_owned())
    }

    /// The snapshot every window renders from.
    pub fn view(&self) -> View {
        let now = tokio::time::Instant::now();
        let (hud, receiving) = {
            let game = self.game.borrow();
            (game.hud(now), game.has_telemetry(now))
        };
        let denied = self.game.borrow().denied;
        let intel = self.intel.borrow().clone();
        let own_id = self.own_member_id();
        // The server never echoes your own reading, so your row comes from local data.
        let fresh = self.live.as_ref().map(|live| live.view.borrow().clone());
        let held = self
            .held
            .as_ref()
            .filter(|(_, at)| at.elapsed() < HOLD)
            .map(|(view, _)| view);
        let wing = match (fresh, held) {
            (Some(view), Some(held)) if view.members.is_empty() => Some(held.clone()),
            (None, Some(held)) => Some(held.clone()),
            (fresh, _) => fresh,
        };
        // Playing on another device of theirs: that one's reading is what this one shows as theirs too.
        let mut away = None;
        let wing = wing.map(|view| {
            let view = view.with_own(own_id.as_deref(), game_hud(&self.game), &intel);
            away = view.elsewhere(own_id.as_deref()).cloned();
            let mut state = WingState::from(&view);
            let mut kept = self
                .steady
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            steady(&mut kept, &mut state.members, std::time::Instant::now());
            state
        });
        // Pushed wing names and colors win over what the last profile/roster fetch said.
        let pushed = wing
            .as_ref()
            .map(|wing| wing.wings.as_slice())
            .unwrap_or_default();
        let mut active_org = self.active_org().cloned();
        if let Some(org) = &mut active_org
            && let Some(own) = pushed.iter().find(|w| Some(&w.id) == org.wing_id.as_ref())
        {
            org.wing_name = Some(own.name.clone());
        }
        let mut org = self.org.clone();
        for row in org.iter_mut().flat_map(|details| details.wings.iter_mut()) {
            if let Some(update) = pushed.iter().find(|w| w.id == row.id) {
                *row = update.clone();
            }
        }
        View {
            server: self.settings.server.clone(),
            origin: self.origin(),
            busy: self.account_busy(),
            restoring: self.restoring,
            pairing: self.pairing.as_ref().map(|(code, url)| PairingView {
                code: code.clone(),
                url: url.to_string(),
            }),
            message: self.message.clone(),
            session: self.session.as_ref().map(|session| SessionView {
                name: session.profile.display_name.clone(),
                organizations: session.profile.organizations.clone(),
            }),
            active_org,
            own_id,
            org,
            org_loading: self.org_loading(),
            wing,
            sharing: self.sharing(),
            local: LocalView {
                hud: away
                    .as_ref()
                    .map_or_else(|| hud.map(Into::into), |row| row.hud()),
                elsewhere: away.is_some(),
                receiving,
                denied,
                presence: PresenceView::from(
                    away.as_ref()
                        .and_then(|row| row.presence.as_ref())
                        .unwrap_or(&intel.presence),
                ),
                missions: away
                    .as_ref()
                    .map_or_else(|| intel.missions.clone(), |row| row.missions().to_vec()),
                log_source: intel.source.as_ref().map(|path| path.display().to_string()),
                tally: intel.tally.clone(),
                spot: self.spot,
                spot_said: self.spot_said.clone(),
                game_seen: self.game_seen,
            },
            settings: self.settings.clone(),
            overlay_mode: self.overlay_mode,
            chat_focus: self.chat_focus,
            solo: SoloView {
                chrono: self.solo_chrono.clone(),
                chat: self.solo_chat.iter().cloned().collect(),
            },
            telemetry_setup: self.telemetry_setup,
            wayland: self.wayland,
            linux: cfg!(target_os = "linux"),
            strings: StringsView {
                build: starwing_core::strings::build(),
                pending: starwing_core::strings::pending(),
            },
            data_build: starwing_core::datapack::build(),
            data_version: starwing_core::datapack::version(),
            data_syncing: starwing_core::datapack::syncing(),
            update: self.update.clone(),
            remote: self.remote.clone(),
            radio: self.radio.clone(),
        }
    }
}

fn game_hud(game: &watch::Receiver<game::GameState>) -> Option<HudTelemetry> {
    game.borrow().hud(tokio::time::Instant::now())
}

async fn link_desktop(
    api: Api,
    notify: &mpsc::Sender<AccountEvent>,
    own: bool,
) -> Result<(), ApiError> {
    let link = api.start_pairing().await?;
    let _ = open::that_detached(link.verification_url.as_str());
    let _ = notify.send(AccountEvent::Pairing(
        link.code.clone(),
        link.verification_url.clone(),
    ));
    let token = api.wait_for_pairing(link).await?;
    let profile = api.profile_sharing(&token, own).await?;
    let (credentials, saved) = (api.clone(), token.clone());
    let _ = tokio::task::spawn_blocking(move || credentials.save_token(&saved)).await;
    // A first sign-in has no game data yet: fetch it now rather than at the next start.
    tokio::spawn(sync_data(api, token.clone()));
    let _ = notify.send(AccountEvent::SignedIn(token, profile));
    Ok(())
}

/// The session's token, else the saved one (the session may still be coming back).
pub async fn token_or_saved(api: &Api, token: Option<String>) -> Option<String> {
    if token.is_some() {
        return token;
    }
    let reader = api.clone();
    tokio::task::spawn_blocking(move || reader.load_token())
        .await
        .ok()
        .flatten()
}

async fn sync_data(api: Api, token: String) {
    if let Err(error) = starwing_core::datapack::sync(&api, &token).await {
        eprintln!("game data sync failed: {error}");
    }
}

fn profile_error(error: ApiError) -> AccountEvent {
    if error.status == Some(StatusCode::UNAUTHORIZED) {
        AccountEvent::Expired
    } else {
        AccountEvent::Error(error.to_string())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    server: String,
    origin: Option<String>,
    busy: bool,
    restoring: bool,
    pairing: Option<PairingView>,
    message: Option<String>,
    session: Option<SessionView>,
    active_org: Option<Organization>,
    own_id: Option<String>,
    org: Option<OrgDetails>,
    org_loading: bool,
    wing: Option<WingState>,
    /// `Core::sharing`: without it there is only the telemetry setup.
    sharing: bool,
    local: LocalView,
    settings: Settings,
    overlay_mode: OverlayMode,
    chat_focus: u32,
    solo: SoloView,
    telemetry_setup: bool,
    wayland: bool,
    linux: bool,
    /// StarStrings build in use, and a newer one waiting for a restart.
    strings: StringsView,
    /// Game build of the saved TOOLS data; the front end reloads it when this changes.
    data_build: Option<String>,
    /// Bumped by every sync that wrote files; pages reload their data on it.
    data_version: u64,
    data_syncing: bool,
    update: Option<UpdateView>,
    remote: Option<RemoteView>,
    radio: serde_json::Value,
}

/// Remote access while it's on: where, the code that lets a device in, or what went wrong.
#[derive(Serialize, Clone)]
pub struct RemoteView {
    pub port: u16,
    pub addresses: Vec<String>,
    pub code: String,
    pub error: Option<String>,
}

/// The title bar's UPDATE pill: `progress` runs 0-1 while downloading, then `ready`.
#[derive(Serialize, Clone, PartialEq)]
pub struct UpdateView {
    pub version: String,
    pub progress: f32,
    pub ready: bool,
}

#[derive(Serialize)]
struct StringsView {
    build: Option<&'static str>,
    pending: Option<&'static str>,
}

#[derive(Serialize)]
struct PairingView {
    code: String,
    url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionView {
    name: String,
    organizations: Vec<Organization>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalView {
    hud: Option<std::sync::Arc<HudTelemetry>>,
    /// `hud`, `presence` and `missions` are what another device of theirs sends.
    elsewhere: bool,
    receiving: bool,
    denied: bool,
    presence: PresenceView,
    missions: Vec<Mission>,
    log_source: Option<String>,
    /// This game session so far (`gamelog::Tally`).
    tally: starwing_core::gamelog::Tally,
    spot: Option<crate::spot::Spot>,
    spot_said: Option<Said>,
    game_seen: GameSeen,
}

/// The game as seen from outside, without a passphrase. Only looked at while the telemetry setup is open.
#[derive(Clone, Copy, Default, PartialEq, Serialize)]
pub struct GameSeen {
    pub running: bool,
    /// Game Telemetry is on: its port answers.
    pub telemetry: bool,
}

#[derive(Clone, Serialize)]
struct Said {
    /// Unix ms.
    at: u64,
    text: String,
}

/// Game.log presence with place codes already turned into names.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PresenceView {
    shard: Option<String>,
    armistice: bool,
    place: Option<String>,
    qt: Option<String>,
    /// The log's own codes, which the map looks up (`ui/src/lib/map.js`).
    place_code: Option<String>,
    qt_code: Option<String>,
    jurisdiction: Option<String>,
    /// Round trip to the game server, in ms.
    ping: Option<u32>,
    server_fps: Option<u32>,
    /// When they joined that shard, ISO 8601 UTC.
    shard_since: Option<String>,
    /// The same for everyone seated in one ship.
    crew: Option<String>,
}

impl From<&Presence> for PresenceView {
    fn from(presence: &Presence) -> Self {
        Self {
            shard: presence.shard.clone(),
            armistice: presence.armistice == Some(true),
            place: presence.location.as_deref().map(place_name),
            qt: presence.qt_destination.as_deref().map(place_name),
            place_code: presence.location.clone(),
            qt_code: presence.qt_destination.clone(),
            jurisdiction: presence.jurisdiction.clone(),
            ping: presence.ping_ms,
            server_fps: presence.server_fps,
            shard_since: presence.shard_since.clone(),
            crew: presence.crew_channel.clone(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WingState {
    connection: Connection,
    org_view: bool,
    members: Vec<MemberView>,
    feed: Vec<FeedView>,
    wings: Vec<Wing>,
    board: f64,
    comms: bool,
    clock_offset: f64,
    chronos: std::collections::BTreeMap<String, Chrono>,
    chat: Vec<ChatLine>,
    ready: std::collections::BTreeMap<String, ReadyCheck>,
}

/// Local chat and chrono, used while no comms link is up.
#[derive(Serialize)]
struct SoloView {
    chrono: Option<Chrono>,
    chat: Vec<ChatLine>,
}

type Kept = BTreeMap<String, (MemberView, Option<std::time::Instant>)>;

/// Rows that just lost their link or telemetry show their last good state for STEADY, marked
/// `stale`; after that the real row (offline, out of game) goes through. `kept` holds each
/// wingmate's last row with a link and when they lost it.
fn steady(kept: &mut Kept, members: &mut [MemberView], now: std::time::Instant) {
    for row in members.iter_mut() {
        let lost = kept.get(&row.member_id).is_some_and(|(good, _)| {
            (good.connected && !row.connected) || (good.hud.is_some() && row.hud.is_none())
        });
        if !lost {
            if row.connected {
                kept.insert(row.member_id.clone(), (row.clone(), None));
            } else {
                kept.remove(&row.member_id);
            }
            continue;
        }
        let (good, since) = kept.get_mut(&row.member_id).expect("checked above");
        let since = *since.get_or_insert(now);
        if now.duration_since(since) < STEADY {
            *row = MemberView {
                stale: true,
                ..good.clone()
            };
        } else {
            kept.remove(&row.member_id);
        }
    }
    // Rows that left the roster altogether start fresh if they come back.
    kept.retain(|id, _| members.iter().any(|row| &row.member_id == id));
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MemberView {
    member_id: String,
    display_name: String,
    wing_id: Option<String>,
    role: Role,
    connected: bool,
    hud: Option<std::sync::Arc<HudTelemetry>>,
    presence: Option<PresenceView>,
    missions: Vec<Mission>,
    /// Showing the last good state while their link or telemetry is out (`Core::steady`).
    stale: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FeedView {
    member_id: String,
    /// Who else reported the same news.
    also: Vec<String>,
    /// Their events' keys: same-titled contracts ending close together are one line.
    keys: Vec<String>,
    event: LogEvent,
}

impl From<&WingView> for WingState {
    fn from(view: &WingView) -> Self {
        Self {
            connection: view.connection,
            org_view: view.org_view,
            wings: view.wings.clone(),
            board: view.board,
            comms: view.comms,
            clock_offset: view.clock_offset_ms,
            chronos: view.chronos.clone(),
            chat: view.chat.iter().cloned().collect(),
            ready: view.ready.clone(),
            members: view
                .members
                .iter()
                .map(|member| MemberView {
                    member_id: member.member_id.clone(),
                    display_name: member.display_name.clone(),
                    wing_id: member.wing_id.clone(),
                    role: member.role,
                    connected: member.connected(),
                    hud: member.hud(),
                    presence: member.presence.as_ref().map(PresenceView::from),
                    missions: member.missions().to_vec(),
                    stale: false,
                })
                .collect(),
            feed: view
                .feed
                .iter()
                .map(|entry| FeedView {
                    member_id: entry.member_id.clone(),
                    also: entry
                        .also
                        .iter()
                        .map(|(member, _)| member.clone())
                        .collect(),
                    keys: entry.also.iter().map(|(_, key)| key.clone()).collect(),
                    event: entry.event.clone(),
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    fn row(connected: bool, in_game: bool) -> MemberView {
        MemberView {
            member_id: "kestrel".into(),
            display_name: "Kestrel".into(),
            wing_id: None,
            role: Role::Member,
            connected,
            hud: in_game.then(|| std::sync::Arc::new(HudTelemetry::Actor(Default::default()))),
            presence: None,
            missions: Vec::new(),
            stale: false,
        }
    }

    /// One tick of `steady` at `at`; returns (connected, in game, stale) as shown.
    fn tick(kept: &mut Kept, shown: MemberView, at: Instant) -> (bool, bool, bool) {
        let mut members = [shown];
        steady(kept, &mut members, at);
        let [row] = members;
        (row.connected, row.hud.is_some(), row.stale)
    }

    #[test]
    fn sharing_takes_a_passphrase_the_game_took() {
        let mut settings = Settings::default();
        assert!(!settings.sharing(), "none yet");
        settings.passphrase = "secret".into();
        assert!(
            settings.sharing(),
            "set up before the game's word was asked for"
        );
        settings.telemetry_proven = Some(false);
        assert!(!settings.sharing(), "typed, never taken");
        settings.telemetry_proven = Some(true);
        assert!(settings.sharing());
        settings.passphrase.clear();
        assert!(!settings.sharing());
    }

    #[test]
    fn a_flagged_server_is_announced_once_per_stay() {
        let flagged = BTreeSet::from(["a".to_string()]);
        let ago = |seconds| ago_iso(std::time::Duration::from_secs(seconds));
        let on = |shard: &str, since: String| Presence {
            shard: Some(shard.into()),
            shard_since: Some(since),
            ..Presence::default()
        };
        let mut last = None;
        let mut check = |presence: &Presence| reached(&mut last, presence, &flagged);
        assert!(!check(&on("a", ago(3600))), "the app started mid-stay");
        assert!(!check(&on("b", ago(20))));
        assert!(!check(&Presence::default()));
        assert!(check(&on("a", ago(10))));
        assert!(!check(&on("a", ago(12))), "the log's own join time");
        assert!(!check(&Presence::default()), "a gap in the feed");
        assert!(!check(&on("a", ago(10))));
        std::thread::sleep(std::time::Duration::from_millis(5));
        assert!(check(&on("a", ago(0))), "left and back on it");
    }

    #[test]
    fn write_local_replaces_the_file() {
        let dir = std::env::temp_dir().join(format!("starwing-local-{}", std::process::id()));
        let path = dir.join("local.json");
        for value in [1, 2] {
            let local = serde_json::Map::from_iter([("notes".to_string(), value.into())]);
            write_local(&path, &local).unwrap();
            let read: serde_json::Map<String, serde_json::Value> =
                serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
            assert_eq!(read, local);
            assert!(!dir.join("local.json.tmp").exists());
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn steady_holds_lost_rows_for_a_while() {
        let start = Instant::now();
        let mut kept = Kept::new();
        assert_eq!(tick(&mut kept, row(true, true), start), (true, true, false));
        // Telemetry drops: the last card stays, marked stale, until STEADY has passed.
        assert_eq!(
            tick(&mut kept, row(true, false), start + Duration::from_secs(1)),
            (true, true, true)
        );
        assert_eq!(
            tick(&mut kept, row(false, false), start + Duration::from_secs(6)),
            (true, true, true)
        );
        assert_eq!(
            tick(&mut kept, row(false, false), start + Duration::from_secs(9)),
            (false, false, false)
        );
        // Back in time: no hold, no stale.
        assert_eq!(
            tick(&mut kept, row(true, true), start + Duration::from_secs(10)),
            (true, true, false)
        );
        assert_eq!(
            tick(&mut kept, row(true, false), start + Duration::from_secs(11)),
            (true, true, true)
        );
        assert_eq!(
            tick(&mut kept, row(true, true), start + Duration::from_secs(12)),
            (true, true, false)
        );
        // A later drop is held again.
        assert_eq!(
            tick(&mut kept, row(true, false), start + Duration::from_secs(30)),
            (true, true, true)
        );
    }
}
