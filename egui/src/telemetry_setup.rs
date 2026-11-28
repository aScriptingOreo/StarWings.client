use crate::hud;
use eframe::egui::{self, Context, Ui};

pub use starwing_core::setup::{GUIDE, SUPPORTED, configured};

#[derive(Default)]
pub struct Prompt {
    checked: Option<bool>,
}

impl Prompt {
    pub fn show(&mut self, ctx: &Context, receiving: bool) -> bool {
        let frame = egui::Frame::popup(&ctx.style()).corner_radius(0);
        let modal = egui::Modal::new(egui::Id::new("telemetry_setup"))
            .frame(frame)
            .show(ctx, |ui| {
                ui.set_width((ctx.content_rect().width() - 42.).min(440.));
                ui.heading(hud::text("Enable game telemetry", 22., hud::ORANGE));
                egui::ScrollArea::vertical()
                    .max_height((ctx.content_rect().height() - 112.).max(80.))
                    .show(ui, |ui| {
                        instructions(ui);
                        ui.hyperlink_to("Setup for other game versions", GUIDE);
                    });
                ui.separator();
                if receiving {
                    ui.label(hud::text("Receiving game telemetry.", 15., hud::GREEN));
                } else if let Some(detected) = self.checked {
                    let (message, color) = if detected {
                        ("Telemetry setting detected.", hud::GREEN)
                    } else {
                        ("StarWing can’t see the telemetry setting yet.", hud::AMBER)
                    };
                    ui.label(hud::text(message, 15., color));
                }
                ui.horizontal_wrapped(|ui| {
                    if !receiving && ui.button("Check again").clicked() {
                        self.checked = Some(configured());
                        ctx.request_repaint();
                    }
                    ui.button(if receiving || self.checked == Some(true) {
                        "Done"
                    } else {
                        "Set up later"
                    })
                    .clicked()
                })
                .inner
            });
        modal.inner || modal.should_close()
    }
}

#[cfg(windows)]
fn instructions(ui: &mut Ui) {
    ui.label("Close Star Citizen and the RSI Launcher completely. Run this in PowerShell, then reopen the launcher and start the game.");
    copy_setting(ui, "Copy command", "setx GRPC_CLIENT_SERVER_ENABLED true");
}

#[cfg(target_os = "linux")]
fn instructions(ui: &mut Ui) {
    ui.label("On desktops that use the systemd user environment, create ~/.config/environment.d/90-starwing-telemetry.conf and add this line. Sign out and back in, then reopen the RSI Launcher and StarWing.");
    copy_setting(ui, "Copy setting", "GRPC_CLIENT_SERVER_ENABLED=true");
    ui.collapsing("Wine prefix setup", |ui| {
        ui.label("Close the game and launcher. Replace the path with your Star Citizen Wine prefix, run this command, then restart Wine for that prefix. Start the game and spawn to verify the feed.");
        copy_setting(
            ui,
            "Copy Wine command",
            r#"WINEPREFIX="/path/to/star-citizen-prefix" wine reg add 'HKCU\Environment' /v GRPC_CLIENT_SERVER_ENABLED /t REG_SZ /d true /f"#,
        );
    });
}

#[cfg(not(any(windows, target_os = "linux")))]
fn instructions(_: &mut Ui) {}

#[cfg(any(windows, target_os = "linux"))]
fn copy_setting(ui: &mut Ui, label: &str, command: &str) {
    ui.label(egui::RichText::new(command).monospace());
    if ui.button(label).clicked() {
        ui.ctx().copy_text(command.to_owned());
    }
}
