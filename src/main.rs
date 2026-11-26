#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod app;
mod auth;
mod game;
mod gamelog;
mod hud;
mod live;
mod org;
mod places;
#[cfg(test)]
mod preview;
mod telemetry_setup;

fn main() -> eframe::Result {
    let runtime = tokio::runtime::Runtime::new().expect("start network runtime");
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([540., 460.])
            .with_min_inner_size([380., 340.]),
        ..Default::default()
    };
    eframe::run_native(
        "StarWing",
        options,
        Box::new(move |creation| Ok(Box::new(app::StarWing::new(creation, runtime)))),
    )
}

use eframe::egui;
