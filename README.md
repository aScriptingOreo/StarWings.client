# StarWing desktop

StarWing is a desktop overlay for sharing Star Citizen telemetry with your wing. It reads the game's local telemetry stream and connects to [starwing.dev](https://starwing.dev) by default.

## Getting started

1. Run `StarWing.exe` on Windows x64 or extract the Linux x64 archive and run `./starwing`. StarWing checks telemetry setup on first launch and shows instructions if it can’t detect the setting. You can reopen **Telemetry setup** whenever the game feed is idle.
2. Enable [local telemetry for your game version](https://github.com/Sokren/sc-telemetry-deck#enabling-telemetry-in-star-citizen), then start the game and spawn a character. The client reads the stream at `127.0.0.1:2942`. Sign in with Discord and confirm the pairing code in your browser.
3. Choose an organization. You can join eligible Discord organizations from the chooser. Your org owner assigns your wing.
4. Enable **Share full game telemetry** when you want your wing to receive your game data. This includes every field the game sends, including aUEC balance when available. Switching organizations pauses sharing.

Use borderless or windowed Star Citizen for the click-through overlay on Windows or a composited X11 desktop. Enable **Reposition overlay**, drag the overlay by its heading, then clear the setting. Wayland uses a companion window.

The **You** panel shows your local telemetry, and each wingmate gets a matching card. A hex badge shows whether the player is on foot, in EVA, or seated in a ship. On foot or in EVA the card shows vitals as ring gauges. In a seat it switches to hull, shields, fuel, and boost rings, plus flight instruments, active weapon readiness, and countermeasures when available. Rings turn amber at 50% and red at 20%. The overlay resizes to fit its cards. Set **Background transparency** to 100% to remove the black panel fills, or use **Show overlay** to hide the HUD.

To check HUD changes without the game, run `cargo test preview_server -- --ignored` with `PREVIEW` set to `ship`, `foot`, or `eva`. This serves fake telemetry on `127.0.0.1:2942`. Then start the app.

## Building

Use Rust 1.94. On Windows, install the MSVC C++ build tools. On Linux, install OpenGL, Wayland, and XKB development libraries. On Debian or Ubuntu, the build uses `libgl1-mesa-dev`, `libwayland-dev`, `libxkbcommon-dev`, and `pkg-config`.

```sh
cargo test --locked
cargo build --release --locked
```

The tests use a local fake telemetry service. GitHub Actions builds the Windows executable and Linux archive as workflow artifacts. Set the optional build-time `STARWING_SERVER` to change the default service URL.
