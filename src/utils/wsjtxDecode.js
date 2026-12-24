/**
 * WSJT-X decode helpers — reply eligibility, "calling you", and watchlist matching.
 *
 * Pure functions so the map popup, decode list, and alert feeds share one
 * definition of a recent, replyable decode.
 */

export const WSJTX_REPLY_MAX_AGE_MS = 2 * 60 * 1000;

/** Settings toggle: Reply buttons are offered unless the operator turned them off. */
export function wsjtxReplyOffered() {
  try {
    const cfg = JSON.parse(localStorage.getItem('openhamclock_config') || '{}');
    return cfg.wsjtxReplyEnabled !== false;
  } catch {
    return true;
  }
}

const stripCall = (call) =>
  String(call || '')
    .toUpperCase()
    .replace(/[<>]/g, '')
    .trim();

/** Base call without portable suffixes: K0CJH/P → K0CJH. */
export function baseCallsign(call) {
  const c = stripCall(call);
  if (!c) return '';
  const slash = c.indexOf('/');
  return slash === -1 ? c : c.slice(0, slash);
}

export function callsMatch(a, b) {
  const na = stripCall(a);
  const nb = stripCall(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  return baseCallsign(na) === baseCallsign(nb);
}

/** The other station in a decode (CQ caller, or whoever is not us). */
export function decodeStationCall(decode, myCall) {
  if (!decode) return '';
  if (decode.caller) return stripCall(decode.caller);
  if (decode.deCall && callsMatch(decode.deCall, myCall)) return stripCall(decode.dxCall);
  return stripCall(decode.deCall || decode.dxCall || '');
}

/**
 * True when this decode is addressed to our callsign (JTAlert "calling you").
 * CQ messages are not directed at anyone. Our own transmissions are ignored.
 */
export function isCallingMe(decode, myCall) {
  if (!decode || !myCall) return false;
  if (decode.type === 'CQ') return false;
  if (!decode.dxCall || !decode.deCall) return false;
  if (callsMatch(decode.deCall, myCall)) return false;
  return callsMatch(decode.dxCall, myCall);
}

export function isRecentDecode(decode, now = Date.now(), maxAgeMs = WSJTX_REPLY_MAX_AGE_MS) {
  const ts = Number(decode?.timestamp);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  return now - ts <= maxAgeMs && ts - now < 5000;
}

/**
 * A decode can be answered when WSJT-X still has the fields needed to build
 * a Reply packet and the decode is recent enough that the QSO slot is live.
 */
export function canReplyToDecode(decode, now = Date.now()) {
  if (!decode || typeof decode !== 'object') return false;
  if (!decode.message || typeof decode.message !== 'string') return false;
  if (decode.offAir) return false;
  if (!isRecentDecode(decode, now)) return false;
  const mode = String(decode.mode || '').toUpperCase();
  if (mode && !['FT8', 'FT4', 'JT65', 'JT9', 'T10', 'FST4', 'Q65', 'MSK144'].includes(mode) && mode !== '~') {
    // Still allow unknown digital modes that speak the WSJT-X protocol.
  }
  return true;
}

/**
 * Payload for Rig Bridge POST /wsjtx/reply (and the Cloud Relay wsjtxReply command).
 * Field names match the WSJT-X REPLY packet.
 */
export function replyPayloadFromDecode(decode) {
  if (!decode?.message) return null;
  const time = Number.isFinite(Number(decode.timeMs)) ? Number(decode.timeMs) : 0;
  const snr = Number.isFinite(Number(decode.snr)) ? Number(decode.snr) : 0;
  const deltaTime = Number.isFinite(Number(decode.dt)) ? Number(decode.dt) : 0;
  const deltaFreq = Number.isFinite(Number(decode.freq)) ? Number(decode.freq) : 0;
  return {
    time,
    snr,
    deltaTime,
    deltaFreq,
    mode: decode.mode || '',
    message: String(decode.message),
    lowConfidence: !!decode.lowConfidence,
    modifiers: 0,
  };
}

/** Watchlist matcher input for a WSJT-X decode. */
export function decodeWatchlistSpot(decode, myCall) {
  const call = decodeStationCall(decode, myCall);
  if (!call) return null;
  return {
    call,
    freq: decode.dialFrequency || decode.freq,
    grid: decode.grid || '',
    band: decode.band || '',
  };
}
