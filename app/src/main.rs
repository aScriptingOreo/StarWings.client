#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! StarWing desktop: Rust keeps the data (`core`), the Svelte front end in `ui/` draws it.

mod state;

use crate::state::{Core, Settings, WindowPlace};
use starwing_core::{auth::OrgAction, setup};
use std::{sync::Mutex, time::Duration};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, Window, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

type Shared = Mutex<Core>;

/// How often the front end hears about game and wing changes.
const TICK: Duration = Duration::from_millis(250);
/// Where "Reset overlay" puts the overlay, in physical pixels.
const OVERLAY_HOME: [i32; 2] = [40, 40];

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();
            let core = Core::new(&handle);
            let settings = core.settings.clone();
            let wayland = core.wayland;
            app.manage(Mutex::new(core));
            if let Some(overlay) = app.get_webview_window("overlay") {
                if wayland {
                    // Wayland can't pin windows on top; the overlay is a normal companion window.
                    let _ = overlay.set_decorations(true);
                    let _ = overlay.set_always_on_top(false);
                    let _ = overlay.set_skip_taskbar(false);
                    let _ = overlay.set_resizable(true);
                } else if let Some([x, y]) = settings.overlay_position {
                    let _ = overlay.set_position(PhysicalPosition::new(x, y));
                }
            }
            restore_main(&handle, settings.main_window);
            apply_windows(&handle, None, &settings);
            tray(&handle)?;
            // Only tag builds (CI sets this) update themselves, so local builds stay put.
            if option_env!("STARWING_UPDATES").is_some() {
                let handle = handle.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(error) = update(&handle).await {
                        eprintln!("update check failed: {error}");
                    }
                });
            }
            std::thread::spawn(move || ticker(handle));
            Ok(())
        })
        .on_window_event(|window, event| match (window.label(), event) {
            ("overlay", WindowEvent::Moved(position)) => {
                let state = window.state::<Shared>();
                let mut core = state.lock().expect("core lock");
                if !core.wayland && core.adjust_overlay {
                    core.settings.overlay_position = Some([position.x, position.y]);
                    core.dirty = true;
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
            ("main", WindowEvent::Moved(_) | WindowEvent::Resized(_)) => remember_main(window),
            ("main", WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                close_main(window.app_handle());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            sign_in,
            cancel_sign_in,
            sign_out,
            refresh_profile,
            join_discord,
            select_org,
            refresh_org,
            org_action,
            connect_here,
            set_settings,
            adjust_overlay,
            reset_overlay,
            check_telemetry,
            close_telemetry_setup,
            open_telemetry_setup,
            open_url,
            close_window,
            quit,
        ])
        .run(tauri::generate_context!())
        .expect("run StarWing");
}

/// Installs a newer GitHub release, if there is one, and restarts into it. On Windows the
/// installer closes this process itself.
// ponytail: silent at startup; add a "restart to update" prompt if mid-session restarts annoy.
async fn update(app: &AppHandle) -> tauri_plugin_updater::Result<()> {
    use tauri_plugin_updater::UpdaterExt;
    if let Some(update) = app.updater()?.check().await? {
        update.download_and_install(|_, _| {}, || {}).await?;
        app.restart();
    }
    Ok(())
}

/// Pushes the snapshot to every window when it changes; saves settings now and then.
fn ticker(app: AppHandle) {
    let mut last = serde_json::Value::Null;
    let mut beats = 0u32;
    loop {
        std::thread::sleep(TICK);
        let view = {
            let state = app.state::<Shared>();
            let mut core = state.lock().expect("core lock");
            core.tick();
            beats += 1;
            if beats.is_multiple_of(8) {
                core.save(&app);
            }
            serde_json::to_value(core.view()).expect("serialize view")
        };
        if view != last {
            let _ = app.emit("state", &view);
            last = view;
        }
    }
}

/// Sends the current snapshot right away, so a click shows its effect without waiting.
fn publish(app: &AppHandle, core: &mut Core) {
    core.tick();
    let _ = app.emit(
        "state",
        serde_json::to_value(core.view()).expect("serialize view"),
    );
}

/// Window side effects of a settings change (`before` is None at startup).
fn apply_windows(app: &AppHandle, before: Option<&Settings>, after: &Settings) {
    if before.is_none_or(|before| before.ui_zoom != after.ui_zoom)
        && let Some(main) = app.get_webview_window("main")
    {
        let _ = main.set_zoom(after.ui_zoom);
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
    if before.is_none() {
        // Locked, the overlay lets every click through to the game.
        let _ = overlay.set_ignore_cursor_events(true);
    }
}

/// Puts the main window back where it was left, then shows it (it starts hidden so it
/// doesn't flash at the default spot). A spot no monitor covers any more is skipped.
fn restore_main(app: &AppHandle, place: Option<WindowPlace>) {
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    if let Some(place) = place {
        let _ = main.set_size(PhysicalSize::new(place.width, place.height));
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
        if place.maximized {
            let _ = main.maximize();
        }
    }
    let _ = main.show();
}

/// Records the main window's spot as it moves or resizes.
fn remember_main(window: &Window) {
    if window.is_minimized().unwrap_or(true) || !window.is_visible().unwrap_or(false) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let (position, size) = (window.outer_position(), window.inner_size());
    let state = window.state::<Shared>();
    let mut core = state.lock().expect("core lock");
    let mut place = core.settings.main_window.unwrap_or_default();
    place.maximized = maximized;
    // Keep the restored size and spot while maximized, so un-maximizing goes back there.
    if !maximized && let (Ok(position), Ok(size)) = (position, size) {
        (place.x, place.y) = (position.x, position.y);
        (place.width, place.height) = (size.width, size.height);
    }
    if core.settings.main_window != Some(place) {
        core.settings.main_window = Some(place);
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
fn join_discord(app: AppHandle, guild_id: String) {
    with_core(&app, |core| core.join_discord_organization(guild_id));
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

/// Lets the overlay take clicks so it can be dragged; off again locks it to click-through.
#[tauri::command]
fn adjust_overlay(app: AppHandle, on: bool) {
    with_core(&app, |core| core.adjust_overlay = on);
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.set_ignore_cursor_events(!on);
    }
}

#[tauri::command]
fn reset_overlay(app: AppHandle) {
    with_core(&app, |core| {
        core.settings.overlay_position = Some(OVERLAY_HOME);
        core.dirty = true;
    });
    if let Some(overlay) = app.get_webview_window("overlay") {
        let [x, y] = OVERLAY_HOME;
        let _ = overlay.set_position(PhysicalPosition::new(x, y));
    }
}

#[tauri::command]
fn check_telemetry() -> bool {
    setup::configured()
}

#[tauri::command]
fn close_telemetry_setup(app: AppHandle) {
    with_core(&app, |core| {
        core.telemetry_setup = false;
        core.settings.telemetry_setup_seen = true;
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

/// The title bar's close button.
#[tauri::command]
fn close_window(app: AppHandle) {
    close_main(&app);
}

#[tauri::command]
fn quit(app: AppHandle) {
    let state = app.state::<Shared>();
    state.lock().expect("core lock").save(&app);
    app.exit(0);
}
