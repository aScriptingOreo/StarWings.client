import { cubicInOut } from 'svelte/easing';

/**
 * A pilot changing place flies there. Changing section (another wing, unassigned) also glows
 * orange and flickers in at 15 Hz like a MAGI verdict; reshuffles inside a wing just slide.
 * Cards that only appear or vanish don't animate.
 * Use `in:arrive|global={{ key }} out:leave|global={{ key }}` with the same key on both ends
 * (global: cards often move because the shard grouping around them was rebuilt).
 */
const DURATION = 550;

/** For lists that shouldn't animate. */
export const still = () => ({ duration: 0 });

// Cards folded away (closed <details>) have no box to fly from or to: they don't pair up.
// Neither do cards on a page being swapped out (`hush`): global outros would otherwise keep
// the old tab on screen while it fades, and cards on the new tab would fly in from it.
let hushed = false;
const hidden = (node) => hushed || node.getClientRects().length === 0;

/** Call right before switching tabs: no card moves until that switch has rendered. */
export function hush() {
  hushed = true;
  setTimeout(() => (hushed = false));
}

const leaving = new Map();
const arriving = new Map();

/** Same pairing as svelte/transition's crossfade: each side finds the other when it starts. */
function pair(own, other, intro) {
  return (node, { key }) => {
    if (hidden(node)) return still();
    own.set(key, node);
    if (!intro) lift(node);
    return () => {
      const counterpart = other.get(key);
      if (!counterpart) {
        own.delete(key);
        return still();
      }
      other.delete(key);
      return fly(counterpart, node, intro);
    };
  };
}

/** Takes a leaving card out of the layout where it stands, so the wings don't stretch while it flies. */
function lift(node) {
  const { offsetTop, offsetLeft, offsetWidth } = node;
  Object.assign(node.style, {
    position: 'absolute',
    top: offsetTop + 'px',
    left: offsetLeft + 'px',
    width: offsetWidth + 'px',
    zIndex: 4,
  });
}

function fly(from, node, intro) {
  const a = from.getBoundingClientRect();
  const b = node.getBoundingClientRect();
  const dx = a.left - b.left;
  const dy = a.top - b.top;
  const moved = from.closest('.section') !== node.closest('.section');
  return {
    duration: DURATION,
    easing: cubicInOut,
    css: (t, u) => {
      let css = `transform: translate(${u * dx}px, ${u * dy}px); opacity: ${t};`;
      if (intro && moved) {
        // In flight: lit outline. Landed (last 40 %): blinks like a MAGI verdict.
        const blink = t > 0.6 && Math.floor(t * 24) % 2 === 0;
        const glow = t > 0.6 ? (blink ? 1 : 0.25) : 1;
        css += `position: relative; z-index: 5; outline: 1px solid rgba(255, 153, 0, ${glow});
          box-shadow: 0 0 18px rgba(255, 153, 0, ${0.6 * glow}); ${blink ? 'filter: brightness(1.8);' : ''}`;
      }
      return css;
    },
  };
}

/** Out transition for a block holding moving cards: off the layout at once, fades out meanwhile. */
export function lifted(node) {
  if (hidden(node)) return still();
  lift(node);
  return { duration: DURATION, css: (t) => `opacity: ${t}` };
}

export const leave = pair(leaving, arriving, false);
export const arrive = pair(arriving, leaving, true);
