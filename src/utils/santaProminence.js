/**
 * Christmas Eve prominence for the Santa tracker.
 *
 * The sleigh itself is already date-gated in santa.js (visible on 24–25
 * December UTC, or whenever ?santa= simulates that window). This module
 * only remembers whether the visitor dismissed the front-of-layout banner
 * for that UTC year, so a kiosk can put the tracker away without rewriting
 * a saved layout.
 */

const DISMISS_KEY = 'openhamclock_santaBannerDismissed';

export function santaDismissYear(nowMs = Date.now()) {
  return new Date(nowMs).getUTCFullYear();
}

export function isSantaBannerDismissed(nowMs = Date.now()) {
  try {
    return localStorage.getItem(DISMISS_KEY) === String(santaDismissYear(nowMs));
  } catch {
    return false;
  }
}

export function dismissSantaBanner(nowMs = Date.now()) {
  try {
    localStorage.setItem(DISMISS_KEY, String(santaDismissYear(nowMs)));
  } catch {
    /* private mode */
  }
}

export function restoreSantaBanner() {
  try {
    localStorage.removeItem(DISMISS_KEY);
  } catch {
    /* private mode */
  }
}
