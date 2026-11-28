//! Everything the windows show, owned on the Rust side. The front end gets a JSON
//! snapshot (`View`) whenever it changes and calls commands for anything it wants done.
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use starwing_core::{
    auth::{Api, ApiError, OrgAction, OrgDetails, Organization, Profile, Wing},
    game::{self, HudTelemetry},
    gamelog::{self, LogEvent, LogIntel, Mission, Presence, place_name},
    live::{self, Connection, WingView},
    netprobe, setup,
};
use std::{path::PathBuf, sync::mpsc};
use tauri::{AppHandle, Manager};
use tokio::{runtime::Runtime, sync::watch, task::JoinHandle};
use url::Url;

pub const UI_ZOOM: (f64, f64) = (0.5, 2.0);
pub const OVERLAY_SCALE: (f64, f64) = (0.6, 1.6);

#[derive(Clone, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub server: String,
    /// Physical pixels, where the overlay was last left.
    pub overlay_position: Option<[i32; 2]>,
    pub hud_background_transparency: f64,
    pub telemetry_setup_seen: bool,
    /// How much the overlay bends toward the screen edge, like the game's visor HUD.
    pub visor_curve: f64,
    pub overlay_scale: f64,
    /// Full cards in the overlay instead of one line per pilot.
    pub overlay_detailed: bool,
    /// Game.log path; empty means find it.
    pub game_log: String,
    /// Main window zoom, for high-DPI screens. The overlay has its own size.
    pub ui_zoom: f64,
    /// The Org View's intel column is expanded.
    pub intel_open: bool,
    pub show_overlay: bool,
    /// The close button hides StarWing to the tray instead of quitting.
    pub close_to_tray: bool,
    /// Where the main window was left, in physical pixels.
    pub main_window: Option<WindowPlace>,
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
            overlay_position: None,
            hud_background_transparency: 0.,
            telemetry_setup_seen: false,
            visor_curve: 0.12,
            overlay_scale: 1.,
            overlay_detailed: false,
            game_log: String::new(),
            ui_zoom: 1.,
            intel_open: true,
            show_overlay: true,
            close_to_tray: true,
            main_window: None,
        }
    }
}

impl Settings {
    fn chosen_log(&self) -> Option<PathBuf> {
        let path = self.game_log.trim();
        (!path.is_empty()).then(|| path.into())
    }

    fn clamp(&mut self) {
        self.ui_zoom = self.ui_zoom.clamp(UI_ZOOM.0, UI_ZOOM.1);
        self.overlay_scale = self.overlay_scale.clamp(OVERLAY_SCALE.0, OVERLAY_SCALE.1);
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
}

struct Live {
    task: JoinHandle<()>,
    view: watch::Receiver<WingView>,
}

pub struct Core {
    runtime: Runtime,
    pub settings: Settings,
    /// Settings changed since they were last written to disk.
    pub dirty: bool,
    pub wayland: bool,
    /// The overlay takes clicks so it can be dragged. Never saved.
    pub adjust_overlay: bool,
    api: Option<Api>,
    session: Option<Session>,
    pairing: Option<(String, Url)>,
    message: Option<String>,
    account_task: Option<JoinHandle<()>>,
    events: mpsc::Receiver<AccountEvent>,
    notify: mpsc::Sender<AccountEvent>,
    game: watch::Receiver<game::GameState>,
    intel: watch::Receiver<LogIntel>,
    game_log: watch::Sender<Option<PathBuf>>,
    pub telemetry_setup: bool,
    live: Option<Live>,
    org: Option<OrgDetails>,
    org_task: Option<JoinHandle<()>>,
    /// Last profile poll while there's no live link (see `tick`).
    profile_polled: std::time::Instant,
}

/// Without a live link (no org chosen, or waiting for a wing) nothing tells the app that
/// an admin assigned you or that the Discord join went through, so it asks this often.
const PROFILE_POLL: std::time::Duration = std::time::Duration::from_secs(30);

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("settings.json"))
}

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
        runtime.spawn(game::collect(game_output));
        let (intel_output, intel) = watch::channel(LogIntel::default());
        let (game_log, chosen_log) = watch::channel(settings.chosen_log());
        let (ping_output, ping) = watch::channel(None);
        runtime.spawn(gamelog::collect(intel_output, chosen_log, ping));
        runtime.spawn(netprobe::run(intel.clone(), ping_output));
        let telemetry_setup = !settings.telemetry_setup_seen && !setup::configured();
        let mut core = Self {
            runtime,
            settings,
            dirty: false,
            wayland: cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some(),
            adjust_overlay: false,
            api: None,
            session: None,
            pairing: None,
            message: None,
            account_task: None,
            events,
            notify,
            game,
            intel,
            game_log,
            telemetry_setup,
            live: None,
            org: None,
            org_task: None,
            profile_polled: std::time::Instant::now(),
        };
        core.restore_session();
        core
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
        settings.overlay_position = self.settings.overlay_position;
        if settings.chosen_log() != self.settings.chosen_log() {
            self.game_log.send_replace(settings.chosen_log());
        }
        self.dirty |= settings != self.settings;
        std::mem::replace(&mut self.settings, settings)
    }

    fn restore_session(&mut self) {
        let Ok(api) = Api::new(&self.settings.server) else {
            return;
        };
        self.api = Some(api.clone());
        let notify = self.notify.clone();
        self.account_task = Some(self.runtime.spawn(async move {
            let reader = api.clone();
            let token = tokio::task::spawn_blocking(move || reader.load_token())
                .await
                .ok()
                .flatten();
            if let Some(token) = token {
                let event = match api.profile(&token).await {
                    Ok(profile) => AccountEvent::SignedIn(token, profile),
                    Err(error) => profile_error(error),
                };
                let _ = notify.send(event);
            }
        }));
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
        let notify = self.notify.clone();
        self.account_task = Some(self.runtime.spawn(async move {
            if let Err(error) = link_desktop(api, &notify).await {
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
        self.account_task = Some(self.runtime.spawn(async move {
            let event = match api.profile(&token).await {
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
    pub fn tick(&mut self) {
        while let Ok(event) = self.events.try_recv() {
            match event {
                AccountEvent::Pairing(code, url) => self.pairing = Some((code, url)),
                AccountEvent::SignedIn(token, profile) => {
                    self.pairing = None;
                    self.message = None;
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
        if self.session.is_some()
            && self.live.is_none()
            && !self.account_busy()
            && self.profile_polled.elapsed() >= PROFILE_POLL
        {
            self.profile_polled = std::time::Instant::now();
            self.refresh_profile();
        }
    }

    fn apply_profile(&mut self, profile: Profile) {
        let access = |core: &Self| core.active_org().map(|org| (org.wing_id.clone(), org.role));
        let previous = access(self);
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
        if org.wing_id.is_none() && !org.role.sees_org() {
            return;
        }
        let (output, view) = watch::channel(WingView::default());
        let task = self.runtime.spawn(live::run(
            api.clone(),
            org.org_id.clone(),
            session.token.clone(),
            self.game.clone(),
            self.intel.clone(),
            output,
        ));
        self.live = Some(Live { task, view });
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
        let intel = self.intel.borrow().clone();
        let own_id = self.own_member_id();
        // The server never echoes your own reading, so your row comes from local data.
        let wing = self.live.as_ref().map(|live| {
            let view = live.view.borrow().clone();
            let view = view.with_own(own_id.as_deref(), game_hud(&self.game), &intel);
            WingState::from(&view)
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
            local: LocalView {
                hud,
                receiving,
                presence: PresenceView::from(&intel.presence),
                missions: intel.missions.clone(),
                log_source: intel.source.as_ref().map(|path| path.display().to_string()),
            },
            settings: self.settings.clone(),
            adjust_overlay: self.adjust_overlay,
            telemetry_setup: self.telemetry_setup,
            telemetry_supported: setup::SUPPORTED,
            wayland: self.wayland,
            linux: cfg!(target_os = "linux"),
        }
    }
}

fn game_hud(game: &watch::Receiver<game::GameState>) -> Option<HudTelemetry> {
    game.borrow().hud(tokio::time::Instant::now())
}

async fn link_desktop(api: Api, notify: &mpsc::Sender<AccountEvent>) -> Result<(), ApiError> {
    let link = api.start_pairing().await?;
    let _ = open::that_detached(link.verification_url.as_str());
    let _ = notify.send(AccountEvent::Pairing(
        link.code.clone(),
        link.verification_url.clone(),
    ));
    let token = api.wait_for_pairing(link).await?;
    let profile = api.profile(&token).await?;
    let (credentials, saved) = (api, token.clone());
    let _ = tokio::task::spawn_blocking(move || credentials.save_token(&saved)).await;
    let _ = notify.send(AccountEvent::SignedIn(token, profile));
    Ok(())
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
    pairing: Option<PairingView>,
    message: Option<String>,
    session: Option<SessionView>,
    active_org: Option<Organization>,
    own_id: Option<String>,
    org: Option<OrgDetails>,
    org_loading: bool,
    wing: Option<WingState>,
    local: LocalView,
    settings: Settings,
    adjust_overlay: bool,
    telemetry_setup: bool,
    telemetry_supported: bool,
    wayland: bool,
    linux: bool,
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
    hud: Option<HudTelemetry>,
    receiving: bool,
    presence: PresenceView,
    missions: Vec<Mission>,
    log_source: Option<String>,
}

/// Game.log presence with place codes already turned into names.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PresenceView {
    shard: Option<String>,
    armistice: bool,
    place: Option<String>,
    qt: Option<String>,
    /// Round trip to the shard's cloud region, in ms (`netprobe`).
    ping: Option<u32>,
}

impl From<&Presence> for PresenceView {
    fn from(presence: &Presence) -> Self {
        Self {
            shard: presence.shard.clone(),
            armistice: presence.armistice == Some(true),
            place: presence.location.as_deref().map(place_name),
            qt: presence.qt_destination.as_deref().map(place_name),
            ping: presence.ping_ms,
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
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MemberView {
    member_id: String,
    display_name: String,
    wing_id: Option<String>,
    connected: bool,
    hud: Option<std::sync::Arc<HudTelemetry>>,
    presence: Option<PresenceView>,
    missions: Vec<Mission>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FeedView {
    member_id: String,
    event: LogEvent,
}

impl From<&WingView> for WingState {
    fn from(view: &WingView) -> Self {
        Self {
            connection: view.connection,
            org_view: view.org_view,
            wings: view.wings.clone(),
            members: view
                .members
                .iter()
                .map(|member| MemberView {
                    member_id: member.member_id.clone(),
                    display_name: member.display_name.clone(),
                    wing_id: member.wing_id.clone(),
                    connected: member.connected(),
                    hud: member.hud(),
                    presence: member.presence.as_ref().map(PresenceView::from),
                    missions: member.missions().to_vec(),
                })
                .collect(),
            feed: view
                .feed
                .iter()
                .map(|entry| FeedView {
                    member_id: entry.member_id.clone(),
                    event: entry.event.clone(),
                })
                .collect(),
        }
    }
}
