/**
 * Shared Santa overlay helpers for the flat, azimuthal, and globe maps.
 * Visibility stays date-gated in santa.js (24–25 December UTC, or ?santa=).
 */
import { destinationPoint, formatPresents, getSantaState, resolveSantaClock } from './santa.js';

/**
 * Approved side view of Santa, the sleigh and nine reindeer, facing right.
 * The full PNG is the HiDPI source; the smaller copies keep the marker light
 * on ordinary screens. srcset lets the browser pick a crisp size.
 */
export const SANTA_MARKER_SRC = '/icons/santa-nine-320.png';
export const SANTA_MARKER_SRCSET =
  '/icons/santa-nine-80.png 80w, /icons/santa-nine-160.png 160w, /icons/santa-nine-320.png 320w, /icons/santa-nine-640.png 640w, /icons/santa-nine.png 2176w';
export const SANTA_MARKER_ART_WIDTH = 240;
export const SANTA_MARKER_ART_HEIGHT = 60;
/** Icon box includes padding so the drop-shadow and antlers are not clipped. */
export const SANTA_MARKER_ICON_SIZE = [256, 76];
export const SANTA_MARKER_ICON_ANCHOR = [128, 38];
/** Above the DE (20000), DX (19000) and Follow pulse (25000) markers. */
export const SANTA_MARKER_Z_INDEX = 26000;
/** Station-marker radius used when deciding whether DE/DX overlaps the sleigh team. */
export const SANTA_STATION_MARKER_RADIUS = 20;

/**
 * True when a station marker's screen point falls inside the Santa icon box,
 * including the station marker's own radius. Used to hide DE/DX while they
 * would otherwise sit on top of the sleigh team.
 */
export function santaMarkerOverlapsPoint(santaX, santaY, pointX, pointY, markerRadius = SANTA_STATION_MARKER_RADIUS) {
  if (![santaX, santaY, pointX, pointY, markerRadius].every(Number.isFinite)) return false;
  const halfW = SANTA_MARKER_ICON_SIZE[0] / 2 + markerRadius;
  const halfH = SANTA_MARKER_ICON_SIZE[1] / 2 + markerRadius;
  return Math.abs(pointX - santaX) <= halfW && Math.abs(pointY - santaY) <= halfH;
}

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
 * Screen heading in degrees (0 = up, clockwise) so the sleigh follows the
 * track on both Mercator and the azimuthal overlay, where geographic north
 * is not always screen-up.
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

/** True when the screen heading has a westward component, so the side-view team should face left. */
export function santaFacesWest(headingDeg) {
  return Math.sin((normalizeHeading(headingDeg) * Math.PI) / 180) < 0;
}

/**
 * Leaflet / overlay HTML: the upright sleigh-team image, flipped when needed
 * so Rudolph faces the direction of travel. The art faces right, so a
 * westerly heading mirrors it rather than rotating Santa upside down.
 */
export function santaMarkerHtml(headingDeg = 90) {
  const flip = santaFacesWest(headingDeg) ? 'scaleX(-1)' : 'none';
  return `<div class="santa-marker"><div class="santa-marker-art" style="transform:${flip}"><img src="${SANTA_MARKER_SRC}" srcset="${SANTA_MARKER_SRCSET}" sizes="${SANTA_MARKER_ART_WIDTH}px" width="${SANTA_MARKER_ART_WIDTH}" height="${SANTA_MARKER_ART_HEIGHT}" alt="" draggable="false" /></div></div>`;
}

export function santaMarkerIcon(L, headingDeg = 90) {
  return L.divIcon({
    className: 'santa-marker-icon',
    html: santaMarkerHtml(headingDeg),
    iconSize: SANTA_MARKER_ICON_SIZE,
    iconAnchor: SANTA_MARKER_ICON_ANCHOR,
    popupAnchor: [0, -SANTA_MARKER_ICON_ANCHOR[1]],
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
