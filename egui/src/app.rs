use crate::{
    auth::{Api, ApiError, OrgAction, OrgDetails, Profile, Role},
    game, gamelog, hud,
    live::{self, Connection, WingView},
    org, telemetry_setup,
};
use eframe::egui::{
    self, Frame, Pos2, RichText, ScrollArea, Ui, ViewportBuilder, ViewportCommand, ViewportId,
};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use std::{sync::mpsc, time::Duration};
use tokio::{runtime::Runtime, sync::watch, task::JoinHandle};
use url::Url;

/// Where "Reset overlay" puts the window: near the top-left of the main screen.
const OVERLAY_HOME: [f32; 2] = [40., 40.];
const OVERLAY_SCALE: std::ops::RangeInclusive<f32> = 0.6..=1.6;
const UI_ZOOM: std::ops::RangeInclusive<f32> = 0.5..=2.0;

#[derive(Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    server: String,
    overlay_position: Option<[f32; 2]>,
    #[serde(alias = "hud_opacity")]
    hud_background_transparency: f32,
    telemetry_setup_seen: bool,
    /// How much the overlay bends toward the screen edge, like the game's visor HUD.
    visor_curve: f32,
    /// Overlay size relative to the main window.
    overlay_scale: f32,
    /// Full cards in the overlay instead of one line per pilot.
    overlay_detailed: bool,
    /// Game.log path; empty means find it.
    game_log: String,
    /// Main window zoom, for high-DPI screens. The overlay has its own size.
    ui_zoom: f32,
    /// The Org View's intel column is expanded.
    intel_open: bool,
}

impl Settings {
    fn chosen_log(&self) -> Option<std::path::PathBuf> {
        let path = self.game_log.trim();
        (!path.is_empty()).then(|| path.into())
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            server: String::new(),
            overlay_position: None,
            hud_background_transparency: 1.,
            telemetry_setup_seen: false,
            visor_curve: 0.12,
            overlay_scale: 1.,
            overlay_detailed: false,
            game_log: String::new(),
            ui_zoom: 1.,
            intel_open: true,
        }
    }
}

struct Session {
    token: String,
    profile: Profile,
    active_org_id: Option<String>,
}

impl Session {
    fn new(token: String, profile: Profile) -> Self {
        Self {
            token,
            profile,
            active_org_id: None,
        }
    }

    fn active_org(&self) -> Option<&crate::auth::Organization> {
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

#[derive(Clone, Copy, Default, PartialEq)]
enum Tab {
    #[default]
    Me,
    Org,
    Settings,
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

#[derive(Clone)]
struct AccountEvents {
    sender: mpsc::Sender<AccountEvent>,
    context: egui::Context,
}

impl AccountEvents {
    fn send(&self, event: AccountEvent) {
        if self.sender.send(event).is_ok() {
            self.context.request_repaint();
        }
    }
}

struct Live {
    task: JoinHandle<()>,
    view: watch::Receiver<WingView>,
}

pub struct StarWing {
    runtime: Runtime,
    settings: Settings,
    wayland: bool,
    show_overlay: bool,
    adjust_overlay: bool,
    reset_overlay: bool,
    overlay_height: f32,
    overlay_width: f32,
    /// What the width was fitted to: (people shown, detailed). Width only shrinks when it changes.
    overlay_fit: (usize, bool),
    api: Option<Api>,
    session: Option<Session>,
    pairing: Option<(String, Url)>,
    message: Option<String>,
    account_task: Option<JoinHandle<()>>,
    events: mpsc::Receiver<AccountEvent>,
    notify: AccountEvents,
    game: watch::Receiver<game::GameState>,
    intel: watch::Receiver<gamelog::LogIntel>,
    /// The Game.log path from Settings, for the log reader.
    game_log: watch::Sender<Option<std::path::PathBuf>>,
    telemetry_setup: Option<telemetry_setup::Prompt>,
    live: Option<Live>,
    tab: Tab,
    org: Option<OrgDetails>,
    org_task: Option<JoinHandle<()>>,
    drafts: org::Drafts,
}

impl StarWing {
    pub fn new(creation: &eframe::CreationContext<'_>, runtime: Runtime) -> Self {
        let mut settings: Settings = creation
            .storage
            .and_then(|storage| eframe::get_value(storage, "starwing"))
            .unwrap_or_default();
        if settings.server.is_empty() {
            settings.server = option_env!("STARWING_SERVER")
                .unwrap_or("https://starwing.dev")
                .into();
        }
        settings.ui_zoom = settings.ui_zoom.clamp(*UI_ZOOM.start(), *UI_ZOOM.end());
        hud::install_theme(&creation.egui_ctx);
        // The App zoom setting owns the zoom; Ctrl +/- would be undone next frame.
        creation
            .egui_ctx
            .options_mut(|options| options.zoom_with_keyboard = false);
        let (notify, events) = mpsc::channel();
        let (game_output, game) = watch::channel(game::GameState::default());
        runtime.spawn(game::collect(game_output));
        let (intel_output, intel) = watch::channel(gamelog::LogIntel::default());
        let (game_log, chosen_log) = watch::channel(settings.chosen_log());
        // The egui window doesn't show the shard ping; its reader just gets a quiet channel.
        let (_, no_ping) = watch::channel(None);
        runtime.spawn(gamelog::collect(intel_output, chosen_log, no_ping));
        let telemetry_setup = (!settings.telemetry_setup_seen && !telemetry_setup::configured())
            .then(telemetry_setup::Prompt::default);
        let mut app = Self {
            runtime,
            settings,
            wayland: cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some(),
            show_overlay: true,
            adjust_overlay: false,
            reset_overlay: false,
            overlay_height: 300.,
            overlay_width: 420.,
            overlay_fit: (0, false),
            api: None,
            session: None,
            pairing: None,
            message: None,
            account_task: None,
            events,
            notify: AccountEvents {
                sender: notify,
                context: creation.egui_ctx.clone(),
            },
            game,
            intel,
            game_log,
            telemetry_setup,
            live: None,
            tab: Tab::Me,
            org: None,
            org_task: None,
            drafts: org::Drafts::default(),
        };
        app.restore_session();
        app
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
                notify.send(event);
            }
        }));
    }

    fn begin_signin(&mut self) {
        let api = match Api::new(&self.settings.server) {
            Ok(api) => api,
            Err(error) => {
                self.message = Some(error.to_string());
                return;
            }
        };
        self.settings.server = api.origin().into();
        self.api = Some(api.clone());
        self.message = None;
        let notify = self.notify.clone();
        self.account_task = Some(self.runtime.spawn(async move {
            if let Err(error) = link_desktop(api, &notify).await {
                notify.send(AccountEvent::Error(error.to_string()));
            }
        }));
    }

    fn refresh_profile(&mut self) {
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
            notify.send(event);
        }));
    }

    fn join_discord_organization(&mut self, guild_id: String) {
        let (Some(api), Some(session)) = (&self.api, &self.session) else {
            return;
        };
        if self.account_busy() {
            return;
        }
        self.message = None;
        let (api, token, notify) = (api.clone(), session.token.clone(), self.notify.clone());
        self.account_task = Some(self.runtime.spawn(async move {
            let event = match api.join_discord_organization(&token, &guild_id).await {
                Ok(profile) => AccountEvent::Profile(profile),
                Err(error) => profile_error(error),
            };
            notify.send(event);
        }));
    }

    fn account_busy(&self) -> bool {
        self.account_task
            .as_ref()
            .is_some_and(|task| !task.is_finished())
    }

    fn abort_account(&mut self) {
        if let Some(task) = self.account_task.take() {
            task.abort();
        }
        let (sender, events) = mpsc::channel();
        self.notify.sender = sender;
        self.events = events;
        self.pairing = None;
    }

    fn sign_out(&mut self, revoke: bool) {
        self.abort_account();
        self.stop_live();
        let session = self.session.take();
        let Some(api) = self.api.clone() else { return };
        let notify = self.notify.clone();
        self.account_task = Some(self.runtime.spawn(async move {
            let credentials = api.clone();
            let _ = tokio::task::spawn_blocking(move || credentials.forget_token()).await;
            if let (true, Some(session)) = (revoke, session)
                && api.sign_out(&session.token).await.is_err()
            {
                notify.send(AccountEvent::Error(
                    "Signed out locally. The server could not be reached.".into(),
                ));
            }
        }));
    }

    fn process_events(&mut self) {
        while let Ok(event) = self.events.try_recv() {
            match event {
                AccountEvent::Pairing(code, url) => self.pairing = Some((code, url)),
                AccountEvent::SignedIn(token, profile) => {
                    self.pairing = None;
                    self.message = None;
                    self.stop_live();
                    self.session = Some(Session::new(token, profile));
                }
                AccountEvent::Profile(profile) => self.apply_profile(profile),
                AccountEvent::Org(details) => {
                    let mapping = |details: &OrgDetails| {
                        details.discord_guild.as_ref().map(|guild| {
                            (guild.ops_role_id.clone(), guild.commander_role_id.clone())
                        })
                    };
                    if let Some(details) = &details
                        && self.org.as_ref().map(mapping) != Some(mapping(details))
                    {
                        self.drafts.load(details);
                    }
                    self.org = details;
                }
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
    }

    fn apply_profile(&mut self, profile: Profile) {
        let access = |app: &Self| app.active_org().map(|org| (org.wing_id.clone(), org.role));
        let previous = access(self);
        if let Some(session) = &mut self.session {
            session.replace_profile(profile);
        }
        self.message = None;
        if previous != access(self) || self.live.is_none() {
            self.start_live();
            self.load_org(None);
        }
    }

    /// Opens an org (or returns to the picker with `None`).
    fn select_org(&mut self, org_id: Option<String>) {
        if let Some(session) = self.session.as_mut() {
            session.active_org_id = org_id;
        }
        if let Some(task) = self.org_task.take() {
            task.abort();
        }
        self.org = None;
        self.tab = Tab::Me;
        self.start_live();
        self.load_org(None);
    }

    fn org_loading(&self) -> bool {
        self.org_task
            .as_ref()
            .is_some_and(|task| !task.is_finished())
    }

    /// Loads the org management view, applying `action` first.
    fn load_org(&mut self, action: Option<OrgAction>) {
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
            notify.send(event);
        }));
    }

    fn active_org(&self) -> Option<&crate::auth::Organization> {
        self.session.as_ref()?.active_org()
    }

    fn stop_live(&mut self) {
        if let Some(live) = self.live.take() {
            live.task.abort();
        }
    }

    fn start_live(&mut self) {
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

    fn view(&self) -> Option<WingView> {
        self.live.as_ref().map(|live| live.view.borrow().clone())
    }

    fn watch_access(&mut self, view: Option<&WingView>) {
        match view.map(|view| view.connection) {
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
    }

    fn sign_in_controls(&mut self, ui: &mut Ui) {
        let busy = self.account_busy();
        ui.label(hud::text("SERVER", 12., hud::ORANGE));
        ui.add_enabled(
            !busy,
            egui::TextEdit::singleline(&mut self.settings.server)
                .hint_text("https://starwing.dev")
                .desired_width(f32::INFINITY),
        );
        ui.add_space(6.);
        if let Some((code, url)) = &self.pairing {
            let url = url.clone();
            ui.label("Match this code in your browser.");
            ui.label(RichText::new(code).size(34.).color(hud::AMBER).strong());
            ui.horizontal(|ui| {
                if ui.button("Open sign-in page").clicked() {
                    let _ = open::that_detached(url.as_str());
                }
                if ui.button("Cancel").clicked() {
                    self.abort_account();
                }
            });
        } else if ui
            .add_enabled(!busy, wide("Sign in with Discord", ui))
            .clicked()
        {
            self.begin_signin();
        } else if busy {
            ui.spinner();
        }
    }

    fn pilot_controls(&mut self, ui: &mut Ui) {
        let Some(session) = self.session.as_ref() else {
            return;
        };
        let busy = self.account_busy();
        let name = session.profile.display_name.to_uppercase();
        let in_org = session.active_org().is_some();
        let (mut sign_out, mut refresh, mut leave) = (false, false, false);
        hud::section(ui, "PILOT", hud::ORANGE, |ui| {
            ui.horizontal(|ui| {
                if in_org {
                    leave = hud::leave_button(ui, "Disconnect from this organization");
                }
                ui.label(hud::text(&name, 19., hud::WHITE));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    sign_out = ui.button("Sign out").clicked();
                    refresh = ui
                        .add_enabled(!busy, egui::Button::new("Refresh"))
                        .on_hover_text("Refresh organizations")
                        .clicked();
                });
            });
        });
        if sign_out {
            self.sign_out(true);
        } else if leave {
            self.select_org(None);
        } else if refresh {
            self.refresh_profile();
        }
    }

    fn organization_chooser(&mut self, ui: &mut Ui) {
        let Some(session) = self.session.as_ref() else {
            return;
        };
        let busy = self.account_busy();
        if session.profile.organizations.is_empty() {
            ui.label("You haven’t joined a StarWing organization yet.");
        } else {
            ui.label(hud::text("CHOOSE AN ORGANIZATION", 12., hud::ORANGE));
        }
        let mut selected = None;
        let mut join = None;
        for org in &session.profile.organizations {
            let wing = org.wing_name.as_deref().unwrap_or("NO WING").to_uppercase();
            let label = format!(
                "{}   ·   {} · {}",
                org.name.to_uppercase(),
                org.role.label(),
                wing
            );
            if ui.add(wide(&label, ui)).clicked() {
                selected = Some(org.org_id.clone());
            }
        }
        if !session.profile.discord_organizations.is_empty() {
            ui.add_space(4.);
            ui.label(hud::text("AVAILABLE THROUGH DISCORD", 12., hud::ORANGE));
        }
        for org in &session.profile.discord_organizations {
            if ui
                .add_enabled(!busy, wide(&format!("Join {}", org.name), ui))
                .clicked()
            {
                join = Some(org.guild_id.clone());
            }
        }
        ui.add_space(4.);
        if let Some(api) = &self.api
            && ui
                .button("Create an organization on the web")
                .on_hover_text("Pick a Discord server you manage and add the StarWing bot.")
                .clicked()
        {
            let _ = open::that_detached(format!("{}dashboard", api.origin()));
        }
        if let Some(guild_id) = join {
            self.join_discord_organization(guild_id);
        }
        if let Some(org_id) = selected {
            self.select_org(Some(org_id));
        }
    }

    fn live_controls(&mut self, ui: &mut Ui, view: Option<&WingView>) {
        let Some(view) = view else {
            hud::status(ui, "LINK", "NO WING ASSIGNMENT", hud::GREY);
            return;
        };
        match view.connection {
            Connection::Connecting => hud::status(ui, "LINK", "CONNECTING…", hud::AMBER),
            Connection::Offline => hud::status(ui, "LINK", "LOST · RETRYING…", hud::RED),
            Connection::AssignmentChanged => {
                hud::status(ui, "LINK", "CHECKING WING ASSIGNMENT…", hud::AMBER)
            }
            Connection::Replaced => {
                hud::status(ui, "LINK", "OPEN ON ANOTHER CLIENT", hud::RED);
                if ui.button("Connect here").clicked() {
                    self.start_live();
                }
            }
            Connection::Connected => {
                let scope = if view.org_view {
                    "ESTABLISHED · ORG VIEW"
                } else {
                    "ESTABLISHED"
                };
                hud::status(ui, "LINK", scope, hud::GREEN);
            }
            Connection::SessionExpired => {}
        }
    }

    fn me_tab(&mut self, ui: &mut Ui, view: Option<&WingView>, local: Option<&game::HudTelemetry>) {
        let Some(org) = self.active_org() else { return };
        let (role, wing) = (org.role, org.wing_name.clone());
        let name = self
            .session
            .as_ref()
            .map(|session| session.profile.display_name.to_uppercase())
            .unwrap_or_default();
        let mut leave = false;
        hud::section(ui, "PILOT", hud::ORANGE, |ui| {
            ui.horizontal(|ui| {
                leave = hud::leave_button(ui, "Disconnect from this organization");
                ui.label(hud::text(&name, 19., hud::WHITE));
                hud::tag(ui, role.label(), hud::AMBER, 12.);
            });
            match wing {
                Some(wing) => hud::status(ui, "WING", &wing.to_uppercase(), hud::GREEN),
                None => hud::status(ui, "WING", "AWAITING ASSIGNMENT", hud::AMBER),
            }
        });
        let intel = self.intel.borrow().clone();
        hud::card(
            ui,
            "YOU",
            local,
            "NO GAME DATA",
            Some(&intel.presence),
            hud::PANEL,
            |ui| {
                if local.is_none() {
                    hud::status(ui, "GAME FEED", "AWAITING 127.0.0.1:2942", hud::GREY);
                }
                hud::contracts(ui, &[("YOU", &intel.missions)]);
            },
        );
        if let Some(view) = view {
            let entries: Vec<_> = view
                .feed
                .iter()
                .rev()
                .take(10)
                .map(|entry| (hud::name_of(view, &entry.member_id), &entry.event))
                .collect();
            hud::feed(ui, &entries, hud::PANEL, true);
        }
        let accent = match view.map(|view| &view.connection) {
            Some(Connection::Connected) => hud::GREEN,
            Some(Connection::Offline | Connection::Replaced) => hud::RED,
            _ => hud::AMBER,
        };
        hud::section(ui, "WING LINK", accent, |ui| self.live_controls(ui, view));
        if leave {
            self.select_org(None);
        }
    }

    /// Intel lives in its own right column so new events don't shove the wings around.
    fn intel_column(&mut self, ctx: &egui::Context, view: Option<&WingView>, edge: egui::Margin) {
        let frame = Frame::new()
            .fill(hud::BACKGROUND)
            .inner_margin(egui::Margin {
                top: 4,
                left: 4,
                ..edge
            });
        if !self.settings.intel_open {
            let count = view.map_or(0, |view| view.feed.len());
            egui::SidePanel::right("intel-rail")
                .frame(frame)
                .exact_width(28.)
                .resizable(false)
                .show_separator_line(false)
                .show(ctx, |ui| {
                    if hud::rail(ui, "INTEL", count, hud::RED) {
                        self.settings.intel_open = true;
                    }
                });
            return;
        }
        egui::SidePanel::right("intel")
            .frame(frame)
            .default_width(320.)
            .width_range(220.0..=640.)
            .show_separator_line(false)
            .show(ctx, |ui| {
                hud::panel(ui, hud::RED, hud::PANEL, |ui| {
                    ui.horizontal(|ui| {
                        hud::tag(ui, "INTEL", hud::RED, 13.);
                        let width = (ui.available_width() - 30.).max(0.);
                        let (rect, _) =
                            ui.allocate_exact_size(egui::vec2(width, 16.), egui::Sense::hover());
                        let stroke = egui::Stroke::new(1., hud::RED.gamma_multiply(0.4));
                        ui.painter().hline(rect.x_range(), rect.center().y, stroke);
                        if hud::chevron(ui, true) {
                            self.settings.intel_open = false;
                        }
                    });
                    ui.add_space(3.);
                    ScrollArea::vertical()
                        .auto_shrink(false)
                        .show(ui, |ui| org::intel(ui, view));
                });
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

    fn org_tab(&mut self, ui: &mut Ui, view: Option<&WingView>) {
        let own_id = self.own_member_id();
        let local = self.game.borrow().hud(tokio::time::Instant::now());
        let view = view.map(|view| {
            view.clone()
                .with_own(own_id.as_deref(), local, &self.intel.borrow())
        });
        let view = view.as_ref();
        let loading = self.org_loading();
        if ui
            .add_enabled(!loading, egui::Button::new("Refresh"))
            .clicked()
        {
            self.load_org(None);
        }
        ui.add_space(4.);
        if let Some(action) = org::show(ui, self.org.as_ref(), view, loading, &mut self.drafts) {
            self.load_org(Some(action));
        }
    }

    fn settings_tab(&mut self, ui: &mut Ui) {
        let overlay = if self.wayland { "COMPANION" } else { "OVERLAY" };
        hud::section(ui, overlay, hud::ORANGE, |ui| self.overlay_controls(ui));
        let mut change = false;
        let origin = self.api.as_ref().map(|api| api.origin().to_owned());
        hud::section(ui, "ACCOUNT", hud::ORANGE, |ui| {
            if let Some(origin) = &origin {
                hud::status(ui, "SERVER", origin, hud::WHITE);
            }
            ui.horizontal(|ui| {
                change = ui.button("Change organization").clicked();
                if let Some(origin) = &origin
                    && ui
                        .button("Open web dashboard")
                        .on_hover_text("Link Discord servers and create invites.")
                        .clicked()
                {
                    let _ = open::that_detached(format!("{origin}dashboard"));
                }
            });
        });
        self.pilot_controls(ui);
        if change {
            self.select_org(None);
        }
        let mut action = None;
        let mut refresh_roles = false;
        let loading = self.org_loading();
        if let Some(details) = self
            .org
            .as_ref()
            .filter(|details| details.you.role == Role::Admin)
        {
            hud::section(ui, "DISCORD ROLES", hud::ORANGE, |ui| {
                if details.discord_guild.is_some() {
                    ui.horizontal(|ui| {
                        refresh_roles = ui
                            .add_enabled(!loading, egui::Button::new("Refresh Discord roles"))
                            .clicked();
                        if loading {
                            ui.spinner();
                        }
                    });
                }
                action = ui
                    .add_enabled_ui(!loading, |ui| org::roles(ui, details, &mut self.drafts))
                    .inner;
            });
        }
        if let Some(action) = action {
            self.load_org(Some(action));
        } else if refresh_roles {
            self.message = None;
            self.load_org(None);
        }
    }

    fn overlay_controls(&mut self, ui: &mut Ui) {
        if self
            .game
            .borrow()
            .has_telemetry(tokio::time::Instant::now())
        {
            hud::status(ui, "GAME FEED", "RECEIVING", hud::GREEN);
        } else {
            hud::status(ui, "GAME FEED", "AWAITING 127.0.0.1:2942", hud::GREY);
            if telemetry_setup::SUPPORTED && ui.button("Telemetry setup").clicked() {
                self.telemetry_setup = Some(telemetry_setup::Prompt::default());
            }
        }
        self.game_log_controls(ui);
        ui.add(
            egui::Slider::new(&mut self.settings.ui_zoom, UI_ZOOM)
                .text("App zoom")
                .custom_formatter(|value, _| format!("{:.0}%", value * 100.)),
        );
        ui.checkbox(
            &mut self.show_overlay,
            if self.wayland {
                "Show companion window"
            } else {
                "Show overlay"
            },
        );
        if self.show_overlay {
            ui.add(
                egui::Slider::new(&mut self.settings.hud_background_transparency, 0.0..=1.0)
                    .text("Overlay transparency")
                    .custom_formatter(|value, _| format!("{:.0}%", value * 100.)),
            );
            ui.add(
                egui::Slider::new(&mut self.settings.overlay_scale, OVERLAY_SCALE)
                    .text("Overlay size")
                    .custom_formatter(|value, _| format!("{:.0}%", value * 100.)),
            );
            ui.checkbox(
                &mut self.settings.overlay_detailed,
                "Detailed overlay (full cards instead of one line per pilot)",
            );
            if !self.wayland {
                ui.add(
                    egui::Slider::new(&mut self.settings.visor_curve, 0.0..=0.4)
                        .text("Visor curve")
                        .custom_formatter(|value, _| format!("{:.0}%", value * 100.)),
                );
            }
        }
        if self.show_overlay && !self.wayland {
            ui.horizontal(|ui| {
                ui.checkbox(&mut self.adjust_overlay, "Reposition overlay");
                self.reset_overlay |= ui
                    .button("Reset overlay")
                    .on_hover_text("Move the overlay back to the top-left of the main screen.")
                    .clicked();
            });
        }
    }

    /// Where Game.log is read from, and an override for installs we can't find.
    fn game_log_controls(&mut self, ui: &mut Ui) {
        match self.intel.borrow().source.as_deref() {
            Some(path) => hud::status(ui, "GAME LOG", &path.display().to_string(), hud::GREEN),
            None => hud::status(ui, "GAME LOG", "NOT FOUND", hud::AMBER),
        }
        ui.horizontal(|ui| {
            let edit = egui::TextEdit::singleline(&mut self.settings.game_log)
                .hint_text("Auto-detect (or paste the full path to Game.log)")
                .desired_width(ui.available_width());
            if ui.add(edit).changed() {
                self.game_log.send_replace(self.settings.chosen_log());
            }
        });
        if cfg!(target_os = "linux") {
            ui.label(hud::text(
                "On Linux it's inside your Wine prefix, e.g. ~/Games/star-citizen/drive_c/Program Files/Roberts Space Industries/StarCitizen/LIVE/Game.log",
                12.,
                hud::GREY,
            ));
        }
    }

    fn overlay(
        &mut self,
        ctx: &egui::Context,
        view: Option<&WingView>,
        local: Option<&game::HudTelemetry>,
    ) {
        let wing = self.active_org().and_then(|org| org.wing_name.clone());
        let wing_id = self.active_org().and_then(|org| org.wing_id.clone());
        let wing_color = self.org.as_ref().and_then(|details| {
            let wing = details
                .wings
                .iter()
                .find(|wing| Some(&wing.id) == wing_id.as_ref())?;
            hud::parse_color(wing.color.as_deref()?)
        });
        let title = wing.as_ref().map_or_else(
            || "StarWing HUD".into(),
            |wing| format!("StarWing / {wing}"),
        );
        let lock = !self.adjust_overlay;
        let transparency = self.settings.hud_background_transparency;
        let detailed = self.settings.overlay_detailed;
        let scale = self
            .settings
            .overlay_scale
            .clamp(*OVERLAY_SCALE.start(), *OVERLAY_SCALE.end());
        let presence = self.intel.borrow().presence.clone();
        let shown = usize::from(local.is_some())
            + view.map_or(0, |view| {
                view.members.iter().filter(|m| m.connected()).count()
            });
        let wayland = self.wayland;
        // The Wayland companion is a normal window, so it stays flat.
        let visor = if wayland {
            0.
        } else {
            self.settings.visor_curve.clamp(0., 0.4)
        };
        let mut builder = ViewportBuilder::default()
            .with_title(title.clone())
            .with_transparent(true)
            .with_inner_size([self.overlay_width, self.overlay_height * (1. + visor)])
            .with_min_inner_size([300., 60.]);
        if !wayland {
            builder = builder
                .with_decorations(false)
                // Constant on purpose: egui rebuilds a window when `active` changes, and the
                // rebuilt overlay panics on Linux ("the user callback was never called").
                // Repositioning only needs click-through off, which is a live command.
                .with_active(false)
                .with_always_on_top()
                .with_mouse_passthrough(lock)
                .with_taskbar(false);
            // While repositioning the OS owns the window; re-sending the last recorded
            // position every frame lags the drag by a frame and makes it jitter.
            if lock && let Some([x, y]) = self.settings.overlay_position {
                builder = builder.with_position(Pos2::new(x, y));
            }
        }
        let id = ViewportId::from_hash_of("wing");
        if std::mem::take(&mut self.reset_overlay) && !wayland {
            let [x, y] = OVERLAY_HOME;
            self.settings.overlay_position = Some(OVERLAY_HOME);
            ctx.send_viewport_cmd_to(id, ViewportCommand::OuterPosition(Pos2::new(x, y)));
        }
        // Zoom only the overlay's pass: egui's zoom is per context, and the overlay shares
        // the main window's. Writing the option directly (not set_zoom_factor) skips the
        // repaint request that toggling it every frame would cause.
        let zoom = ctx.options(|options| options.zoom_factor);
        ctx.options_mut(|options| options.zoom_factor = scale);
        ctx.show_viewport_immediate(id, builder, |ctx, _| {
            if ctx.input(|input| input.viewport().close_requested()) {
                self.show_overlay = false;
            }
            if !wayland
                && !lock
                && let Some(rect) = ctx.input(|input| input.viewport().outer_rect)
            {
                self.settings.overlay_position = Some([rect.min.x, rect.min.y]);
            }
            let size = egui::CentralPanel::default()
                .frame(Frame::new().inner_margin(3))
                .show(ctx, |ui| {
                    let overlay = hud::Overlay {
                        wing: wing.as_deref(),
                        wing_color,
                        view,
                        local,
                        presence: Some(&presence),
                        movable: !wayland && !lock,
                        // Windows fades the whole window instead (see set_overlay_opacity).
                        background_transparency: if cfg!(windows) { 0. } else { transparency },
                        fit: !wayland,
                        detailed,
                    };
                    hud::paint(ui, &overlay)
                })
                .inner;
            // Fit the borderless overlay to its cards so nothing is clipped or scrolled.
            // ponytail: capped at 1000 px; add scrolling if wings get larger than that.
            if !wayland {
                self.overlay_height = (size.y + 6.).clamp(60., 1000.).ceil();
                // Right edge of the widest row, plus the card's right padding and frame.
                // Grow-only while the same people are shown, so changing numbers don't
                // make the window twitch; refit when someone joins/leaves or the mode flips.
                let needed = (size.x + 12.).clamp(300., 1600.).ceil();
                if self.overlay_fit == (shown, detailed) {
                    self.overlay_width = self.overlay_width.max(needed);
                } else {
                    self.overlay_fit = (shown, detailed);
                    self.overlay_width = needed;
                }
                // ponytail: picks the side from the monitor egui reports; on multi-monitor
                // setups that may be the wrong monitor. Offer a left/right toggle if it is.
                let left_edge = ctx.input(|input| {
                    let viewport = input.viewport();
                    match (viewport.outer_rect, viewport.monitor_size) {
                        (Some(rect), Some(monitor)) => rect.center().x < monitor.x / 2.,
                        _ => true,
                    }
                });
                let content = egui::vec2(self.overlay_width, self.overlay_height);
                hud::visor_warp(ctx, content, left_edge, visor);
            }
            #[cfg(windows)]
            set_overlay_opacity(&title, 1. - transparency * 0.85);
        });
        ctx.options_mut(|options| options.zoom_factor = zoom);
    }
}

/// glow gives the overlay no per-pixel alpha on Windows, so make it a layered window:
/// pure black (the empty space around the cards) is keyed out and the rest fades as a whole.
#[cfg(windows)]
fn set_overlay_opacity(title: &str, opacity: f32) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        FindWindowW, GWL_EXSTYLE, GetWindowLongW, LWA_ALPHA, LWA_COLORKEY,
        SetLayeredWindowAttributes, SetWindowLongW, WS_EX_LAYERED,
    };
    let title: Vec<u16> = title.encode_utf16().chain([0]).collect();
    // SAFETY: plain Win32 calls on a window handle we just looked up; a stale or null
    // handle only makes them fail.
    unsafe {
        let window = FindWindowW(std::ptr::null(), title.as_ptr());
        if window.is_null() {
            return;
        }
        // winit rewrites the extended style when toggling click-through, so re-apply it.
        let style = GetWindowLongW(window, GWL_EXSTYLE);
        if style & WS_EX_LAYERED as i32 == 0 {
            SetWindowLongW(window, GWL_EXSTYLE, style | WS_EX_LAYERED as i32);
        }
        let alpha = (opacity.clamp(0.15, 1.) * 255.).round() as u8;
        SetLayeredWindowAttributes(window, 0, alpha, LWA_ALPHA | LWA_COLORKEY);
    }
}

/// How far Windows pushes a maximized undecorated window past each screen edge
/// (its invisible resize frame), in points.
fn maximized_overhang(ctx: &egui::Context) -> f32 {
    if !ctx.input(|input| input.viewport().maximized.unwrap_or(false)) {
        return 0.;
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetSystemMetrics, SM_CXPADDEDBORDER, SM_CXSIZEFRAME,
        };
        // SAFETY: GetSystemMetrics only reads system settings.
        let pixels =
            unsafe { GetSystemMetrics(SM_CXSIZEFRAME) + GetSystemMetrics(SM_CXPADDEDBORDER) };
        pixels as f32 / ctx.pixels_per_point()
    }
    #[cfg(not(windows))]
    0.
}

impl eframe::App for StarWing {
    fn update(&mut self, ctx: &egui::Context, _: &mut eframe::Frame) {
        self.process_events();
        // Apply on release: zooming mid-drag moves the slider out from under the pointer.
        if ctx.dragged_id().is_none() && ctx.zoom_factor() != self.settings.ui_zoom {
            ctx.set_zoom_factor(self.settings.ui_zoom);
        }
        let view = self.view();
        self.watch_access(view.as_ref());
        let (local, receiving) = {
            let game = self.game.borrow();
            let now = tokio::time::Instant::now();
            (game.hud(now), game.has_telemetry(now))
        };
        let org_name = self.active_org().map(|org| org.name.clone());
        hud::resize_edges(ctx);
        let margin = 10. + maximized_overhang(ctx);
        let edge = egui::Margin::same(margin.round() as i8);
        let tabs = self.session.is_some() && org_name.is_some();
        // The header is its own panel so the intel column starts below it.
        egui::TopBottomPanel::top("title")
            .frame(
                Frame::new()
                    .fill(hud::BACKGROUND)
                    .inner_margin(egui::Margin { bottom: 4, ..edge }),
            )
            .show_separator_line(false)
            .show(ctx, |ui| {
                let mut picked = None;
                hud::header(
                    ui,
                    org_name.as_deref(),
                    hud::ORANGE,
                    view.as_ref(),
                    false,
                    true,
                    |ui| {
                        if !tabs {
                            return;
                        }
                        ui.add_space(6.);
                        for (tab, label) in [
                            (Tab::Me, "ME"),
                            (Tab::Org, "ORG VIEW"),
                            (Tab::Settings, "SETTINGS"),
                        ] {
                            if hud::tab(ui, label, self.tab == tab) && self.tab != tab {
                                picked = Some(tab);
                            }
                        }
                    },
                );
                if let Some(tab) = picked {
                    self.tab = tab;
                    if tab != Tab::Me {
                        self.load_org(None);
                    }
                }
            });
        if tabs && self.tab == Tab::Org {
            self.intel_column(ctx, view.as_ref(), edge);
        }
        egui::CentralPanel::default()
            .frame(
                Frame::new()
                    .fill(hud::BACKGROUND)
                    .inner_margin(egui::Margin { top: 4, ..edge }),
            )
            .show(ctx, |ui| {
                if let Some(message) = &self.message {
                    hud::notice(ui, message, hud::AMBER, hud::PANEL);
                }
                if self.session.is_none() {
                    ScrollArea::vertical().show(ui, |ui| {
                        hud::section(ui, "SIGN IN", hud::ORANGE, |ui| self.sign_in_controls(ui));
                        let overlay = if self.wayland { "COMPANION" } else { "OVERLAY" };
                        hud::section(ui, overlay, hud::ORANGE, |ui| self.overlay_controls(ui));
                    });
                    return;
                }
                if org_name.is_none() {
                    ScrollArea::vertical().show(ui, |ui| {
                        self.pilot_controls(ui);
                        hud::section(ui, "ORGANIZATION", hud::AMBER, |ui| {
                            self.organization_chooser(ui)
                        });
                    });
                    return;
                }
                ScrollArea::vertical().show(ui, |ui| match self.tab {
                    Tab::Me => self.me_tab(ui, view.as_ref(), local.as_ref()),
                    Tab::Org => self.org_tab(ui, view.as_ref()),
                    Tab::Settings => self.settings_tab(ui),
                });
            });
        if let Some(prompt) = &mut self.telemetry_setup
            && prompt.show(ctx, receiving)
        {
            self.telemetry_setup = None;
            self.settings.telemetry_setup_seen = true;
        }
        if self.show_overlay {
            // The overlay only shows your own wing, even for org viewers.
            let wing_id = self.active_org().and_then(|org| org.wing_id.clone());
            let own_id = self.own_member_id();
            let current_view = self
                .view()
                .map(|view| view.wingmates(wing_id.as_deref(), own_id.as_deref()));
            if local.is_some() || current_view.is_some() {
                self.overlay(ctx, current_view.as_ref(), local.as_ref());
            }
        }
        if self.account_busy() || self.session.is_some() || local.is_some() {
            ctx.request_repaint_after(Duration::from_millis(250));
        } else if self.show_overlay {
            ctx.request_repaint_after(Duration::from_secs(1));
        }
    }

    fn clear_color(&self, _: &egui::Visuals) -> [f32; 4] {
        [0.; 4]
    }

    fn save(&mut self, storage: &mut dyn eframe::Storage) {
        eframe::set_value(storage, "starwing", &self.settings);
    }
}

/// Full-width button for primary choices.
fn wide(label: &str, ui: &Ui) -> egui::Button<'static> {
    egui::Button::new(label.to_owned()).min_size(egui::vec2(ui.available_width(), 28.))
}

async fn link_desktop(api: Api, notify: &AccountEvents) -> Result<(), ApiError> {
    let link = api.start_pairing().await?;
    let _ = open::that_detached(link.verification_url.as_str());
    notify.send(AccountEvent::Pairing(
        link.code.clone(),
        link.verification_url.clone(),
    ));
    let token = api.wait_for_pairing(link).await?;
    let profile = api.profile(&token).await?;
    let (credentials, saved) = (api, token.clone());
    let _ = tokio::task::spawn_blocking(move || credentials.save_token(&saved)).await;
    notify.send(AccountEvent::SignedIn(token, profile));
    Ok(())
}

fn profile_error(error: ApiError) -> AccountEvent {
    if error.status == Some(StatusCode::UNAUTHORIZED) {
        AccountEvent::Expired
    } else {
        AccountEvent::Error(error.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile(ids: &[&str]) -> Profile {
        Profile {
            display_name: "Pilot".into(),
            organizations: ids
                .iter()
                .map(|id| crate::auth::Organization {
                    org_id: (*id).into(),
                    member_id: None,
                    name: (*id).into(),
                    role: Role::Member,
                    wing_id: Some("wing".into()),
                    wing_name: Some("Test Wing".into()),
                })
                .collect(),
            discord_organizations: Vec::new(),
        }
    }

    #[test]
    fn membership_refresh_and_session_restore_never_select_an_org() {
        let settings: Settings = serde_json::from_value(serde_json::json!({
            "server": "https://starwing.dev", "org": "old-org", "overlay_position": null
        }))
        .unwrap();
        assert!(serde_json::to_value(settings).unwrap().get("org").is_none());
        let mut session = Session::new("token".into(), profile(&["old-org"]));
        assert!(session.active_org().is_none());
        session.replace_profile(profile(&["old-org", "other-org"]));
        assert!(session.active_org().is_none());
        session.active_org_id = Some("old-org".into());
        session.replace_profile(profile(&["other-org", "old-org"]));
        assert_eq!(session.active_org().unwrap().org_id, "old-org");
        session.replace_profile(profile(&["other-org"]));
        session.replace_profile(profile(&["other-org", "old-org"]));
        assert!(session.active_org().is_none());
    }
}
