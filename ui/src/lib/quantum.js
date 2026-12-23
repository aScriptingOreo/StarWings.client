// How long a quantum jump takes and what it burns, for the MAP. Checked by `node ui/src/lib/quantum.check.js`.
import { plain } from './markup.js';

const GM = 1e9;
/**
 * A straight jump of `metres` with a drive's stats (parts.json) and `tank` SCU of quantum fuel:
 * `{ seconds, share (of a full tank), range (m) }`. The game ramps up through two accelerations; taking
 * their mean both ways makes it an estimate.
 */
export function trip(drive, tank, metres) {
  if (!drive?.speed || !(metres > 0)) return null;
  const pull = (drive.accel1 + drive.accel2) / 2 || Infinity;
  const ramp = drive.speed ** 2 / pull; // m spent speeding up and slowing down
  const flying = metres > ramp ? metres / drive.speed + drive.speed / pull : 2 * Math.sqrt(metres / pull);
  const burn = drive.fuel ? (metres / GM) * drive.fuel : null;
  return { seconds: (drive.spool ?? 0) + flying, share: burn && tank ? burn / tank : null, range: drive.fuel && tank ? (tank / drive.fuel) * GM : null };
}

/** The vehicle a telemetry model name ("Prospector", "Constellation Mk5 Centaurus") means: every word in it, the shortest such name. */
export function flown(list, model) {
  const words = (model ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const fits = (list ?? []).filter((vehicle) => {
    // Without game text the model is the class code's words, as in the id ("rsi-constellation-mk5-centaurus").
    return [plain(vehicle.text.name).toLowerCase().split(/\s+/), vehicle.id.split('-')].some((name) => words.every((word) => name.includes(word)));
  });
  return fits.sort((a, b) => a.text.name.length - b.text.name.length)[0] ?? null;
}
