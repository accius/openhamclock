/**
 * Shared Santa overlay helpers for the flat, azimuthal, and globe maps.
 * Visibility stays date-gated in santa.js (24–25 December UTC, or ?santa=).
 */
import { destinationPoint, formatPresents, getSantaState, resolveSantaClock } from './santa.js';

/** Display size of the side-view sleigh team, matching the 3D globe's ~110 px length. */
export const SANTA_MARKER_ART_WIDTH = 118;
export const SANTA_MARKER_ART_HEIGHT = 42;
/** Icon box includes a little padding so the drop-shadow is not clipped. */
export const SANTA_MARKER_ICON_SIZE = [126, 50];
export const SANTA_MARKER_ICON_ANCHOR = [63, 25];

function reindeerSvg(x, y, { far = false, rudolph = false } = {}) {
  const brown = far ? '#8a5e34' : '#b07a45';
  const dark = far ? '#4a3018' : '#5a381c';
  const snout = rudolph ? '#ff2020' : dark;
  const scale = far ? 0.84 : 1;
  return `<g transform="translate(${x} ${y}) scale(${scale})" opacity="${far ? 0.9 : 1}">
          ${rudolph ? '<circle cx="12.1" cy="-5.5" r="3.6" fill="#ff3030" opacity="0.4"/>' : ''}
          <ellipse cx="0" cy="0.2" rx="5.5" ry="2.45" fill="${brown}" stroke="#2a1a0c" stroke-width="0.4"/>
          <path d="M3.2,-1.0 C4.6,-3.2 5.4,-5.2 6.4,-6.6 L8.2,-6.0 C7.2,-4.4 6.4,-2.4 5.4,-0.4 Z" fill="${brown}" stroke="#2a1a0c" stroke-width="0.35"/>
          <ellipse cx="8.8" cy="-6.7" rx="2.55" ry="1.65" fill="${brown}" stroke="#2a1a0c" stroke-width="0.35"/>
          <ellipse cx="11.5" cy="-5.7" rx="1.55" ry="1.05" fill="${snout}"/>
          <path d="M7.7,-8.1 L6.4,-13.4 M7.7,-8.1 L9.6,-12.8 M6.4,-13.4 L5.0,-14.6 M6.4,-13.4 L7.2,-15.0 M9.6,-12.8 L11.0,-14.0 M9.6,-12.8 L9.2,-14.8" fill="none" stroke="${dark}" stroke-width="0.72" stroke-linecap="round"/>
          <path d="M-2.8,2.2 L-4.2,6.6 M-0.7,2.3 L-0.3,6.8 M1.5,2.2 L3.3,6.4 M3.3,2.0 L4.8,6.0" fill="none" stroke="${dark}" stroke-width="0.9" stroke-linecap="round"/>
          <circle cx="-5.4" cy="-0.3" r="0.9" fill="#f7f7f7"/>
        </g>`;
}

/**
 * Side-view Santa, sleigh and nine reindeer. Same palette as santaModel.js:
 * red sleigh, gold runners, Santa in the sleigh, sack of gifts, eight brown
 * reindeer in pairs and Rudolph in the lead with a glowing red nose.
 * Drawn facing east (right); callers flip it so Rudolph faces the direction of travel.
 */
export const SANTA_MARKER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${SANTA_MARKER_ART_WIDTH}" height="${SANTA_MARKER_ART_HEIGHT}" viewBox="0 0 146 52" aria-hidden="true" focusable="false">
          <path d="M42,29 C62,24 90,22 124,22.5" fill="none" stroke="#f2c14e" stroke-width="0.75" opacity="0.95"/>
          <path d="M42,31 C64,33 92,31 124,24.5" fill="none" stroke="#f2c14e" stroke-width="0.75" opacity="0.8"/>
          ${reindeerSvg(56, 18.2, { far: true })}
          ${reindeerSvg(70, 17.6, { far: true })}
          ${reindeerSvg(84, 17.6, { far: true })}
          ${reindeerSvg(98, 18.2, { far: true })}
          ${reindeerSvg(54, 30)}
          ${reindeerSvg(68, 30)}
          ${reindeerSvg(82, 30)}
          ${reindeerSvg(96, 30)}
          ${reindeerSvg(116, 24.5, { rudolph: true })}
          <path d="M5.5,38.2 H37 Q42,38.2 43.2,34.6" fill="none" stroke="#f6c94f" stroke-width="1.55" stroke-linecap="round"/>
          <path d="M8,35.6 V38.2 M19,35.6 V38.2 M31,35.6 V38.2" stroke="#e0b43a" stroke-width="1.15"/>
          <path d="M7.4,23.2 H35.2 Q40.4,23.2 41.8,18.6 Q42.6,16.0 39.6,16.2 L37.6,23 H35.2 V34.6 H9.2 Q6.4,34.6 6.4,31.6 V26 Q6.4,23.2 7.4,23.2 Z" fill="#e03030" stroke="#6e1212" stroke-width="0.55"/>
          <path d="M8.4,24.2 H35.6" stroke="#f6c94f" stroke-width="1.15"/>
          <path d="M7.6,33.6 H35.2" stroke="#f6c94f" stroke-width="0.85"/>
          <path d="M7.2,16.2 H13.2 V23.4 H7.2 Z" fill="#c42828" stroke="#6e1212" stroke-width="0.45"/>
          <ellipse cx="12.0" cy="21.2" rx="5.3" ry="4.5" fill="#8a6238" stroke="#4a3420" stroke-width="0.45"/>
          <rect x="8.2" y="15.4" width="3.2" height="3.2" rx="0.35" fill="#f6c94f" transform="rotate(-16 9.8 17)"/>
          <rect x="12.3" y="14.8" width="2.9" height="2.9" rx="0.3" fill="#f4f4f4" transform="rotate(14 13.7 16.2)"/>
          <rect x="10.5" y="13.5" width="2.7" height="2.7" rx="0.3" fill="#e03030" transform="rotate(-6 11.8 14.8)"/>
          <ellipse cx="24.6" cy="23.4" rx="5.3" ry="5.7" fill="#e03030" stroke="#6e1212" stroke-width="0.45"/>
          <rect x="19.6" y="24.2" width="10" height="1.55" rx="0.4" fill="#5a381c"/>
          <circle cx="24.8" cy="16.0" r="3.35" fill="#f1c9a5"/>
          <ellipse cx="26.0" cy="17.8" rx="2.9" ry="2.55" fill="#f7f7f7"/>
          <path d="M21.4,14.2 L24.6,6.4 L28.6,13.6 Z" fill="#e03030" stroke="#6e1212" stroke-width="0.4"/>
          <ellipse cx="24.8" cy="14.15" rx="3.7" ry="1.2" fill="#f7f7f7"/>
          <circle cx="28.7" cy="13.15" r="1.3" fill="#f7f7f7"/>
        </svg>`;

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
 * Leaflet divIcon HTML: the upright side-view sleigh team, flipped when
 * needed so Rudolph faces the direction of travel. A side-view drawing is
 * mirrored rather than rotated, otherwise Santa would fly upside down on a
 * westerly heading.
 */
export function santaMarkerHtml(headingDeg = 90) {
  const flip = santaFacesWest(headingDeg) ? 'scaleX(-1)' : 'none';
  return `<div class="santa-marker"><div class="santa-marker-art" style="transform:${flip}">${SANTA_MARKER_SVG}</div></div>`;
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
