import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Game data (map, finder, mining…) comes from the StarWing server, never with the client.
const PACKS = fileURLToPath(new URL('../server/datapack', import.meta.url));

/** Browser preview only: `/samples/<file>.json` from the newest data pack built in the server repo next door. */
const samples = {
  name: 'samples',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/samples/', (request, response) => {
      const file = /^\/?([a-z0-9-]+\.json)(?:\?|$)/.exec(request.url)?.[1];
      const builds = existsSync(PACKS) ? readdirSync(PACKS).filter((name) => existsSync(join(PACKS, name, 'manifest.json'))).sort().reverse() : [];
      const path = file && [...builds.slice(0, 1).map((build) => join(PACKS, build, file)), join(PACKS, file)].find(existsSync);
      response.statusCode = path ? 200 : 404;
      response.setHeader('Content-Type', 'application/json');
      response.end(path ? readFileSync(path) : 'null');
    });
  },
};

/** `npm run dev` only: phones and tablets (remote access) get ui/dist, not this server, so that is built anew with every change. */
const phones = {
  name: 'phones',
  apply: 'serve',
  configureServer() {
    if (!process.env.TAURI_ENV_PLATFORM) return;
    const vite = fileURLToPath(new URL('node_modules/vite/bin/vite.js', import.meta.url));
    if (globalThis.phones) return; // this server started over (a changed config): the builder is still there
    // Without Vite's lock, or a release couldn't be built meanwhile.
    globalThis.phones = spawn(process.execPath, [vite, 'build', '--watch', '--bypass-lock', '--logLevel', 'warn'], { stdio: 'inherit', env: { ...process.env, NODE_ENV: 'production' } });
    process.on('exit', () => globalThis.phones.kill());
  },
};

/** A release never carries preview or game data: the build fails if a module of it slips in. */
const noData = {
  name: 'no-data',
  apply: 'build',
  generateBundle(_, bundle) {
    const found = Object.values(bundle).flatMap((chunk) => Object.keys(chunk.modules ?? {})).filter((id) => /mock|datapack|\.json$/.test(id));
    if (found.length) this.error(`Data in the client bundle:\n${found.slice(0, 5).join('\n')}`);
  },
};

// The front end lives in ui/; Tauri loads it from the dev server or ui/dist.
export default defineConfig({
  root: 'ui',
  plugins: [svelte(), samples, phones, noData],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
});
