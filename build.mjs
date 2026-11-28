// `npm run build`: `tauri build` signed with the local updater key (.keys/, git-ignored).
// Tauri won't bundle without it once the updater is configured. CI passes the key as a secret instead.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

process.env.TAURI_SIGNING_PRIVATE_KEY ??= readFileSync(".keys/starwing-updater.key", "utf8");
process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= "";
execSync(["tauri build", ...process.argv.slice(2)].join(" "), { stdio: "inherit" });
