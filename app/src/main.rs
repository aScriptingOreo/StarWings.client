#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! StarWing desktop: Rust keeps the data (`core`), the Svelte front end in `ui/` draws it.

mod callout;
mod hotkeys;
mod mic;
mod remote;
mod spot;
mod state;
#[cfg(windows)]
mod sticks;
mod voice;

use crate::state::{Core, Hotkey, Hotkeys, OverlayMode, Settings, WindowPlace};
use starwing_core::{
    actions,
    auth::{Api, BoardChange, OpsChange, OrgAction},
    datapack, game, gamelog,
    live::Command,
    strings,
};
use std::{sync::Mutex, time::Duration};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{Color, PermissionKind, PermissionResponse},
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

type Shared = Mutex<Core>;

/// For mouse hotkeys, which fire from the hook's thread with no handle of their own.
static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();

/// The frequencies behind `Hotkey::Radio(1..)`, in order.
static RADIO_KEYS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// How often the front end hears about game and wing changes.
const TICK: Duration = Duration::from_millis(250);

fn main() {
    #[cfg(target_os = "linux")]
    mic::use_speakers();
    tauri::Builder::default()
        // First, so a second StarWing ends before it does anything: the one that runs comes to the front.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main(app)
        }))
        // Speakers only have names for a page that may use the microphone. Recording is `mic`'s job.
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        // Mouse hotkeys own the process's mouse Raw Input registration (one per process).
        .device_event_filter(tauri::DeviceEventFilter::Never)
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    hotkey(app, shortcut, event.state() == ShortcutState::Pressed);
                })
                .build(),
        )
        .setup(|app| {
            let handle = app.handle().clone();
            note_crashes(&handle);
            // Downloaded last run but not installed: install it now, before anything opens.
            if option_env!("STARWING_UPDATES").is_some()
                && let Err(error) = install_staged(&handle)
            {
                eprintln!("staged update failed: {error}");
                if let Some(dir) = staging(&handle) {
                    let _ = std::fs::remove_dir_all(dir);
                }
            }
            // Before `Core::new`: the Game.log reader names places with these.
            if let Ok(dir) = app.path().app_data_dir().map(|dir| dir.join("strings")) {
                strings::init(&dir);
                tauri::async_runtime::spawn(async move {
                    if let Err(error) = strings::update(&dir).await {
                        eprintln!("game strings update failed: {error}");
                    }
                });
            }
            if let Ok(dir) = app.path().app_data_dir() {
                datapack::init(dir.join("data"));
            }
            let core = Core::new(&handle);
            let settings = core.settings.clone();
            let wayland = core.wayland;
            app.manage(Mutex::new(core));
            app.manage(Remote::new(&handle));
            // Not by Tauri itself (`create` is off in tauri.conf.json): it would open them before this,
            // and a page that calls a command before the state is there ends the app.
            for window in &app.config().app.windows {
                WebviewWindowBuilder::from_config(&handle, window)?.build()?;
            }
            if let Some(overlay) = app.get_webview_window("overlay")
                && wayland
            {
                // Wayland can't pin windows on top; the overlay is a normal companion window.
                let _ = overlay.set_decorations(true);
                let _ = overlay.set_always_on_top(false);
                let _ = overlay.set_skip_taskbar(false);
                let _ = overlay.set_resizable(true);
                let _ = overlay.set_size(PhysicalSize::new(480, 720));
            }
            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                mic::name_speakers(&window);
            }
            if let Some(main) = app.get_webview_window("main") {
                restore(&main, settings.main_window);
            }
            for (tab, place) in &settings.pop_outs {
                if let Err(error) = open_tab(&handle, tab, Some(*place)) {
                    eprintln!("{tab} window: {error}");
                }
            }
            apply_windows(&handle, None, &settings);
            tray(&handle)?;
            // Only tag builds (CI sets this) update themselves, so local builds stay put.
            if option_env!("STARWING_UPDATES").is_some() {
                tauri::async_runtime::spawn(updates(handle.clone()));
            }
            let _ = APP.set(handle.clone());
            let watching = handle.clone();
            std::thread::spawn(move || {
                let on = watching.clone();
                spot::watch(
                    || {
                        let state = on.state::<Shared>();
                        state.lock().is_ok_and(|core| core.settings.exact_spot)
                    },
                    |spot| with_core(&watching, |core| core.spot = Some(spot)),
                );
            });
            std::thread::spawn(move || ticker(handle));
            let handle = app.handle().clone();
            let for_targets = handle.clone();
            std::thread::spawn(move || auto_target(&for_targets));
            std::thread::spawn(move || seek_game(&handle));
            Ok(())
        })
        .on_window_event(|window, event| match (window.label(), event) {
            ("overlay", WindowEvent::ScaleFactorChanged { .. }) => {
                // Windows rescales a window that lands on a monitor with another DPI: cover it again.
                let (wayland, monitor) = {
                    let state = window.state::<Shared>();
                    let core = state.lock().expect("core lock");
                    (core.wayland, core.settings.overlay_monitor.clone())
                };
                if !wayland && let Some(overlay) = window.app_handle().get_webview_window("overlay")
                {
                    fit_overlay(&overlay, monitor.as_deref());
                }
            }
            ("overlay", WindowEvent::Focused(false)) => {
                // Clicked away (alt-tab, the main window): a full-screen overlay must not keep the mouse.
                // Chat never holds the mouse, and only its hotkey closes it.
                let mode = window
                    .state::<Shared>()
                    .lock()
                    .expect("core lock")
                    .overlay_mode;
                if mode != OverlayMode::Chat {
                    set_mode(window.app_handle(), OverlayMode::Passive, false);
                }
            }
            ("overlay", WindowEvent::CloseRequested { api, .. }) => {
                // The companion window's own close button just hides it.
                api.prevent_close();
                let _ = window.hide();
                let state = window.state::<Shared>();
                let mut core = state.lock().expect("core lock");
                core.settings.show_overlay = false;
                core.dirty = true;
            }
            (_, WindowEvent::Moved(_) | WindowEvent::Resized(_)) => remember(window),
            ("main", WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                close_main(window.app_handle());
            }
            (label, WindowEvent::CloseRequested { .. }) => {
                // Closed by the player: it stays closed. Quitting doesn't come by here.
                if let Some(tab) = label.strip_prefix(TAB_WINDOW) {
                    let state = window.state::<Shared>();
                    let mut core = state.lock().expect("core lock");
                    core.settings.pop_outs.remove(tab);
                    core.dirty = true;
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            app_version,
            install_update,
            sign_in,
            cancel_sign_in,
            sign_out,
            refresh_profile,
            select_org,
            refresh_org,
            org_action,
            connect_here,
            set_settings,
            set_overlay_mode,
            list_monitors,
            set_anchor,
            set_goal,
            say_spot,
            comms,
            suspend_hotkeys,
            close_telemetry_setup,
            open_telemetry_setup,
            save_report,
            recognize,
            voice_pack,
            voice_clip,
            open_url,
            game_data,
            game_frame,
            game_actions,
            press_action,
            own_keybinds,
            save_keybinds,
            log_history,
            log_shards,
            log_stash,
            map_file,
            org_fleet,
            save_fleet,
            org_blueprints,
            org_builds,
            org_board,
            org_ops,
            notify,
            live_file,
            radio_tune,
            share_days,
            share_radio,
            org_radio,
            mic::mic_devices,
            mic::speaker_devices,
            mic::mic_open,
            mic::mic_close,
            sync_data,
            save_local,
            close_window,
            pop_out,
            quit,
        ])
        .run(tauri::generate_context!())
        .expect("run StarWing");
}

/// How often a running app asks GitHub for a newer release.
const UPDATE_EVERY: Duration = Duration::from_secs(5 * 60);

/// Checks GitHub now and every `UPDATE_EVERY`; a newer release is downloaded (signature checked)
/// into `staging`, and the title bar's UPDATE pill installs it on a click. Once one is ready the
/// checks stop; quitting instead leaves it for `install_staged` at the next start.
async fn updates(app: AppHandle) {
    loop {
        match stage(&app).await {
            Ok(true) => return,
            Ok(false) => {}
            Err(error) => {
                eprintln!("update check failed: {error}");
                with_core(&app, |core| core.update = None);
            }
        }
        tokio::time::sleep(UPDATE_EVERY).await;
    }
}

/// `app_data_dir/update/`: `update.bin` (the package) and `update.json` (its release entry,
/// written last, so it only exists next to a whole package).
fn staging(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("update"))
}

/// The updater for this install. The standalone StarWing.exe (no NSIS `uninstall.exe` next to
/// it) takes the release's `windows-x86_64-portable` entry.
fn updater(app: &AppHandle) -> tauri_plugin_updater::Result<(tauri_plugin_updater::Updater, bool)> {
    use tauri_plugin_updater::UpdaterExt;
    let exe = std::env::current_exe()?;
    let _ = std::fs::remove_file(exe.with_extension("old")); // left by the previous swap
    let portable = cfg!(windows)
        && exe
            .parent()
            .is_some_and(|dir| !dir.join("uninstall.exe").exists());
    let mut updater = app.updater_builder();
    if portable {
        updater = updater.target("windows-x86_64-portable");
    }
    Ok((updater.build()?, portable))
}

/// Downloads a newer release, if there is one, into `staging`. True once one is ready.
async fn stage(app: &AppHandle) -> tauri_plugin_updater::Result<bool> {
    let (updater, _) = updater(app)?;
    let Some(update) = updater.check().await? else {
        return Ok(false);
    };
    let version = update.version.clone();
    let show = |progress: f32, ready: bool| {
        let version = version.clone();
        with_core(app, move |core| {
            core.update = Some(state::UpdateView {
                version,
                progress,
                ready,
            });
        });
    };
    show(0.0, false);
    let (mut got, mut shown) = (0usize, 0u32);
    // `download` checks the signature.
    let bytes = update
        .download(
            |chunk, total| {
                got += chunk;
                // Whole percents only, so the core lock isn't taken per chunk.
                let percent = total.map_or(0, |total| (got as u64 * 100 / total.max(1)) as u32);
                if percent > shown {
                    shown = percent;
                    show(percent as f32 / 100.0, false);
                }
            },
            || {},
        )
        .await?;
    let dir = staging(app).ok_or(tauri_plugin_updater::Error::UnsupportedOs)?;
    std::fs::create_dir_all(&dir)?;
    std::fs::write(dir.join("update.bin"), &bytes)?;
    std::fs::write(dir.join("update.json"), update.raw_json.to_string())?;
    show(1.0, true);
    Ok(true)
}

/// Installs the package `stage` left, if it is still newer than this build (the signature is
/// checked again), and restarts into it; otherwise clears it. On Windows the installer closes
/// this process itself; the standalone exe swaps itself for the new one.
fn install_staged(app: &AppHandle) -> tauri_plugin_updater::Result<()> {
    let Some(dir) = staging(app) else {
        return Ok(());
    };
    let Ok(json) = std::fs::read(dir.join("update.json")) else {
        return Ok(());
    };
    let (updater, portable) = updater(app)?;
    let Some(update) = updater.restore_update(serde_json::from_slice(&json)?)? else {
        // Already on that version (or newer).
        let _ = std::fs::remove_dir_all(&dir);
        return Ok(());
    };
    let bytes = std::fs::read(dir.join("update.bin"))?;
    update.verify(&bytes)?;
    let _ = std::fs::remove_dir_all(&dir); // one try: a failing package is fetched again
    if let Some(state) = app.try_state::<Shared>() {
        state.lock().expect("core lock").save(app);
    }
    if portable {
        // Windows lets a running exe be renamed, not overwritten.
        let exe = std::env::current_exe()?;
        let old = exe.with_extension("old");
        std::fs::rename(&exe, &old)?;
        if let Err(error) = std::fs::write(&exe, bytes) {
            let _ = std::fs::rename(&old, &exe);
            return Err(error.into());
        }
        // Not `app.restart()`: it may relaunch the path this process started from, now the `.old`.
        app.cleanup_before_exit();
        tauri_plugin_single_instance::destroy(app);
        std::process::Command::new(&exe).spawn()?;
        std::process::exit(0);
    }
    update.install(bytes)?;
    // Or the new one would find this one still running, and leave.
    tauri_plugin_single_instance::destroy(app);
    app.restart();
}

/// The UPDATE pill, once it says READY.
#[tauri::command]
fn install_update(app: AppHandle) -> Result<(), String> {
    install_staged(&app).map_err(|error| {
        with_core(&app, |core| core.update = None);
        tauri::async_runtime::spawn(updates(app.clone()));
        error.to_string()
    })
}

/// Whether the overlay belongs on screen: over the game, or while you're using it. Chat stays
/// open when you click away, so it only counts while it still has the keyboard.
fn overlay_wanted(enabled: bool, mode: OverlayMode, game: bool, focused: bool) -> bool {
    enabled
        && match mode {
            OverlayMode::Passive => game,
            OverlayMode::Chat => game || focused,
            OverlayMode::Interactive | OverlayMode::Layout => true,
        }
}

/// Keeps the overlay off everything but the game. Windows only: elsewhere we can't tell what's in
/// front, so it stays as set. Never call with the core lock held.
#[cfg(windows)]
fn follow_game(app: &AppHandle) {
    let (mode, wayland, enabled) = {
        let state = app.state::<Shared>();
        let core = state.lock().expect("core lock");
        let enabled = core.settings.show_overlay && core.signed_in();
        (core.overlay_mode, core.wayland, enabled)
    };
    let Some(overlay) = app.get_webview_window("overlay") else {
        return;
    };
    if !wayland {
        let focused = overlay.is_focused().unwrap_or(false);
        let game = spot::game_in_front();
        foreground::show(&overlay, overlay_wanted(enabled, mode, game, focused));
        if game && enabled && foreground::news() && spot::game_hides_keys() {
            with_core(app, |core| {
                let text = "The game runs as administrator, so Windows keeps your hotkeys from StarWing. Start StarWing as administrator too.";
                core.say_spot(text.into());
                core.message = Some(text.into());
            });
        }
    }
}
#[cfg(not(windows))]
fn follow_game(_: &AppHandle) {}

/// Pushes the snapshot to every window when it changes; saves settings now and then.
fn ticker(app: AppHandle) {
    let mut last = serde_json::Value::Null;
    let mut beats = 0u32;
    loop {
        std::thread::sleep(TICK);
        // Asked before the lock: the main thread may be waiting for it.
        let watched = app.webview_windows().iter().any(|(label, window)| {
            label != "overlay"
                && window.is_visible().unwrap_or(true)
                && !window.is_minimized().unwrap_or(false)
        }) || app.state::<Remote>().host.views.receiver_count() > 0;
        let (view, flagged) = {
            let state = app.state::<Shared>();
            let mut core = state.lock().expect("core lock");
            core.tick(watched);
            beats += 1;
            // The PC may have joined another network since.
            if beats.is_multiple_of(40)
                && let Some(remote) = &mut core.remote
                && remote.error.is_none()
            {
                remote.addresses = remote::addresses(remote.port);
            }
            if beats.is_multiple_of(8) {
                core.save(&app);
            }
            let view = serde_json::to_value(core.view()).expect("serialize view");
            (view, core.flagged_reached.take())
        };
        if let Some(shard) = flagged {
            announce(&app, "Flagged server reached", &shard);
        }
        if view != last {
            let _ = app.emit("state", &view);
            tell(&app, &view);
            last = view;
        }
        follow_game(&app);
    }
}

/// Calls your targets by themselves, for who switched that on (`Core::auto_calls`).
fn auto_target(app: &AppHandle) {
    let mut reader = None;
    loop {
        std::thread::sleep(Duration::from_secs(1));
        let wanted = app
            .state::<Shared>()
            .lock()
            .expect("core lock")
            .auto_calls();
        if !wanted {
            continue;
        }
        reader = reader.or_else(|| callout::Reader::new().ok());
        if let Ok(callout::Seen::Name(name)) = callout::glance(reader.as_ref()) {
            with_core(app, |core| core.auto_target(name));
        }
    }
}

/// While the telemetry setup is open: whether the game runs and its telemetry is on, for the checklist.
/// It also takes the passphrase off the clipboard, once the player clicked its button in the game.
fn seek_game(app: &AppHandle) {
    let mut clipboard = None;
    let mut taken = String::new();
    loop {
        std::thread::sleep(std::time::Duration::from_secs(1));
        if !app
            .state::<Shared>()
            .lock()
            .expect("core lock")
            .telemetry_setup
        {
            continue;
        }
        let telemetry = game::listening();
        let seen = state::GameSeen {
            running: telemetry || spot::game_open(),
            telemetry,
        };
        app.state::<Shared>().lock().expect("core lock").game_seen = seen;
        if !telemetry {
            continue;
        }
        clipboard = clipboard.or_else(|| arboard::Clipboard::new().ok());
        let Some(text) = clipboard.as_mut().and_then(|board| board.get_text().ok()) else {
            continue;
        };
        let text = text.trim();
        // Once each: a passphrase typed afterwards isn't overwritten by what's still on the clipboard.
        if text != taken && game_made(text) {
            taken = text.into();
            with_core(app, |core| core.paste_passphrase(text));
        }
    }
}

/// Shaped like the game's own passphrases, "canal-iris-diamond": nothing else on a clipboard is tried on the game.
fn game_made(text: &str) -> bool {
    let word = |word: &str| !word.is_empty() && word.bytes().all(|byte| byte.is_ascii_lowercase());
    text.len() <= 128 && text.split('-').count() == 3 && text.split('-').all(word)
}

/// A notification of the operating system.
fn announce(app: &AppHandle, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    // Windows drops notifications of programs it doesn't know. The installer registers StarWing, the standalone exe has to.
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, REG_SZ, RegSetKeyValueW};
        let wide = |text: &str| -> Vec<u16> { text.encode_utf16().chain([0]).collect() };
        let key = wide(&format!(
            "Software\\Classes\\AppUserModelId\\{}",
            app.config().identifier
        ));
        let (value, name) = (wide("DisplayName"), wide("StarWing"));
        // SAFETY: strings end in a null, and the size is the name's own in bytes.
        unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                value.as_ptr(),
                REG_SZ,
                name.as_ptr().cast(),
                size_of_val(name.as_slice()) as u32,
            );
        }
    }
    let shown = app.notification().builder().title(title).body(body).show();
    if let Err(error) = shown {
        eprintln!("notification failed: {error}");
    }
}

/// Sends the current snapshot right away, so a click shows its effect without waiting.
fn publish(app: &AppHandle, core: &mut Core) {
    core.tick(false); // polling is the ticker's job
    let view = serde_json::to_value(core.view()).expect("serialize view");
    let _ = app.emit("state", &view);
    tell(app, &view);
}

/// The snapshot for other devices looking (`remote.rs`).
fn tell(app: &AppHandle, view: &serde_json::Value) {
    if let Some(remote) = app.try_state::<Remote>()
        && remote.host.views.receiver_count() > 0
    {
        remote
            .host
            .views
            .send_replace(remote::outside(view.clone()));
    }
}

/// The web server for other devices, and what it runs as.
struct Remote {
    host: std::sync::Arc<remote::Host>,
    task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
}

impl Remote {
    fn new(app: &AppHandle) -> Self {
        let (files, commands) = (app.clone(), app.clone());
        let host = remote::Host {
            gate: remote::Gate::default(),
            views: tokio::sync::watch::Sender::new(serde_json::Value::Null),
            asset: Box::new(move |path| {
                let asset = files.asset_resolver().get(path.into())?;
                Some((asset.bytes, asset.mime_type))
            }),
            call: Box::new(move |command, args| {
                Box::pin(from_outside(commands.clone(), command, args))
            }),
        };
        Self {
            host: host.into(),
            task: Mutex::default(),
        }
    }

    /// Opens or shuts it, as the settings say.
    fn follow(&self, app: &AppHandle, settings: &Settings) {
        let mut task = self.task.lock().expect("remote lock");
        if let Some(task) = task.take() {
            task.abort();
        }
        let code = self.host.gate.set(&settings.remote_key);
        with_core(app, |core| core.remote = None);
        if !settings.remote {
            return;
        }
        let (app, host) = (app.clone(), self.host.clone());
        *task = Some(tauri::async_runtime::spawn(async move {
            let opened = remote::open().await;
            let port = opened.as_ref().ok().and_then(|on| on.local_addr().ok());
            let port = port.map_or(0, |address| address.port());
            let view = state::RemoteView {
                port,
                addresses: remote::addresses(port),
                code,
                error: opened.as_ref().err().map(ToString::to_string),
            };
            with_core(&app, |core| core.remote = Some(view));
            if let Ok(listener) = opened {
                remote::serve(listener, host).await;
            }
        }));
    }
}

/// The commands another device may run. Signing in and out, updates, this PC's windows, sound, keys and files are not
/// among them.
async fn from_outside(
    app: AppHandle,
    command: String,
    mut args: serde_json::Value,
) -> Result<serde_json::Value, String> {
    use serde_json::{Value, to_value};
    fn take<T: serde::de::DeserializeOwned>(args: &mut Value, key: &str) -> Result<T, String> {
        let value = args.get_mut(key).map(Value::take).unwrap_or_default();
        serde_json::from_value(value).map_err(|error| format!("{key}: {error}"))
    }
    let args = &mut args;
    let state = app.state::<Shared>();
    let failed = |()| "failed".to_owned();
    let answer = match command.as_str() {
        "get_state" => return Ok(remote::outside(get_state(state))),
        "app_version" => to_value(app_version(app.clone())),
        "refresh_profile" => {
            refresh_profile(app.clone());
            Ok(Value::Null)
        }
        "refresh_org" => {
            refresh_org(app.clone());
            Ok(Value::Null)
        }
        "sync_data" => {
            sync_data(app.clone());
            Ok(Value::Null)
        }
        "connect_here" => {
            connect_here(app.clone());
            Ok(Value::Null)
        }
        "select_org" => {
            select_org(app.clone(), take(args, "orgId")?);
            Ok(Value::Null)
        }
        "org_action" => {
            org_action(app.clone(), take(args, "action")?);
            Ok(Value::Null)
        }
        "comms" => {
            comms(app.clone(), take(args, "command")?);
            Ok(Value::Null)
        }
        "set_settings" => {
            let asked: Value = take(args, "settings")?;
            let own = state.lock().expect("core lock").settings.clone();
            let mut settings = to_value(own).map_err(|error| error.to_string())?;
            for key in remote::SETTINGS {
                if let Some(value) = asked.get(key) {
                    settings[key] = value.clone();
                }
            }
            let settings = serde_json::from_value(settings).map_err(|error| error.to_string())?;
            set_settings(app.clone(), settings);
            Ok(Value::Null)
        }
        "game_data" => to_value(game_data(take(args, "file")?).await),
        "map_file" => {
            let (file, hash) = (take(args, "file")?, take(args, "hash")?);
            to_value(map_file(state, file, hash).await.map_err(failed)?)
        }
        "live_file" => to_value(
            live_file(state, take(args, "file")?)
                .await
                .map_err(failed)?,
        ),
        "game_frame" => to_value(game_frame(state)),
        "game_actions" => to_value(game_actions(state).await?),
        "press_action" => {
            to_value(press_action(state, take(args, "name")?, take(args, "hold")?).await?)
        }
        "own_keybinds" => to_value(own_keybinds(state).await.map_err(failed)?),
        "log_history" => to_value(log_history(state).await.map_err(failed)?),
        "log_shards" => to_value(log_shards(app.clone(), state).await.map_err(failed)?),
        "log_stash" => to_value(log_stash(app.clone(), state).await.map_err(failed)?),
        "share_days" => to_value(share_days(state, take(args, "own")?).await?),
        "org_board" => to_value(org_board(state, take(args, "change")?).await?),
        "org_ops" => to_value(org_ops(state, take(args, "change")?).await?),
        "org_fleet" => to_value(org_fleet(state, take(args, "share")?).await?),
        "org_blueprints" => to_value(org_blueprints(state, take(args, "share")?).await?),
        "org_builds" => {
            let (publish, remove) = (take(args, "publish")?, take(args, "remove")?);
            to_value(org_builds(state, publish, remove).await?)
        }
        _ => return Err("This works on the PC StarWing runs on only.".into()),
    };
    answer.map_err(|error| error.to_string())
}

/// Window side effects of a settings change (`before` is None at startup).
fn apply_windows(app: &AppHandle, before: Option<&Settings>, after: &Settings) {
    if before.is_none_or(|before| before.remote != after.remote) {
        app.state::<Remote>().follow(app, after);
    }
    if before.is_none_or(|before| before.ui_zoom != after.ui_zoom) {
        for (label, window) in app.webview_windows() {
            if label != "overlay" {
                let _ = window.set_zoom(after.ui_zoom);
            }
        }
    }
    let Some(overlay) = app.get_webview_window("overlay") else {
        return;
    };
    if before.is_none_or(|before| before.show_overlay != after.show_overlay) {
        let _ = if after.show_overlay {
            overlay.show()
        } else {
            overlay.hide()
        };
    }
    let wayland = app.state::<Shared>().lock().expect("core lock").wayland;
    if wayland {
        return;
    }
    // Passive, the overlay lets every click through to the game. Only once it's shown: on X11 a
    // window that never was has nothing to set this on, and tao panics (show and this queue in order).
    if after.show_overlay && before.is_none_or(|before| !before.show_overlay) {
        let _ = overlay.set_ignore_cursor_events(true);
    }
    if before.is_none_or(|before| before.overlay_monitor != after.overlay_monitor) {
        fit_overlay(&overlay, after.overlay_monitor.as_deref());
    }
    if before.is_none_or(|before| before.hotkeys != after.hotkeys) {
        register_hotkeys(app, &after.hotkeys);
    }
}

/// Covers the named monitor (the primary one if it's gone or unset) with the overlay.
fn fit_overlay(overlay: &WebviewWindow, name: Option<&str>) {
    let chosen = name.and_then(|name| {
        overlay
            .available_monitors()
            .ok()?
            .into_iter()
            .find(|monitor| monitor.name().is_some_and(|own| own == name))
    });
    if let Some(monitor) = chosen.or_else(|| overlay.primary_monitor().ok().flatten()) {
        let _ = overlay.set_position(*monitor.position());
        let _ = overlay.set_size(*monitor.size());
    }
}

/// On Windows keys and mouse buttons go to `hotkeys` (Raw Input, which also works while a game
/// that blocks RegisterHotKey is in front; it starts once something is bound). Elsewhere keys go
/// to RegisterHotKey (the global-shortcut plugin), as does anything `hotkeys` can't parse.
fn register_hotkeys(app: &AppHandle, hotkeys: &Hotkeys) {
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    let mut failed = Vec::new();
    let mut raw = Vec::new();
    for (which, accelerator) in hotkeys.all() {
        let accelerator = accelerator.trim();
        if accelerator.is_empty() {
            continue;
        }
        if let Some(binding) = hotkeys::parse(accelerator, which) {
            raw.push(binding);
            continue;
        }
        let registered = accelerator
            .parse::<Shortcut>()
            .map_err(|error| error.to_string())
            .and_then(|shortcut| {
                shortcuts
                    .register(shortcut)
                    .map_err(|error| error.to_string())
            });
        if let Err(error) = registered {
            failed.push(format!("\"{accelerator}\" ({error})"));
        }
    }
    *RADIO_KEYS.lock().expect("radio keys") = hotkeys.radio_keys.keys().cloned().collect();
    if let Err(error) = hotkeys::set(raw, raw_hotkey) {
        failed.push(error.into());
    }
    if !failed.is_empty() {
        let state = app.state::<Shared>();
        state.lock().expect("core lock").message = Some(format!(
            "Hotkeys that didn't register: {}",
            failed.join(", ")
        ));
    }
}

fn raw_hotkey(which: Hotkey, down: bool) {
    if let Some(app) = APP.get() {
        run_hotkey(app, which, down);
    }
}

fn hotkey(app: &AppHandle, pressed: &Shortcut, down: bool) {
    let hotkeys = app
        .state::<Shared>()
        .lock()
        .expect("core lock")
        .settings
        .hotkeys
        .clone();
    if let Some((which, _)) = hotkeys.all().into_iter().find(|(_, accelerator)| {
        accelerator.trim().parse::<Shortcut>().ok().as_ref() == Some(pressed)
    }) {
        run_hotkey(app, which, down);
    }
}

/// `down` is false for a release, which only push-to-talk cares about.
fn run_hotkey(app: &AppHandle, which: Hotkey, down: bool) {
    if let Hotkey::Radio(key) = which {
        // The main window runs the radio: the frequency to talk on ("" = the one picked there), null for
        // a release. No core lock here: this runs on the input thread.
        let keys = RADIO_KEYS.lock().expect("radio keys");
        let id = match key {
            0 => Some(String::new()),
            key => keys.get(key - 1).cloned(),
        };
        let _ = app.emit_to("main", "radio", id.filter(|_| down));
        return;
    }
    if !down {
        return;
    }
    let (mode, signed_in) = {
        let state = app.state::<Shared>();
        let core = state.lock().expect("core lock");
        (core.overlay_mode, core.signed_in())
    };
    if !signed_in {
        return;
    }
    match which {
        // The main window has the words it may hear, and acts on them.
        Hotkey::Voice => {
            let _ = app.emit_to("main", "voice", ());
        }
        Hotkey::Interact => {
            let next = if mode == OverlayMode::Interactive {
                OverlayMode::Passive
            } else {
                OverlayMode::Interactive
            };
            set_mode(app, next, true);
        }
        Hotkey::Chat => {
            let overlay = app.get_webview_window("overlay");
            let focused = overlay
                .as_ref()
                .is_some_and(|overlay| overlay.is_focused().unwrap_or(false));
            if mode == OverlayMode::Chat && focused {
                set_mode(app, OverlayMode::Passive, true);
                return;
            }
            with_core(app, |core| core.chat_focus += 1);
            if mode == OverlayMode::Chat {
                // Still open, but the game took the keyboard back (a click): take it again.
                foreground::remember();
                if let Some(overlay) = overlay {
                    let _ = overlay.set_focus();
                }
            } else {
                set_mode(app, OverlayMode::Chat, true);
            }
        }
        Hotkey::ChronoToggle => with_core(app, |core| core.toggle_chrono()),
        Hotkey::ReadyYes | Hotkey::ReadyNo => with_core(app, |core| {
            core.command(Command::ReadyAnswer {
                ready: which == Hotkey::ReadyYes,
            });
        }),
        Hotkey::Locate => {
            let app = app.clone();
            // Off the input thread: the player takes a moment.
            std::thread::spawn(move || {
                let say = |text: &str| with_core(&app, |core| core.say_spot(text.into()));
                match spot::ask(|| say("/showlocation copied: paste it in chat, press Enter")) {
                    Ok(None) => {}
                    Ok(spot) => with_core(&app, |core| core.spot = spot),
                    Err(said) => say(said),
                }
            });
        }
        Hotkey::Callout => {
            let app = app.clone();
            // Off the input thread: it takes pictures for up to a second.
            std::thread::spawn(move || {
                let state = app.state::<Shared>();
                let may = state.lock().expect("core lock").may_call();
                match may.and_then(|()| callout::look()) {
                    Ok(callout::Seen::Name(name)) => {
                        with_core(&app, |core| core.press_target(Some(name)))
                    }
                    Ok(callout::Seen::Nothing) => with_core(&app, |core| core.press_target(None)),
                    Ok(callout::Seen::Unread) => with_core(&app, |core| {
                        core.say_spot("Can't read the target's name: press again".into())
                    }),
                    Err("") => {}
                    Err(said) => with_core(&app, |core| core.say_spot(said.into())),
                }
            });
        }
        Hotkey::Radio(_) => {} // sent above
    }
}

/// Settings is recording a hotkey: the app's own would swallow the input it needs to see.
#[tauri::command]
fn suspend_hotkeys(app: AppHandle, on: bool) {
    // The page being recorded on can't see a stick's buttons itself.
    hotkeys::pause(on, |pressed| {
        if let Some(app) = APP.get() {
            let _ = app.emit_to("main", "stick", pressed);
        }
    });
    let (wayland, hotkeys) = {
        let state = app.state::<Shared>();
        let core = state.lock().expect("core lock");
        (core.wayland, core.settings.hotkeys.clone())
    };
    if on {
        let _ = app.global_shortcut().unregister_all();
    } else if !wayland {
        register_hotkeys(&app, &hotkeys);
    }
}

/// Switches the overlay between click-through and taking input. Leaving passive remembers which
/// window had focus (the game, usually); going back hands focus back to it when `restore`.
fn set_mode(app: &AppHandle, mode: OverlayMode, restore: bool) {
    let (before, wayland, shown) = {
        let state = app.state::<Shared>();
        let mut core = state.lock().expect("core lock");
        let before = std::mem::replace(&mut core.overlay_mode, mode);
        if before != mode {
            publish(app, &mut core);
        }
        (before, core.wayland, core.settings.show_overlay)
    };
    let Some(overlay) = app.get_webview_window("overlay") else {
        return;
    };
    // A hidden overlay takes no input (and must not be told to, see `apply_windows`).
    if before == mode || wayland || !shown {
        return;
    }
    // Chat only takes the keyboard: clicks still reach the game.
    let _ =
        overlay.set_ignore_cursor_events(matches!(mode, OverlayMode::Passive | OverlayMode::Chat));
    if before == OverlayMode::Passive {
        foreground::remember();
        // It's hidden if the game isn't in front, and a hidden window can't take the keyboard.
        #[cfg(windows)]
        foreground::show(&overlay, true);
        let _ = overlay.set_focus();
    } else if mode == OverlayMode::Passive && restore {
        foreground::restore();
    }
}

/// The window that had focus before the overlay took it, so it can get it back.
#[cfg(windows)]
mod foreground {
    use std::sync::atomic::{AtomicIsize, Ordering};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, IsWindowVisible, SW_HIDE, SW_SHOWNOACTIVATE, SetForegroundWindow,
        ShowWindowAsync,
    };

    /// Shows or hides without taking focus from the game, which Tauri's `show` would.
    pub fn show(window: &tauri::WebviewWindow, on: bool) {
        let Ok(handle) = window.hwnd() else {
            return;
        };
        let handle = handle.0 as _;
        // SAFETY: plain Win32 calls on our own window.
        unsafe {
            if (IsWindowVisible(handle) != 0) != on {
                ShowWindowAsync(handle, if on { SW_SHOWNOACTIVATE } else { SW_HIDE });
            }
        }
    }

    // ponytail: one global slot; there is only one overlay.
    static PREVIOUS: AtomicIsize = AtomicIsize::new(0);

    /// Whether the window in front is another one than the last time this was asked.
    pub fn news() -> bool {
        static SEEN: AtomicIsize = AtomicIsize::new(0);
        // SAFETY: plain Win32 call without arguments.
        let front = unsafe { GetForegroundWindow() } as isize;
        SEEN.swap(front, Ordering::Relaxed) != front
    }

    pub fn remember() {
        // SAFETY: plain Win32 call without arguments.
        PREVIOUS.store(unsafe { GetForegroundWindow() } as isize, Ordering::Relaxed);
    }

    pub fn restore() {
        let window = PREVIOUS.swap(0, Ordering::Relaxed);
        if window != 0 {
            // SAFETY: a stale handle just makes the call fail.
            unsafe { SetForegroundWindow(window as _) };
        }
    }
}

#[cfg(not(windows))]
mod foreground {
    pub fn remember() {}
    pub fn restore() {}
}

/// The label of a tab's own window, before the tab's name.
const TAB_WINDOW: &str = "tab-";
/// Tabs that can have one. Not RADIO: its audio runs in the main window.
const TABS: [&str; 9] = [
    "me",
    "org",
    "ops",
    "logistics",
    "fleet",
    "tools",
    "database",
    "map",
    "displays",
];

/// Whether `tab` can have a window: one of `TABS`, or one page of DISPLAYS (`displays_<page id>`).
fn has_window(tab: &str) -> bool {
    let page = tab.strip_prefix("displays_");
    TABS.contains(&tab)
        || page.is_some_and(|id| {
            (1..=40).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_alphanumeric())
        })
}

#[test]
fn only_tabs_and_displays_pages_get_windows() {
    assert!(has_window("map") && has_window("displays_ab12cd34"));
    for wrong in ["radio", "displays_", "displays_../x", "displays_a b"] {
        assert!(!has_window(wrong), "{wrong}");
    }
}

/// Opens a tab in a window of its own (right-click on it), or brings that window up.
fn open_tab(app: &AppHandle, tab: &str, place: Option<WindowPlace>) -> tauri::Result<()> {
    let label = format!("{TAB_WINDOW}{tab}");
    if let Some(window) = app.get_webview_window(&label) {
        window.unminimize()?;
        return window.set_focus();
    }
    if !has_window(tab) {
        return Ok(());
    }
    let page = WebviewUrl::App(format!("index.html#tab={tab}").into());
    let window = WebviewWindowBuilder::new(app, label, page)
        .title(format!("StarWing {}", tab.to_uppercase()))
        .inner_size(900., 640.)
        .min_inner_size(380., 340.)
        .decorations(false)
        .visible(false)
        .background_color(Color(6, 6, 6, 255))
        .build()?;
    restore(&window, place.filter(|place| place.width > 0));
    Ok(())
}

/// Async: building a window from a command that blocks the main thread hangs on Windows.
#[tauri::command]
async fn pop_out(app: AppHandle, tab: String) -> Result<(), String> {
    open_tab(&app, &tab, None).map_err(|error| error.to_string())?;
    let state = app.state::<Shared>();
    let zoom = {
        let mut core = state.lock().expect("core lock");
        if has_window(&tab) {
            core.settings.pop_outs.entry(tab.clone()).or_default();
            core.dirty = true;
        }
        core.settings.ui_zoom
    };
    if let Some(window) = app.get_webview_window(&format!("{TAB_WINDOW}{tab}")) {
        let _ = window.set_zoom(zoom);
        remember(&window.as_ref().window()); // also if it's never moved
    }
    Ok(())
}

/// Puts a window back where it was left, then shows it (it starts hidden so it
/// doesn't flash at the default spot). A spot no monitor covers any more is skipped.
fn restore(main: &WebviewWindow, place: Option<WindowPlace>) {
    if let Some(place) = place {
        // The title bar's left end must land on some monitor, or the window can't be dragged back.
        let (x, y) = (place.x + 60, place.y + 20);
        let visible = main.available_monitors().is_ok_and(|monitors| {
            monitors.iter().any(|monitor| {
                let (at, size) = (monitor.position(), monitor.size());
                (at.x..at.x + size.width as i32).contains(&x)
                    && (at.y..at.y + size.height as i32).contains(&y)
            })
        });
        if visible {
            let _ = main.set_position(PhysicalPosition::new(place.x, place.y));
        }
        // After the move: landing on a screen with another scale resizes it.
        let _ = main.set_size(PhysicalSize::new(place.width, place.height));
        if place.maximized {
            let _ = main.maximize();
        }
    }
    let _ = main.show();
}

/// Records the spot of the main window or a tab's as it moves or resizes.
fn remember(window: &Window) {
    let tab = window.label().strip_prefix(TAB_WINDOW);
    if (tab.is_none() && window.label() != "main")
        || window.is_minimized().unwrap_or(true)
        || !window.is_visible().unwrap_or(false)
    {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let (position, size) = (window.outer_position(), window.inner_size());
    let state = window.state::<Shared>();
    let mut core = state.lock().expect("core lock");
    let known = match tab {
        Some(tab) => core.settings.pop_outs.get(tab).copied(),
        None => core.settings.main_window,
    };
    let mut place = known.unwrap_or_default();
    place.maximized = maximized;
    // Keep the restored size and spot while maximized, so un-maximizing goes back there.
    if !maximized && let (Ok(position), Ok(size)) = (position, size) {
        (place.x, place.y) = (position.x, position.y);
        (place.width, place.height) = (size.width, size.height);
    }
    if known != Some(place) {
        match tab {
            Some(tab) => _ = core.settings.pop_outs.insert(tab.into(), place),
            None => core.settings.main_window = Some(place),
        }
        core.dirty = true;
    }
}

fn close_main(app: &AppHandle) {
    let to_tray = app
        .state::<Shared>()
        .lock()
        .expect("core lock")
        .settings
        .close_to_tray;
    if to_tray {
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.hide();
        }
    } else {
        quit(app.clone());
    }
}

fn show_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show StarWing", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    TrayIconBuilder::with_id("starwing")
        .icon(app.default_window_icon().cloned().expect("bundled icon"))
        .tooltip("StarWing")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main(app),
            "quit" => self::quit(app.clone()),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

#[tauri::command]
fn get_state(state: State<Shared>) -> serde_json::Value {
    let core = state.lock().expect("core lock");
    serde_json::to_value(core.view()).expect("serialize view")
}

/// Runs `change` on the core, then tells the windows.
fn with_core(app: &AppHandle, change: impl FnOnce(&mut Core)) {
    let state = app.state::<Shared>();
    let mut core = state.lock().expect("core lock");
    change(&mut core);
    publish(app, &mut core);
}

#[tauri::command]
fn sign_in(app: AppHandle, server: String) {
    with_core(&app, |core| core.begin_signin(server));
}

#[tauri::command]
fn cancel_sign_in(app: AppHandle) {
    with_core(&app, Core::abort_account);
}

#[tauri::command]
fn sign_out(app: AppHandle) {
    with_core(&app, |core| core.sign_out(true));
}

#[tauri::command]
fn refresh_profile(app: AppHandle) {
    with_core(&app, Core::refresh_profile);
}

#[tauri::command]
fn select_org(app: AppHandle, org_id: Option<String>) {
    with_core(&app, |core| core.select_org(org_id));
}

#[tauri::command]
fn refresh_org(app: AppHandle) {
    with_core(&app, |core| core.load_org(None));
}

#[tauri::command]
fn org_action(app: AppHandle, action: OrgAction) {
    with_core(&app, |core| core.load_org(Some(action)));
}

#[tauri::command]
fn connect_here(app: AppHandle) {
    with_core(&app, Core::start_live);
}

#[tauri::command]
fn set_settings(app: AppHandle, settings: Settings) {
    let (before, after) = {
        let state = app.state::<Shared>();
        let mut core = state.lock().expect("core lock");
        let before = core.replace_settings(settings);
        let after = core.settings.clone();
        publish(&app, &mut core);
        (before, after)
    };
    apply_windows(&app, Some(&before), &after);
}

/// Chrono, chat and ready-check actions, relayed over the wing link.
#[tauri::command]
fn comms(app: AppHandle, command: Command) {
    with_core(&app, |core| core.command(command));
}

/// The main window's radio says how it stands.
#[tauri::command]
fn share_radio(app: AppHandle, radio: serde_json::Value) {
    with_core(&app, |core| core.radio = radio);
}

/// The exact place the page made of `spot` (`stanton1@lat,lon`): positions are worked out from there.
#[tauri::command]
fn set_anchor(app: AppHandle, place: String) {
    with_core(&app, |core| core.set_anchor(place));
}

/// Where NAVIGATE leads you, for your wingmates to see; none when it's off.
#[tauri::command]
fn set_goal(app: AppHandle, goal: Option<starwing_core::game::Goal>) {
    with_core(&app, |core| core.set_goal(goal));
}

/// What became of the last `spot`, for the overlay.
#[tauri::command]
fn say_spot(app: AppHandle, text: String) {
    with_core(&app, |core| core.say_spot(text));
}

/// Overlay mode from the UI: Settings' "Edit layout", the overlay's own Done / Esc.
#[tauri::command]
fn set_overlay_mode(app: AppHandle, mode: OverlayMode) {
    set_mode(&app, mode, true);
}

/// Monitor names for the overlay's monitor picker, the primary one first.
#[tauri::command]
fn list_monitors(app: AppHandle) -> Vec<String> {
    let Some(overlay) = app.get_webview_window("overlay") else {
        return Vec::new();
    };
    let primary = overlay
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|monitor| monitor.name().cloned());
    let mut names: Vec<String> = overlay
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|monitor| monitor.name().cloned())
        .collect();
    names.sort_by_key(|name| Some(name) != primary.as_ref());
    names
}

#[tauri::command]
fn close_telemetry_setup(app: AppHandle) {
    with_core(&app, |core| {
        core.telemetry_setup = !core.sharing();
        core.dirty = true;
    });
}

#[tauri::command]
fn open_telemetry_setup(app: AppHandle) {
    with_core(&app, |core| core.telemetry_setup = true);
}

#[tauri::command]
fn open_url(url: String) {
    if url.starts_with("https://") || url.starts_with("http://") {
        let _ = open::that_detached(url);
    }
}

/// A saved TOOLS data file (`mining`), names in the current game strings; null before the first sync.
#[tauri::command]
async fn game_data(file: String) -> Option<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || datapack::read(&file))
        .await
        .ok()
        .flatten()
}

/// Saves edited rebinds: true = in the game's own file, false = as a control profile to load in game.
#[tauri::command]
async fn save_keybinds(
    state: tauri::State<'_, Shared>,
    seen: String,
    edited: String,
    profile: String,
) -> Result<bool, String> {
    let log = state.lock().expect("core lock").log_source();
    tauri::async_runtime::spawn_blocking(move || {
        gamelog::save_keybinds(log, &seen, &edited, &profile)
    })
    .await
    .map_err(|error| error.to_string())?
}

/// All the game says right now, for the DISPLAYS tab: it asks while it shows. Null without the game.
#[tauri::command]
fn game_frame(state: tauri::State<'_, Shared>) -> Option<game::panel::Frame> {
    state.lock().expect("core lock").panel()
}

/// What `press_action` can press.
#[tauri::command]
async fn game_actions(state: tauri::State<'_, Shared>) -> Result<Vec<actions::Action>, String> {
    let passphrase = state.lock().expect("core lock").settings.passphrase.clone();
    actions::list(&game::endpoint(), passphrase.trim()).await
}

/// Presses one of the game's own actions, or holds it for `hold` ms. Only ever for a press of the player's own, but for the helmet (`actions`).
#[tauri::command]
async fn press_action(
    state: tauri::State<'_, Shared>,
    name: String,
    hold: Option<u32>,
) -> Result<&'static str, String> {
    let passphrase = state.lock().expect("core lock").settings.passphrase.clone();
    actions::press(&game::endpoint(), passphrase.trim(), name, hold).await
}

/// The player's own rebinds, as the game saved them; null without a game install.
#[tauri::command]
async fn own_keybinds(state: tauri::State<'_, Shared>) -> Result<Option<String>, ()> {
    let log = state.lock().expect("core lock").log_source();
    let read = tauri::async_runtime::spawn_blocking(move || gamelog::own_keybinds(log));
    Ok(read.await.ok().flatten())
}

/// Past game sessions from the old logs the game keeps (read only), newest first.
#[tauri::command]
async fn log_history(state: tauri::State<'_, Shared>) -> Result<Vec<gamelog::Tally>, ()> {
    let log = state.lock().expect("core lock").log_source();
    let read = tauri::async_runtime::spawn_blocking(move || gamelog::history(log));
    Ok(read.await.unwrap_or_default())
}

/// Where what the old logs said is kept, so each is read once (`gamelog::shards`, `gamelog::stash`).
fn log_book(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(app.path().app_data_dir().ok()?.join("logbook.json"))
}

/// The servers you were on, from those logs and this session's, newest first.
#[tauri::command]
async fn log_shards(
    app: AppHandle,
    state: tauri::State<'_, Shared>,
) -> Result<Vec<gamelog::Stay>, ()> {
    let book = log_book(&app);
    let log = state.lock().expect("core lock").log_source();
    let read = tauri::async_runtime::spawn_blocking(move || gamelog::shards(log, book.as_deref()));
    Ok(read.await.unwrap_or_default())
}

/// Where your gear was left, from the inventory moves in those logs and this session's.
#[tauri::command]
async fn log_stash(
    app: AppHandle,
    state: tauri::State<'_, Shared>,
) -> Result<Vec<gamelog::Left>, ()> {
    let book = log_book(&app);
    let log = state.lock().expect("core lock").log_source();
    let read = tauri::async_runtime::spawn_blocking(move || gamelog::stash(log, book.as_deref()));
    Ok(read.await.unwrap_or_default())
}

/// The server, your session and the active org; `None` without an org or a link to the server.
async fn org_access(state: &tauri::State<'_, Shared>) -> Option<(Api, String, String)> {
    let (access, org) = {
        let core = state.lock().expect("core lock");
        (core.data_access(), core.active_org_id())
    };
    let ((api, token), org) = (access?, org?);
    let token = state::token_or_saved(&api, token).await?;
    Some((api, token, org))
}

/// The WebSocket address of the frequency `code` stands for, good for one connection within 30 seconds.
#[tauri::command]
async fn radio_tune(state: tauri::State<'_, Shared>, code: String) -> Result<String, String> {
    let access = state.lock().expect("core lock").data_access();
    let (api, token) = access.ok_or("Could not reach the StarWing server.")?;
    let token = state::token_or_saved(&api, token)
        .await
        .ok_or("Sign in to use the radio.")?;
    api.radio(&token, &code)
        .await
        .map(String::from)
        .map_err(|error| error.to_string())
}

/// Every player's measured planet turns, after handing over this device's `own` (`followDays` in the front end).
#[tauri::command]
async fn share_days(
    state: tauri::State<'_, Shared>,
    own: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let access = state.lock().expect("core lock").data_access();
    let (api, token) = access.ok_or("Could not reach the StarWing server.")?;
    let token = state::token_or_saved(&api, token)
        .await
        .ok_or("Sign in to continue.")?;
    api.days(&token, own)
        .await
        .map_err(|error| error.to_string())
}

/// The active org's wing frequencies, `{ manage, wing, wings: [{ id, name, code }] }`, after giving a wing
/// one (`change`: `{ wingId, code }`, ops and up). `None` without an org or a link to the server.
#[tauri::command]
async fn org_radio(
    state: tauri::State<'_, Shared>,
    change: Option<serde_json::Value>,
) -> Result<Option<serde_json::Value>, String> {
    let Some((api, token, org)) = org_access(&state).await else {
        return Ok(None);
    };
    api.wing_radio(&token, &org, change)
        .await
        .map(Some)
        .map_err(|error| error.to_string())
}

/// The active org's board (requests, needs, stock, refinery jobs, map markers), after one change.
/// `None` without an org or a link to the server.
#[tauri::command]
async fn org_board(
    state: tauri::State<'_, Shared>,
    change: Option<BoardChange>,
) -> Result<Option<serde_json::Value>, String> {
    let Some((api, token, org)) = org_access(&state).await else {
        return Ok(None);
    };
    api.board(&token, &org, change)
        .await
        .map(Some)
        .map_err(|error| error.to_string())
}

/// The active org's operations with everyone's answers, after `change` when given. `None` as above.
#[tauri::command]
async fn org_ops(
    state: tauri::State<'_, Shared>,
    change: Option<OpsChange>,
) -> Result<Option<serde_json::Value>, String> {
    let Some((api, token, org)) = org_access(&state).await else {
        return Ok(None);
    };
    api.operations(&token, &org, change)
        .await
        .map(Some)
        .map_err(|error| error.to_string())
}

/// A notification of the operating system, for the windows (an operation about to start, a line in chat).
/// `away`: not while the game or StarWing is in front, where it shows anyway.
#[tauri::command]
fn notify(app: AppHandle, title: String, body: String, away: Option<bool>) {
    #[cfg(windows)]
    let game = spot::game_in_front();
    #[cfg(not(windows))]
    let game = false;
    let looking = || {
        app.webview_windows()
            .values()
            .any(|window| window.is_focused().unwrap_or(false))
    };
    if away == Some(true) && (game || looking()) {
        return;
    }
    announce(&app, &title, &body);
}

/// The active org's build library, after publishing a build or taking one down (ops and up).
/// `None` without an org or a link to the server.
#[tauri::command]
async fn org_builds(
    state: tauri::State<'_, Shared>,
    publish: Option<serde_json::Value>,
    remove: Option<String>,
) -> Result<Option<serde_json::Value>, String> {
    let Some((api, token, org)) = org_access(&state).await else {
        return Ok(None);
    };
    api.builds(&token, &org, publish, remove)
        .await
        .map(Some)
        .map_err(|error| error.to_string())
}

/// Writes your fleet as a file other hangar tools import, to Downloads. Answers with where it is.
#[tauri::command]
async fn save_fleet(app: tauri::AppHandle, text: String) -> Result<String, String> {
    let folder = app
        .path()
        .download_dir()
        .map_err(|error| error.to_string())?;
    let file = folder.join("starwing-fleet.json");
    std::fs::write(&file, text).map_err(|error| error.to_string())?;
    Ok(file.display().to_string())
}

/// One sentence out of `phrases`, off the microphone (`voice.rs`).
#[tauri::command]
async fn recognize(app: AppHandle, phrases: Vec<String>) -> Result<Option<(String, bool)>, String> {
    let ready = move || with_core(&app, |core| core.say_spot("Listening".into()));
    tauri::async_runtime::spawn_blocking(move || voice::recognize(phrases, ready))
        .await
        .map_err(|error| error.to_string())?
}

/// A voice pack's folder: `pack.json` (`{ "style": "words" }`) and a WAV per clip, named by what it says
/// (`server/data/voicepack.py` makes them).
fn voice_folder(app: &AppHandle, voice: &str) -> Option<std::path::PathBuf> {
    let id = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';
    let folder = app.path().app_data_dir().ok()?.join("voice");
    (!voice.is_empty() && voice.chars().all(id)).then(|| folder.join(voice))
}

#[derive(serde::Serialize)]
struct VoicePack {
    style: String,
    clips: Vec<String>,
}

#[tauri::command]
async fn voice_pack(app: AppHandle, voice: String) -> Option<VoicePack> {
    let folder = voice_folder(&app, &voice)?;
    let access = app
        .state::<Shared>()
        .lock()
        .expect("core lock")
        .data_access();
    if let Some((api, token)) = access {
        let token = state::token_or_saved(&api, token).await;
        datapack::voice(&api, token.as_deref(), &voice, &folder).await;
    }
    let about = std::fs::read(folder.join("pack.json")).ok()?;
    let about: serde_json::Value = serde_json::from_slice(&about).ok()?;
    let clip = |file: std::fs::DirEntry| {
        let name = file.file_name().into_string().ok()?;
        name.strip_suffix(".wav").map(String::from)
    };
    Some(VoicePack {
        style: about["style"].as_str().unwrap_or_default().into(),
        clips: std::fs::read_dir(folder)
            .ok()?
            .filter_map(|file| clip(file.ok()?))
            .collect(),
    })
}

#[tauri::command]
async fn voice_clip(
    app: AppHandle,
    voice: String,
    name: String,
) -> Result<tauri::ipc::Response, String> {
    // Words only: nothing that leaves the folder.
    let fine = |c: char| c.is_alphanumeric() || c == ' ' || c == '\'';
    if name.is_empty() || !name.chars().all(fine) {
        return Err("no such clip".into());
    }
    let folder = voice_folder(&app, &voice).ok_or("no such voice")?;
    let bytes = std::fs::read(folder.join(format!("{name}.wav"))).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Where crashes are noted for the problem report.
fn crash_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("crash.txt"))
}

/// Notes every panic, on top of what Rust does with it anyway.
fn note_crashes(app: &AppHandle) {
    let Some(path) = crash_path(app) else {
        return;
    };
    let usual = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic| {
        usual(panic);
        use std::io::Write;
        // Started over past 64 KB.
        let full = std::fs::metadata(&path).is_ok_and(|file| file.len() > 64 * 1024);
        let file = std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .append(!full)
            .truncate(full)
            .open(&path);
        if let Ok(mut file) = file {
            let _ = writeln!(file, "{} {panic}", spot::now());
        }
    }));
}

/// Writes what helps with a bug report to Downloads, for the player to read and send. Answers with where it is.
#[tauri::command]
async fn save_report(app: AppHandle) -> Result<String, String> {
    let version = app_version(app.clone());
    let mut report = app
        .state::<Shared>()
        .lock()
        .expect("core lock")
        .report(&version);
    let crashes = crash_path(&app).and_then(|path| std::fs::read_to_string(path).ok());
    report.push_str("\nCrashes:\n");
    report.push_str(crashes.as_deref().unwrap_or("none noted\n"));
    // The Windows user's name sits in paths.
    if let Ok(home) = app.path().home_dir() {
        report = report.replace(&home.display().to_string(), "~");
    }
    let folder = app
        .path()
        .download_dir()
        .map_err(|error| error.to_string())?;
    let file = folder.join("starwing-report.txt");
    std::fs::write(&file, report).map_err(|error| error.to_string())?;
    Ok(file.display().to_string())
}

/// The active org's shared fleet, after sharing your own (`share`: vehicle id -> how; `{}` withdraws).
/// `None` without an org or a link to the server.
#[tauri::command]
async fn org_fleet(
    state: tauri::State<'_, Shared>,
    share: Option<serde_json::Value>,
) -> Result<Option<serde_json::Value>, String> {
    org_shares(state, ("fleet", "vehicles"), share).await
}

/// The same for blueprint marks (`share`: blueprint id -> "owned" | "want").
#[tauri::command]
async fn org_blueprints(
    state: tauri::State<'_, Shared>,
    share: Option<serde_json::Value>,
) -> Result<Option<serde_json::Value>, String> {
    org_shares(state, ("blueprints", "blueprints"), share).await
}

async fn org_shares(
    state: tauri::State<'_, Shared>,
    kind: (&str, &str),
    share: Option<serde_json::Value>,
) -> Result<Option<serde_json::Value>, String> {
    let Some((api, token, org)) = org_access(&state).await else {
        return Ok(None);
    };
    api.shares(&token, &org, kind, share)
        .await
        .map(Some)
        .map_err(|error| error.to_string())
}

/// A map file (`map`, `body-stanton1`, `site-…`), fetched the first time and kept (`datapack::lazy`).
#[tauri::command]
async fn map_file(
    state: tauri::State<'_, Shared>,
    file: String,
    hash: Option<String>,
) -> Result<Option<serde_json::Value>, ()> {
    let access = state.lock().expect("core lock").data_access();
    let Some((api, token)) = access else {
        return Ok(None);
    };
    let token = state::token_or_saved(&api, token).await;
    Ok(datapack::lazy(&api, token.as_deref(), &file, hash).await)
}

/// A file the server updates on its own (`finder`): revalidated each time (`datapack::live`).
#[tauri::command]
async fn live_file(
    state: tauri::State<'_, Shared>,
    file: String,
) -> Result<Option<serde_json::Value>, ()> {
    let access = state.lock().expect("core lock").data_access();
    let Some((api, token)) = access else {
        return Ok(None);
    };
    let token = state::token_or_saved(&api, token).await;
    Ok(datapack::live(&api, token.as_deref(), &file).await)
}

/// Keeps the front end's localStorage in `local.json` (`mirror` in ui/src/lib/store.svelte.js).
#[tauri::command]
async fn save_local(
    app: AppHandle,
    local: serde_json::Map<String, serde_json::Value>,
) -> Result<(), String> {
    let path = state::local_path(&app).ok_or("no config folder")?;
    tauri::async_runtime::spawn_blocking(move || state::write_local(&path, &local))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

/// Ctrl+R in the main window: fetch game data again.
#[tauri::command]
fn sync_data(app: AppHandle) {
    with_core(&app, Core::refresh_data);
}

/// The app's version, shown in SETTINGS: the release tag on CI builds (`tauri build --config`),
/// marked "dev" on builds that don't self-update.
#[tauri::command]
fn app_version(app: AppHandle) -> String {
    let version = app.package_info().version.to_string();
    if option_env!("STARWING_UPDATES").is_some() {
        version
    } else {
        format!("{version} dev")
    }
}

/// The title bar's close button.
#[tauri::command]
fn close_window(app: AppHandle, window: WebviewWindow) {
    if window.label() == "main" {
        close_main(&app);
    } else {
        let _ = window.close();
    }
}

#[tauri::command]
fn quit(app: AppHandle) {
    let state = app.state::<Shared>();
    state.lock().expect("core lock").save(&app);
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::{OverlayMode, game_made, overlay_wanted};

    #[test]
    fn only_the_games_passphrases_come_off_the_clipboard() {
        assert!(game_made("canal-iris-diamond"));
        for other in [
            "",
            "hunter2",
            "two-words",
            "a-b-c-d",
            "Canal-iris-diamond",
            "a--c",
            "a b-c-d",
        ] {
            assert!(!game_made(other), "{other}");
        }
    }

    #[test]
    fn overlay_is_only_over_the_game_or_in_use() {
        assert!(overlay_wanted(true, OverlayMode::Passive, true, false));
        assert!(!overlay_wanted(true, OverlayMode::Passive, false, false));
        assert!(overlay_wanted(true, OverlayMode::Layout, false, false));
        assert!(overlay_wanted(true, OverlayMode::Chat, false, true));
        assert!(!overlay_wanted(true, OverlayMode::Chat, false, false));
        assert!(!overlay_wanted(false, OverlayMode::Interactive, true, true));
    }
}
