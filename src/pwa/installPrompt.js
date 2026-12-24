/**
 * In-app PWA install prompt. Chromium fires `beforeinstallprompt`; Safari
 * uses Add to Home Screen and never fires it. The prompt is opt-in: we
 * stash the event and expose a small Install control, we never auto-prompt.
 */

const DISMISS_KEY = 'ohc_pwa_install_dismissed';

let deferred = null;
const listeners = new Set();

function emit() {
  for (const fn of listeners) {
    try {
      fn(getInstallState());
    } catch {
      /* ignore */
    }
  }
}

export function getInstallState() {
  let dismissed = false;
  try {
    dismissed = localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    dismissed = false;
  }
  const standalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone === true);
  return {
    available: !!deferred && !dismissed && !standalone,
    standalone: !!standalone,
  };
}

export function subscribeInstall(fn) {
  listeners.add(fn);
  fn(getInstallState());
  return () => listeners.delete(fn);
}

export function setupInstallPrompt() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    emit();
  });
}

export async function promptInstall() {
  if (!deferred) return false;
  deferred.prompt();
  const choice = await deferred.userChoice.catch(() => null);
  deferred = null;
  emit();
  return choice?.outcome === 'accepted';
}

export function dismissInstall() {
  try {
    localStorage.setItem(DISMISS_KEY, '1');
  } catch {
    /* ignore */
  }
  emit();
}
