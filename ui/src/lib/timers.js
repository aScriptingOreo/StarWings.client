// Your own countdowns (TOOLS > TIMERS): refinery jobs, claims, terminals. Checked by `node ui/src/lib/timers.check.js`.
import { durationMs } from './hud.js';

const UNITS = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };
/** How long, from `1h 20m`, `45m`, `2d 3h`, `1:20:00` or bare minutes (`90`); null when it says none. */
export function span(text) {
  const typed = text.trim().toLowerCase();
  if (/^\d+$/.test(typed)) return Number(typed) * UNITS.m || null;
  const parts = [...typed.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])[a-z]*/g)];
  if (parts.length && !typed.replace(/(\d+(?:\.\d+)?)\s*([dhms])[a-z]*/g, '').trim()) return parts.reduce((sum, [, count, unit]) => sum + count * UNITS[unit], 0) || null;
  return durationMs(typed) || null;
}

/** What's left: `2d 3h`, `1:05:09`, `DONE`. */
export function remaining(ends, now) {
  const seconds = Math.ceil((ends - now) / 1000);
  if (seconds <= 0) return 'DONE';
  if (seconds >= 86_400) return `${Math.floor(seconds / 86_400)}d ${Math.floor((seconds % 86_400) / 3600)}h`;
  const two = (value) => String(value).padStart(2, '0');
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}
