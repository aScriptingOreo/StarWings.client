// The overlay compass's math (overlay/CompassWidget.svelte): where its pointer goes, and when there is none.
// Checked by `node ui/src/lib/compass.check.js`.

export const SPAN = 90; // degrees from end to end

/** Degrees from `heading` to `angle` the short way: -180 to 180, right is positive. */
export const off = (angle, heading) => ((((angle - heading) % 360) + 540) % 360) - 180;

// shortcut: a guess at how far from a place's middle the game already (or still) names it, or a jump to it ends; measure it in the game.
const NAMED = 2000;
/** How many metres off your worked out position (`hud.fix`, core/src/track.rs) may be. */
export const blur = (fix) => Math.max((fix?.flown ?? 0) / 10, /[@~]/.test(fix?.place ?? '') ? 0 : NAMED);

/** Whether a goal `far` metres away can be pointed at: closer, being a little off turns the pointer round and round. */
export const sure = (far, fix) => far > 3 * blur(fix);

const MOVING = 20; // m/s: slower than this a ship hovers or settles, and its way says nothing of where it's going
/** Degrees you're climbing (or sinking), the way you fly: the game doesn't say where the nose points. Null when hardly moving. */
export const climb = ({ speed, verticalSpeed } = {}) => (speed >= MOVING && verticalSpeed != null ? (Math.asin(Math.max(-1, Math.min(1, verticalSpeed / speed))) * 180) / Math.PI : null);
