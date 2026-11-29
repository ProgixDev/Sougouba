'use client';

/**
 * A new order, said out loud in the merchant portal.
 *
 * The phone app has a notification for it. A shop that runs its day from a
 * computer on the counter had nothing: the page did not move, and an order
 * nobody answers is cancelled after ten minutes.
 */

/** Fired on `window` when the shop's pending orders changed — pages listing orders read again. */
export const ORDERS_CHANGED = 'sougouba:orders-changed';

const SOUND_KEY = 'sougouba:order-sound';

/** On unless the merchant turned it off on this browser. */
export function orderSoundOn(): boolean {
  try {
    return window.localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setOrderSound(on: boolean): void {
  try {
    window.localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    // Storage refused: the choice lasts until the page is reloaded, no further.
  }
}

type AudioContextCtor = typeof AudioContext;
let audio: AudioContext | null = null;

function context(): AudioContext | null {
  if (audio) return audio;
  const Ctor: AudioContextCtor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  if (!Ctor) return null;
  audio = new Ctor();
  return audio;
}

/**
 * Browsers refuse sound from a page nobody has touched. Called on the first
 * click or key press anywhere in the portal, this is what makes the chime
 * possible later, when the merchant is looking at something else.
 */
export function unlockOrderSound(): void {
  try {
    const ctx = context();
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  } catch {
    // No audio on this browser: the toast and the tab's title still say it.
  }
}

/**
 * Three rising notes. Returns whether it could be played — false on a page
 * not yet touched since it loaded, where the browser holds sound back.
 *
 * Made with the browser's own oscillator rather than a sound file: nothing to
 * download, nothing to licence. Never scheduled on a held-back context: it
 * would otherwise ring out of nowhere at the merchant's next click.
 */
export function playOrderChime(): boolean {
  try {
    const ctx = context();
    if (!ctx) return false;
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => undefined);
      return false;
    }
    const start = ctx.currentTime + 0.02;
    [880, 1108.73, 1318.51].forEach((frequency, index) => {
      const at = start + index * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      // A soft attack and a short tail: a bell, not a beep.
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.22, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.45);
    });
    return true;
  } catch {
    return false;
  }
}

/** `(3) Commandes — Sougouba`: how many orders wait, on the tab itself, for a merchant looking at another one. */
export function showWaitingInTitle(waiting: number): void {
  // Every count already there comes off first, with or without a space after
  // it: a browser hands back a title trimmed, so "(3) " on a page with no title
  // of its own reads back as "(3)" and would otherwise be counted twice.
  // i18n-ignore: the platform's name, the same in both languages.
  const bare = document.title.replace(/^(\(\d+\+?\)\s*)+/, '').trim() || 'Sougouba';
  document.title = waiting > 0 ? `(${waiting > 99 ? '99+' : waiting}) ${bare}` : bare;
}
