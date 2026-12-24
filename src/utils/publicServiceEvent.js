/**
 * Public-service event mode (#1249).
 *
 * A marathon or similar event: a course imported from GPX or KML, aid
 * stations and checkpoints under their tactical names, a roster that maps
 * callsigns to tactical names, and snap-to-route so a tracker a short
 * distance off the course is drawn on it.
 *
 * Everything lives in this browser (localStorage key openhamclock_publicServiceEvent).
 * Parsing and snapping run on the client. Nothing is sent to the hosted
 * server except the same settings sync self-hosted installs already use,
 * and the stored JSON is capped so that sync payload stays small.
 * The mode is off until an operator turns it on.
 */

import { calculateDistance } from './geo.js';

export const STORAGE_KEY = 'openhamclock_publicServiceEvent';
export const EVENT_NAME = 'openhamclock-public-service';
export const LAYER_ID = 'public-service';

/** 200 ft — the GPS error Michael described in #1237 / #1249. */
export const DEFAULT_SNAP_M = 61;
export const MIN_SNAP_M = 15;
export const MAX_SNAP_M = 500;

export const MAX_TRACK_POINTS = 2000;
export const MAX_CHECKPOINTS = 200;
export const MAX_ROSTER = 200;
export const MAX_NAME_LEN = 40;
export const MAX_FILE_CHARS = 5_000_000;
/** Leave room for the rest of a settings-sync POST (1 MB body cap). */
export const MAX_STORED_CHARS = 180_000;
/** How far a named waypoint may sit from the line and still get a mile. */
const CHECKPOINT_ATTACH_M = 5000;
const MILE_M = 1609.344;
const M_PER_DEG = 111320;

export const DEFAULT_PUBLIC_SERVICE = Object.freeze({
  enabled: false,
  eventName: '',
  rosterOnly: false,
  snapEnabled: true,
  snapThresholdM: DEFAULT_SNAP_M,
  roster: [],
  course: null,
});

export class CourseParseError extends Error {
  constructor(code) {
    super(code);
    this.name = 'CourseParseError';
    this.code = code;
  }
}

const CALL_RE = /^[A-Z0-9]{1,6}(-[A-Z0-9]{1,2})?$/;

export function normalizeEventCall(raw) {
  const c = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!CALL_RE.test(c) || !/[A-Z]/.test(c) || !/[0-9]/.test(c)) return null;
  return c;
}

export function normalizeTacticalName(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, MAX_NAME_LEN);
}

function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

function haversineM(a, b) {
  return calculateDistance(a.lat, a.lon, b.lat, b.lon) * 1000;
}

function clampThreshold(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return DEFAULT_SNAP_M;
  return Math.min(MAX_SNAP_M, Math.max(MIN_SNAP_M, Math.round(v)));
}

function finitePoint(lat, lon) {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  if (Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
  return { lat: la, lon: lo };
}

/** Drop duplicates and points that jump an absurd distance (bad GPX samples). */
function cleanTrack(raw) {
  const out = [];
  for (const p of raw || []) {
    const pt = finitePoint(p?.lat, p?.lon);
    if (!pt) continue;
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.lat - pt.lat) < 1e-7 && Math.abs(prev.lon - pt.lon) < 1e-7) continue;
    if (prev && haversineM(prev, pt) > 500_000) continue;
    out.push(pt);
  }
  return out;
}

function withDistance(points) {
  let dist = 0;
  return points.map((p, i) => {
    if (i > 0) dist += haversineM(points[i - 1], p);
    return { lat: p.lat, lon: p.lon, distM: dist };
  });
}

/**
 * Keep endpoints and points spaced evenly along the course so a dense GPX
 * still fits the storage cap. distM values stay the original along-track
 * distances, so mile markers do not drift when the line is simplified.
 */
export function resampleTrack(points, maxPoints) {
  if (!Array.isArray(points) || points.length <= maxPoints) return points || [];
  const last = points.length - 1;
  const total = points[last].distM ?? 0;
  const out = [points[0]];
  for (let i = 1; i < maxPoints - 1; i++) {
    const target = (total * i) / (maxPoints - 1);
    let idx = 1;
    while (idx < last && (points[idx].distM ?? 0) < target) idx++;
    const p = points[idx];
    if (out[out.length - 1] !== p) out.push(p);
  }
  if (out[out.length - 1] !== points[last]) out.push(points[last]);
  return out;
}

function unwrapLongitudes(points) {
  const out = [];
  let prev = null;
  for (const p of points) {
    let lon = p.lon;
    if (prev != null) {
      while (lon - prev > 180) lon -= 360;
      while (lon - prev < -180) lon += 360;
    }
    out.push({ ...p, lon });
    prev = lon;
  }
  return out;
}

function wrapLon(lon) {
  let x = lon;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
}

function project(lat, lon, lat0) {
  const mLon = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  return { x: lon * mLon, y: lat * M_PER_DEG };
}

/**
 * Closest point on the course, in local meters. Returns null when the
 * station is farther than `thresholdM` from every segment.
 * `distM` is progress from the start; `progress` is 0..1.
 */
export function snapToCourse(lat, lon, course, thresholdM = DEFAULT_SNAP_M) {
  const points = course?.points;
  if (!Array.isArray(points) || points.length < 2) return null;
  const here = finitePoint(lat, lon);
  if (!here) return null;
  const limit = Number(thresholdM);
  const threshold = Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_SNAP_M;
  const unwrapped = unwrapLongitudes(points);
  const lat0 = unwrapped[0].lat;
  let stationLon = here.lon;
  const midLon = unwrapped[Math.floor(unwrapped.length / 2)].lon;
  while (stationLon - midLon > 180) stationLon -= 360;
  while (stationLon - midLon < -180) stationLon += 360;
  const sp = project(here.lat, stationLon, lat0);

  let best = null;
  for (let i = 0; i < unwrapped.length - 1; i++) {
    const a = unwrapped[i];
    const b = unwrapped[i + 1];
    const ap = project(a.lat, a.lon, lat0);
    const bp = project(b.lat, b.lon, lat0);
    const dx = bp.x - ap.x;
    const dy = bp.y - ap.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 0.01) continue;
    let t = ((sp.x - ap.x) * dx + (sp.y - ap.y) * dy) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const cx = ap.x + t * dx;
    const cy = ap.y + t * dy;
    const off = Math.hypot(sp.x - cx, sp.y - cy);
    if (!best || off < best.offRouteM) {
      const distM = (a.distM ?? 0) + t * ((b.distM ?? 0) - (a.distM ?? 0));
      best = {
        lat: a.lat + t * (b.lat - a.lat),
        lon: wrapLon(a.lon + t * (b.lon - a.lon)),
        distM,
        offRouteM: off,
      };
    }
  }
  if (!best || best.offRouteM > threshold) return null;
  const total = points[points.length - 1].distM || 0;
  return {
    lat: round6(best.lat),
    lon: round6(best.lon),
    distM: best.distM,
    offRouteM: best.offRouteM,
    progress: total > 0 ? Math.min(1, Math.max(0, best.distM / total)) : 0,
  };
}

export function pointAtDistance(points, distM) {
  if (!points?.length) return null;
  if (distM <= (points[0].distM ?? 0)) return points[0];
  for (let i = 1; i < points.length; i++) {
    const b = points[i];
    if ((b.distM ?? 0) >= distM) {
      const a = points[i - 1];
      const span = (b.distM ?? 0) - (a.distM ?? 0);
      const t = span > 0 ? (distM - (a.distM ?? 0)) / span : 0;
      return {
        lat: a.lat + t * (b.lat - a.lat),
        lon: wrapLon(a.lon + t * (b.lon - a.lon)),
        distM,
      };
    }
  }
  return points[points.length - 1];
}

/** Mile or kilometre ticks along the course, capped so a long file stays readable. */
export function courseTicks(course, units = 'imperial') {
  const points = course?.points;
  if (!points || points.length < 2) return [];
  const total = points[points.length - 1].distM || 0;
  const step = units === 'metric' ? 1000 : MILE_M;
  const count = Math.floor(total / step);
  if (count < 1) return [];
  const stride = Math.max(1, Math.ceil(count / 60));
  const ticks = [];
  for (let n = stride; n <= count; n += stride) {
    const dist = n * step;
    const p = pointAtDistance(points, dist);
    if (!p) continue;
    ticks.push({ lat: p.lat, lon: p.lon, distM: dist, label: String(n) });
  }
  return ticks;
}

/** Split a track where it crosses the antimeridian so a globe line does not chord the planet. */
export function courseRuns(points) {
  const runs = [];
  let run = [];
  let prev = null;
  for (const p of points || []) {
    if (prev && Math.abs(p.lon - prev.lon) > 180) {
      if (run.length >= 2) runs.push(run);
      run = [];
    }
    run.push(p);
    prev = p;
  }
  if (run.length >= 2) runs.push(run);
  return runs;
}

export function formatProgress(distM, totalM, units) {
  if (!Number.isFinite(distM)) return '';
  const metric = units === 'metric';
  const along = metric ? distM / 1000 : distM / MILE_M;
  const digits = along < 10 ? 2 : 1;
  const text = `${along.toFixed(digits)} ${metric ? 'km' : 'mi'}`;
  if (!Number.isFinite(totalM) || totalM <= 0) return text;
  return `${text} · ${Math.round((distM / totalM) * 100)}%`;
}

export function formatOffset(meters, units) {
  if (!Number.isFinite(meters)) return '';
  if (units === 'metric') return `${Math.round(meters)} m`;
  return `${Math.round(meters * 3.28084)} ft`;
}

function els(root, name) {
  if (!root) return [];
  if (typeof root.getElementsByTagNameNS === 'function') {
    const namespaced = root.getElementsByTagNameNS('*', name);
    if (namespaced && namespaced.length) return [...namespaced];
  }
  if (typeof root.getElementsByTagName === 'function') return [...root.getElementsByTagName(name)];
  return [];
}

function textOf(el, name) {
  const kids = els(el, name);
  const t = kids[0]?.textContent;
  return t ? t.trim() : '';
}

function parseCoordPairs(text) {
  const pts = [];
  for (const tok of String(text || '')
    .trim()
    .split(/\s+/)) {
    if (!tok) continue;
    const parts = tok.split(',');
    const pt = finitePoint(parts[1], parts[0]);
    if (pt) pts.push(pt);
  }
  return pts;
}

function parseGxCoords(trackEl) {
  const pts = [];
  for (const el of els(trackEl, 'coord')) {
    const parts = String(el.textContent || '')
      .trim()
      .split(/\s+/);
    const pt = finitePoint(parts[1], parts[0]);
    if (pt) pts.push(pt);
  }
  return pts;
}

function longestPath(candidates) {
  let best = null;
  let bestLen = -1;
  for (const c of candidates) {
    const pts = cleanTrack(c.points);
    if (pts.length < 2) continue;
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += haversineM(pts[i - 1], pts[i]);
    if (len > bestLen) {
      bestLen = len;
      best = { name: c.name, points: pts };
    }
  }
  return best;
}

function buildCourse({ name, sourceName, points, checkpoints }) {
  const measured = withDistance(points);
  const sampled = resampleTrack(measured, MAX_TRACK_POINTS).map((p) => ({
    lat: round6(p.lat),
    lon: round6(p.lon),
    distM: Math.round(p.distM),
  }));
  const draft = { points: sampled };
  const seen = new Set();
  const checks = [];
  for (const c of checkpoints) {
    const nameClean = normalizeTacticalName(c.name);
    const pt = finitePoint(c.lat, c.lon);
    if (!nameClean || !pt) continue;
    const key = `${nameClean}|${round6(pt.lat)}|${round6(pt.lon)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const attached = sampled.length >= 2 ? snapToCourse(pt.lat, pt.lon, draft, CHECKPOINT_ATTACH_M) : null;
    checks.push({
      id: `cp-${checks.length + 1}`,
      name: nameClean,
      lat: round6(pt.lat),
      lon: round6(pt.lon),
      distM: attached ? Math.round(attached.distM) : null,
    });
    if (checks.length >= MAX_CHECKPOINTS) break;
  }
  const fileTitle = String(sourceName || '')
    .replace(/\.(gpx|kml|xml)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  return {
    name: normalizeTacticalName(name) || normalizeTacticalName(fileTitle) || 'Course',
    sourceName: String(sourceName || '').slice(0, 120),
    importedAt: new Date().toISOString(),
    totalM: sampled.length ? sampled[sampled.length - 1].distM : 0,
    points: sampled,
    checkpoints: checks,
  };
}

function parseGpx(doc, filename) {
  const tracks = [];
  for (const trk of els(doc, 'trk')) {
    const pts = [];
    for (const pt of els(trk, 'trkpt')) pts.push(finitePoint(pt.getAttribute('lat'), pt.getAttribute('lon')));
    tracks.push({ name: textOf(trk, 'name'), points: pts.filter(Boolean) });
  }
  for (const rte of els(doc, 'rte')) {
    const pts = [];
    for (const pt of els(rte, 'rtept')) pts.push(finitePoint(pt.getAttribute('lat'), pt.getAttribute('lon')));
    tracks.push({ name: textOf(rte, 'name'), points: pts.filter(Boolean) });
  }
  const checks = [];
  for (const wpt of els(doc, 'wpt')) {
    checks.push({
      name: textOf(wpt, 'name'),
      lat: wpt.getAttribute('lat'),
      lon: wpt.getAttribute('lon'),
    });
  }
  for (const rte of els(doc, 'rte')) {
    for (const pt of els(rte, 'rtept')) {
      const name = textOf(pt, 'name');
      if (!name) continue;
      checks.push({ name, lat: pt.getAttribute('lat'), lon: pt.getAttribute('lon') });
    }
  }
  const best = longestPath(tracks);
  // Waypoints alone still describe the course: connect them in file order.
  const fallback = !best ? cleanTrack(checks.map((c) => finitePoint(c.lat, c.lon)).filter(Boolean)) : null;
  if (!best && (!fallback || fallback.length < 2) && !checks.some((c) => normalizeTacticalName(c.name))) {
    throw new CourseParseError('no-route');
  }
  return buildCourse({
    name: best?.name || textOf(doc.documentElement, 'name'),
    sourceName: filename,
    points: best?.points || fallback || [],
    checkpoints: checks,
  });
}

function parseKml(doc, filename) {
  const tracks = [];
  const checks = [];
  for (const pm of els(doc, 'Placemark')) {
    const name = textOf(pm, 'name');
    for (const line of els(pm, 'LineString')) {
      for (const coords of els(line, 'coordinates')) {
        tracks.push({ name, points: parseCoordPairs(coords.textContent) });
      }
    }
    for (const track of [...els(pm, 'Track'), ...els(pm, 'track')]) {
      const pts = parseGxCoords(track);
      if (pts.length) tracks.push({ name, points: pts });
    }
    for (const point of els(pm, 'Point')) {
      for (const coords of els(point, 'coordinates')) {
        const [pt] = parseCoordPairs(coords.textContent);
        if (pt && name) checks.push({ name, ...pt });
      }
    }
  }
  const best = longestPath(tracks);
  const fallback = !best ? cleanTrack(checks) : null;
  if (!best && (!fallback || fallback.length < 2) && checks.length === 0) throw new CourseParseError('no-route');
  return buildCourse({
    name: best?.name,
    sourceName: filename,
    points: best?.points || fallback || [],
    checkpoints: checks,
  });
}

/**
 * Parse a GPX or KML document. Throws CourseParseError with code
 * `too-large`, `not-course`, or `no-route`.
 */
export function parseCourseText(text, filename = '') {
  const raw = String(text ?? '');
  if (!raw.trim()) throw new CourseParseError('empty');
  if (raw.length > MAX_FILE_CHARS) throw new CourseParseError('too-large');
  if (typeof DOMParser === 'undefined') throw new CourseParseError('not-course');
  let doc;
  try {
    doc = new DOMParser().parseFromString(raw, 'text/xml');
  } catch {
    throw new CourseParseError('not-course');
  }
  if (!doc?.documentElement || els(doc, 'parsererror').length) throw new CourseParseError('not-course');
  const root = (doc.documentElement.localName || doc.documentElement.tagName || '').toLowerCase();
  if (root === 'gpx') return parseGpx(doc, filename);
  if (root === 'kml') return parseKml(doc, filename);
  throw new CourseParseError('not-course');
}

function sanitizeCourse(course) {
  if (!course || typeof course !== 'object') return null;
  const points = [];
  for (const p of Array.isArray(course.points) ? course.points : []) {
    const pt = finitePoint(p?.lat, p?.lon);
    if (!pt) continue;
    const distM = Number(p.distM);
    points.push({
      lat: round6(pt.lat),
      lon: round6(pt.lon),
      distM: Number.isFinite(distM) && distM >= 0 ? Math.round(distM) : 0,
    });
    if (points.length >= MAX_TRACK_POINTS) break;
  }
  const checkpoints = [];
  for (const c of Array.isArray(course.checkpoints) ? course.checkpoints : []) {
    const name = normalizeTacticalName(c?.name);
    const pt = finitePoint(c?.lat, c?.lon);
    if (!name || !pt) continue;
    const distM = Number(c.distM);
    checkpoints.push({
      id: String(c.id || `cp-${checkpoints.length + 1}`).slice(0, 24),
      name,
      lat: round6(pt.lat),
      lon: round6(pt.lon),
      distM: Number.isFinite(distM) && distM >= 0 ? Math.round(distM) : null,
    });
    if (checkpoints.length >= MAX_CHECKPOINTS) break;
  }
  if (points.length < 2 && checkpoints.length === 0) return null;
  const total = points.length ? points[points.length - 1].distM : 0;
  return {
    name: normalizeTacticalName(course.name) || 'Course',
    sourceName: String(course.sourceName || '').slice(0, 120),
    importedAt: String(course.importedAt || '').slice(0, 40),
    totalM: Number.isFinite(Number(course.totalM)) ? Math.round(Number(course.totalM)) : total,
    points,
    checkpoints,
  };
}

function sanitizeRoster(roster) {
  const out = [];
  const seen = new Set();
  for (const entry of Array.isArray(roster) ? roster : []) {
    const call = normalizeEventCall(entry?.call ?? entry);
    if (!call || seen.has(call)) continue;
    seen.add(call);
    const name = normalizeTacticalName(entry?.name);
    out.push(name ? { call, name } : { call, name: '' });
    if (out.length >= MAX_ROSTER) break;
  }
  return out;
}

export function sanitizePublicService(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: src.enabled === true,
    eventName: normalizeTacticalName(src.eventName),
    rosterOnly: src.rosterOnly === true,
    snapEnabled: src.snapEnabled !== false,
    snapThresholdM: clampThreshold(src.snapThresholdM),
    roster: sanitizeRoster(src.roster),
    course: sanitizeCourse(src.course),
  };
}

let cache = null;

export function readPublicService() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return sanitizePublicService(DEFAULT_PUBLIC_SERVICE);
    return sanitizePublicService(JSON.parse(raw));
  } catch {
    return sanitizePublicService(DEFAULT_PUBLIC_SERVICE);
  }
}

export function getPublicServiceState() {
  if (!cache) cache = readPublicService();
  return cache;
}

function announce(state) {
  try {
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: state }));
  } catch {}
}

export function subscribePublicService(listener) {
  const onEvent = (e) => listener(e?.detail || getPublicServiceState());
  window.addEventListener(EVENT_NAME, onEvent);
  return () => window.removeEventListener(EVENT_NAME, onEvent);
}

/** Turn the map layer on or off so the course follows the event switch. */
export function setCourseLayerEnabled(enabled) {
  try {
    const settings = JSON.parse(localStorage.getItem('openhamclock_mapSettings') || '{}');
    const base = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
    const layers = { ...(base.layers || {}) };
    layers[LAYER_ID] = { ...(layers[LAYER_ID] || {}), enabled: !!enabled, opacity: layers[LAYER_ID]?.opacity ?? 0.95 };
    localStorage.setItem('openhamclock_mapSettings', JSON.stringify({ ...base, layers }));
  } catch {}
  try {
    window.hamclockLayerControls?.toggleLayer?.(LAYER_ID, !!enabled);
  } catch {}
}

function fitStorage(state) {
  let next = state;
  let json = JSON.stringify(next);
  let guard = 0;
  while (json.length > MAX_STORED_CHARS && next.course?.points?.length > 8 && guard < 8) {
    const n = Math.max(8, Math.floor(next.course.points.length / 2));
    next = { ...next, course: { ...next.course, points: resampleTrack(next.course.points, n) } };
    json = JSON.stringify(next);
    guard++;
  }
  return { next, json };
}

export function savePublicService(partial, { syncLayer = false } = {}) {
  const next = sanitizePublicService({ ...getPublicServiceState(), ...partial });
  const fitted = fitStorage(next);
  cache = fitted.next;
  try {
    localStorage.setItem(STORAGE_KEY, fitted.json);
  } catch {
    // Quota: keep the switch and the roster, drop the geometry.
    const slim = { ...fitted.next, course: null };
    cache = slim;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
    } catch {}
  }
  announce(cache);
  if (syncLayer) setCourseLayerEnabled(cache.enabled && !!cache.course);
  return cache;
}

export function setPublicServiceEnabled(enabled) {
  return savePublicService({ enabled: !!enabled }, { syncLayer: true });
}

export function importCourseText(text, filename = '') {
  const course = parseCourseText(text, filename);
  return savePublicService({ course, enabled: true }, { syncLayer: true });
}

export function clearCourse() {
  return savePublicService({ course: null }, { syncLayer: true });
}

/**
 * Roster entry for a station. A callsign without an SSID matches every
 * SSID of that station; an entry with an SSID matches only that full address.
 */
export function rosterEntryFor(station, roster) {
  const ssid = String(station?.ssid || '')
    .trim()
    .toUpperCase();
  const call = String(station?.call || '')
    .trim()
    .toUpperCase();
  const full = ssid || call;
  const base = full.split('-')[0];
  for (const entry of roster || []) {
    const want = entry?.call;
    if (!want) continue;
    if (want === full || want === call || want === ssid) return entry;
    if (!want.includes('-') && want === base) return entry;
  }
  return null;
}

export function stationMatchesRoster(station, roster) {
  return !!rosterEntryFor(station, roster);
}

/**
 * Stations as the map should draw them while event mode is on.
 * Off: the list is returned unchanged.
 * Roster-only: stations that are not on the roster are dropped.
 * Snap: a station within the threshold is copied onto the course. The
 * original GPS fix stays on `rawLat` / `rawLon`. APRS `course` (the bearing)
 * is left alone.
 */
export function presentAprsStations(stations, state = getPublicServiceState()) {
  if (!state?.enabled || !Array.isArray(stations)) return Array.isArray(stations) ? stations : [];
  let list = stations;
  if (state.rosterOnly) list = list.filter((s) => stationMatchesRoster(s, state.roster));
  const canSnap = state.snapEnabled !== false && state.course?.points?.length >= 2;
  return list.map((s) => {
    const entry = rosterEntryFor(s, state.roster);
    const tactical = entry?.name || '';
    const snap = canSnap ? snapToCourse(s?.lat, s?.lon, state.course, state.snapThresholdM) : null;
    if (!tactical && !snap) return s;
    const next = { ...s };
    if (tactical) {
      next.tacticalName = tactical;
      next.mapLabel = tactical;
    }
    if (snap) {
      next.rawLat = s.lat;
      next.rawLon = s.lon;
      next.lat = snap.lat;
      next.lon = snap.lon;
      next.courseSnap = { ...snap, totalM: state.course.totalM || 0 };
    }
    return next;
  });
}

/** Resolved theme colour for canvas, Leaflet and WebGL. Empty when CSS is absent. */
export function themeColor(varName) {
  if (typeof document === 'undefined' || !document.documentElement) return '';
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  } catch {
    return '';
  }
}

/** Test hook — drop the in-memory copy so the next read hits localStorage. */
export function resetPublicServiceCache() {
  cache = null;
}
