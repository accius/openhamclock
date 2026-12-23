/**
 * Shared Santa overlay helpers for the flat, azimuthal, and globe maps.
 * Visibility stays date-gated in santa.js (24–25 December UTC, or ?santa=).
 */
import { formatPresents, getSantaState, resolveSantaClock } from './santa.js';

export const SANTA_MARKER_HTML =
  '<div style="font-size:22px;line-height:1;filter:drop-shadow(0 0 3px rgba(0,0,0,.7))">🦌🛷</div>';

export function readSantaOverlay(realNowMs = Date.now()) {
  const clock = resolveSantaClock(realNowMs);
  const state = getSantaState(clock.nowMs);
  return { clock, state };
}

export function santaPopupHtml(state, simulated = false) {
  const where =
    state.phase === 'flight'
      ? `over <b>${state.lastStop}</b> · next stop ${state.nextStop}`
      : state.phase === 'home'
        ? 'heading home to the North Pole'
        : 'at the North Pole';
  return `<b>🎅 Santa</b> ${where}<br>${formatPresents(state.delivered)} presents delivered${
    simulated ? '<br><i>simulated</i>' : ''
  }`;
}

/** Azimuthal maps have no world copies, so Santa is a single marker. */
export function santaMarkerOffsets(projection) {
  return projection === 'azimuthal' ? [0] : [-360, 0, 360];
}
