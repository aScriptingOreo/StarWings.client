import { mount } from 'svelte';
import './app.css';
import './lib/calm.svelte.js';
import App from './App.svelte';
import Overlay from './Overlay.svelte';
import { holding, tapping } from './lib/pinch.js';

// Browsers leave this out on pages without https, as other devices get them (lib/remote.svelte.js).
crypto.randomUUID ??= () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (digit) => (+digit ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+digit / 4)))).toString(16));

// One bundle for both windows; the overlay window loads `index.html#overlay`.
const overlay = location.hash === '#overlay';
if (!overlay) (holding(), tapping());
document.documentElement.classList.toggle('overlay', overlay);
mount(overlay ? Overlay : App, { target: document.body });
