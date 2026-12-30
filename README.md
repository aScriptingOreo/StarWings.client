# StarWing desktop

StarWing is a desktop overlay for sharing Star Citizen telemetry with your wing. It reads the game's local telemetry stream and connects to [starwing.dev](https://starwing.dev) by default.

## Getting started

1. Run `StarWing.exe` on Windows x64 or extract the Linux x64 archive and run `./starwing`. StarWing asks for your telemetry passphrase on first launch; reopen **Telemetry setup** whenever the game feed is idle.
2. In Star Citizen (Alpha 5.0 or later), open **Options > Comms, FOIP, VR & Head Tracking**, set **Game Telemetry** and **Game Telemetry Debug Info** (shard, ping, server FPS) to **Yes**, click **Game Telemetry Passphrase** to copy it and paste it into StarWing. The client reads the stream at `127.0.0.1:2942`. Then sign in with Discord and confirm the pairing code in your browser.
3. Choose an organization. You can join eligible Discord organizations from the chooser. Your org owner assigns your wing.
4. Your wing receives vitals, crew seat, environment, vehicle and weapon state. Your aUEC balance, player name, tracked contract, location and debug statistics from the game feed are never sent.

Use borderless or windowed Star Citizen for the click-through overlay on Windows or a composited X11 desktop. Enable **Reposition overlay**, drag the overlay by its heading, then clear the setting. Wayland uses a companion window.

Under each pilot's health, the shard ping shows the round trip to the cloud region their shard runs in (from the server address in Game.log, measured every 30 seconds). The game doesn't report ping or server FPS itself.

The **You** panel shows your local telemetry, and each wingmate gets a matching card. A hex badge shows whether the player is on foot, in EVA, or seated in a ship. On foot or in EVA the card shows vitals as ring gauges. In a seat it switches to hull, shields, fuel, and boost rings, plus flight instruments, active weapon readiness, and countermeasures when available. Rings turn amber at 50% and red at 20%. The overlay resizes to fit its cards. Set **Background transparency** to 100% to remove the black panel fills, or use **Show overlay** to hide the HUD.

## Layout

| Path | What |
|------|------|
| `core/` | The data side: game feed, Game.log reader, account API, wing link. |
| `app/` | The Tauri app. `src/state.rs` owns the state and sends the windows a JSON snapshot whenever it changes; `src/main.rs` has the commands, tray and windows. |
| `ui/` | The Svelte front end for both windows (`index.html#overlay` is the overlay). |
| `egui/` | The previous egui window, kept buildable until the Tauri app has been used for a while. |

## Working on the UI

Use Rust 1.94 and Node 24, then `npm ci` once.

- `npm run dev` starts the app with the Vite dev server. Saving a `.svelte` or `.js` file updates the open windows in place; only Rust changes rebuild and restart the app.
- `npm run vite` and opening `http://localhost:1420/` (or `/?tab=org`, `/#overlay`) shows the UI in a browser with mock data from `ui/src/lib/mock.js`. No game, sign-in or Rust build needed.
- To feed fake game telemetry to the real app, run `cargo test -p starwing-core preview_server -- --ignored` with `PREVIEW` set to `ship`, `foot`, or `eva`, then start the app. Sign out first: a signed-in app sends that fake telemetry to your real wing.

## Building

On Windows, install the MSVC C++ build tools. On Debian or Ubuntu, install `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, plus `libgl1-mesa-dev`, `libwayland-dev`, `libxkbcommon-dev` and `pkg-config` for the egui crate, and `libasound2-dev` for the radio.

```sh
npm ci
npm run check                     # Svelte type and template checks
cargo test --workspace --locked
npm run build                     # target/release/starwing(.exe) plus an installer or AppImage
```

The tests use a local fake telemetry service. GitHub Actions builds the Windows EXE and installer and the Linux AppImage as workflow artifacts. Set the optional build-time `STARWING_SERVER` to change the default service URL.

## Releases and updates

Push a version tag to release: `git tag v0.2.0 && git push origin v0.2.0`. The tag is the version (no file to bump). CI builds the signed NSIS installer, standalone `StarWing.exe` and AppImage, publishes them as a GitHub release with a `latest.json` update manifest, then deletes all but the two newest releases and workflow artifacts.

Tag builds check `releases/latest/download/latest.json` at startup, install a newer version and restart (`STARWING_UPDATES` set at compile time; local and branch builds never update themselves). The standalone `StarWing.exe` (no NSIS `uninstall.exe` beside it) uses the `windows-x86_64-portable` entry instead: it downloads the signed exe, renames itself to `StarWing.old`, writes the new one in its place and relaunches.

Every bundle is signed: once the updater is configured, Tauri won't bundle without the private key. The key pair lives in `.keys/` (git-ignored, never commit it) and `npm run build` (`build.mjs`) signs with it; CI uses the same key from the `TAURI_SIGNING_PRIVATE_KEY` repo secret (no password). The public half is `plugins.updater.pubkey` in `app/tauri.conf.json`. Lose the private key and installed apps can't update any more, so keep a copy somewhere safe.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): use, fork, modify and share StarWing for any noncommercial purpose. Selling it or using it commercially is not allowed. Keep the `Required Notice:` line and the license with any copy you pass on. The bundled Barlow Condensed font keeps its own SIL Open Font License.

