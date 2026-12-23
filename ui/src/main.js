import { mount } from 'svelte';
import './app.css';
import './lib/calm.svelte.js';
import App from './App.svelte';
import Overlay from './Overlay.svelte';

// One bundle for both windows; the overlay window loads `index.html#overlay`.
const overlay = location.hash === '#overlay';
document.documentElement.classList.toggle('overlay', overlay);
mount(overlay ? Overlay : App, { target: document.body });
