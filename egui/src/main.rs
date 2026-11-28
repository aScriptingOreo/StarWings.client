#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod app;
mod hud;
mod org;
mod telemetry_setup;

// The data side lives in starwing-core; these keep `crate::live` and friends resolving.
use starwing_core::{auth, game, gamelog, live};

fn main() -> eframe::Result {
    let runtime = tokio::runtime::Runtime::new().expect("start network runtime");
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([540., 460.])
            .with_min_inner_size([380., 340.])
            // The header is the title bar (hud::header), with its own window buttons.
            .with_decorations(false)
            // eframe picks one GL config for every window from this one; without alpha the
            // Linux overlay can't be see-through. The main window paints opaque anyway.
            .with_transparent(cfg!(target_os = "linux")),
        ..Default::default()
    };
    eframe::run_native(
        "StarWing",
        options,
        Box::new(move |creation| Ok(Box::new(app::StarWing::new(creation, runtime)))),
    )
}

use eframe::egui;
