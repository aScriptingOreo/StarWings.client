use crate::hud;
use eframe::egui::{self, Context, Ui};

pub const SUPPORTED: bool = cfg!(any(windows, target_os = "linux"));
#[cfg(any(windows, target_os = "linux"))]
const VARIABLE: &str = "GRPC_CLIENT_SERVER_ENABLED";
const GUIDE: &str =
    "https://github.com/Sokren/sc-telemetry-deck#enabling-telemetry-in-star-citizen";

#[cfg(windows)]
pub fn configured() -> bool {
    use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let Some(root) = std::env::var_os("SystemRoot") else {
        return false;
    };
    let reg = PathBuf::from(root).join("System32").join("reg.exe");
    let query = |key: &str| {
        let output = Command::new(&reg)
            .args(["query", key, "/v", VARIABLE])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()?;
        output
            .status
            .success()
            .then(|| registry_setting(&String::from_utf8_lossy(&output.stdout)))
    };
    query(r"HKCU\Environment")
        .or_else(|| query(r"HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment"))
        .unwrap_or(false)
}

#[cfg(windows)]
fn registry_setting(output: &str) -> bool {
    output.lines().any(|line| {
        let mut columns = line.trim_start().splitn(3, "    ");
        columns
            .next()
            .is_some_and(|name| name.eq_ignore_ascii_case(VARIABLE))
            && matches!(columns.next(), Some("REG_SZ" | "REG_EXPAND_SZ"))
            && columns.next() == Some("true")
    })
}

#[cfg(target_os = "linux")]
pub fn configured() -> bool {
    std::env::var(VARIABLE).as_deref() == Ok("true")
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn configured() -> bool {
    true
}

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

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn registry_query_requires_the_saved_true_value() {
        assert!(registry_setting(
            "\r\nHKEY_CURRENT_USER\\Environment\r\n    GRPC_CLIENT_SERVER_ENABLED    REG_SZ    true\r\n"
        ));
        assert!(!registry_setting(
            "    GRPC_CLIENT_SERVER_ENABLED    REG_SZ    false\r\n"
        ));
        assert!(!registry_setting(
            "    GRPC_CLIENT_SERVER_ENABLED    REG_SZ    true extra\r\n"
        ));
        assert!(!registry_setting(
            "    ANOTHER_VARIABLE    REG_SZ    true\r\n"
        ));
        assert!(!registry_setting(""));
    }
}
