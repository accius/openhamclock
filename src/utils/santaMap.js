/**
 * Shared Santa overlay helpers for the flat, azimuthal, and globe maps.
 * Visibility stays date-gated in santa.js (24–25 December UTC, or ?santa=).
 */
import { destinationPoint, formatPresents, getSantaState, resolveSantaClock } from './santa.js';

/**
 * Pre-rendered side/three-quarter view of the sleigh team. The PNG is a lit
 * Three.js render of Santa, the sleigh and nine reindeer — same palette and
 * layout as santaModel.js — so every world copy can reuse one cached image.
 */
export const SANTA_MARKER_SRC = '/icons/santa-sleigh.png';
export const SANTA_MARKER_ART_WIDTH = 172;
export const SANTA_MARKER_ART_HEIGHT = 38;
/** Icon box includes a little padding so the drop-shadow is not clipped. */
export const SANTA_MARKER_ICON_SIZE = [180, 46];
export const SANTA_MARKER_ICON_ANCHOR = [90, 23];

function normalizeHeading(headingDeg) {
  if (!Number.isFinite(headingDeg)) return 90;
  return ((headingDeg % 360) + 360) % 360;
}

function wrapLonNear(lon, originLon) {
  let wrapped = lon;
  while (wrapped - originLon > 180) wrapped -= 360;
  while (originLon - wrapped > 180) wrapped += 360;
  return wrapped;
}

/**
 * Screen heading in degrees (0 = up, clockwise) so the sleigh nose follows
 * the track on both Mercator and the azimuthal overlay, where geographic
 * north is not always screen-up.
 */
export function santaScreenHeading(map, lat, lon, headingDeg) {
  const heading = normalizeHeading(headingDeg);
  if (!map || typeof map.latLngToLayerPoint !== 'function') return heading;
  const geoLon = wrapLonNear(lon, 0);
  const ahead = destinationPoint({ lat, lon: geoLon }, heading, 0.8);
  const aheadLon = wrapLonNear(ahead.lon, lon);
  const from = map.latLngToLayerPoint([lat, lon]);
  const to = map.latLngToLayerPoint([ahead.lat, aheadLon]);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return heading;
  return (Math.atan2(dx, -dy) * 180) / Math.PI;
}

/** True when the screen heading has a westward component, so the side-view sleigh should face left. */
export function santaFacesWest(headingDeg) {
  return Math.sin((normalizeHeading(headingDeg) * Math.PI) / 180) < 0;
}

/**
 * Leaflet divIcon HTML: the upright sleigh-team image, flipped when needed
 * so Rudolph faces the direction of travel. A side-view drawing is mirrored
 * rather than rotated, otherwise Santa would fly upside down on a westerly
 * heading.
 */
export function santaMarkerHtml(headingDeg = 90) {
  const flip = santaFacesWest(headingDeg) ? 'scaleX(-1)' : 'none';
  return `<div class="santa-marker"><div class="santa-marker-art" style="transform:${flip}"><img src="${SANTA_MARKER_SRC}" width="${SANTA_MARKER_ART_WIDTH}" height="${SANTA_MARKER_ART_HEIGHT}" alt="" draggable="false" /></div></div>`;
}

export function santaMarkerIcon(L, headingDeg = 90) {
  return L.divIcon({
    className: 'santa-marker-icon',
    html: santaMarkerHtml(headingDeg),
    iconSize: SANTA_MARKER_ICON_SIZE,
    iconAnchor: SANTA_MARKER_ICON_ANCHOR,
    popupAnchor: [0, -22],
  });
}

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
