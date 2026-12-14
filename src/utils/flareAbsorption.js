/**
 * NOAA D-RAP flare absorption, shared by the built-in estimator and the
 * P.533 / browser-WASM post-process so both engines close the same sunlit
 * bands. Below C-class (1e-6 W/m²) every function here returns "no flare".
 *
 * HAF (MHz) at the sub-solar point = 10·log10(flux W/m²) + 65
 * (C1 → 5, M1 → 15, X1 → 25), scaled by cos^0.75 of the solar zenith angle
 * at the path midpoint, and only while the midpoint is in daylight.
 */

export const FLARE_FLUX_MIN_WM2 = 1e-6;

const XRAY_CLASS_SCALE = { A: 1e-8, B: 1e-7, C: 1e-6, M: 1e-5, X: 1e-4 };

const toRad = (deg) => (deg * Math.PI) / 180;

export function solarDeclinationDeg(month) {
  if (!month || month < 1 || month > 12) return 0;
  return 23.44 * Math.sin(((month - 3.75) * 2 * Math.PI) / 12);
}

export function cosSolarZenith(midLat, midLon, hourUtc, month) {
  const localHour = (hourUtc + midLon / 15 + 24) % 24;
  const hourAngle = toRad((localHour - 12) * 15);
  const lat = toRad(midLat);
  const dec = toRad(solarDeclinationDeg(month));
  const cosZ = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle);
  return Math.max(0, cosZ);
}

/** N0NBH-style class ("M1.2", "X1") → 0.1–0.8 nm flux in W/m², or null. */
export function xrayClassToFluxWm2(cls) {
  const m = String(cls || '')
    .trim()
    .toUpperCase()
    .match(/^([ABCMX])(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const mag = parseFloat(m[2] || '1');
  if (!Number.isFinite(mag) || mag <= 0) return null;
  return XRAY_CLASS_SCALE[m[1]] * mag;
}

/**
 * Highest frequency (MHz) absorbed on this path at this hour, or 0 when the
 * flux is below C-class or the midpoint is in darkness.
 */
export function flareAffectedHafMhz(midLat, midLon, hourUtc, month, xrayFluxWm2) {
  const flux = Number(xrayFluxWm2);
  if (!(flux >= FLARE_FLUX_MIN_WM2)) return 0;
  const cosZ = cosSolarZenith(midLat, midLon, hourUtc, month);
  if (cosZ <= 0) return 0;
  const hafSubsolar = 10 * Math.log10(flux) + 65;
  return Math.max(0, hafSubsolar * Math.pow(cosZ, 0.75));
}

/** P.533 reliability after the flare floor. Unchanged when haf is 0. */
export function reliabilityAfterFlare(freqMhz, reliability, hafMhz) {
  if (hafMhz > 0 && Number(freqMhz) < hafMhz) return 0;
  return reliability;
}

/**
 * LUF after the same floor. A missing band-derived LUF becomes the HAF
 * itself; a number already above the HAF is left alone.
 */
export function lufAfterFlare(lufMhz, hafMhz) {
  if (!(hafMhz > 0)) return lufMhz;
  const haf = Math.round(hafMhz * 10) / 10;
  if (lufMhz == null || !Number.isFinite(Number(lufMhz))) return haf;
  return Math.max(Number(lufMhz), haf);
}

/**
 * Short-path great-circle midpoint. Same formula the propagation route uses
 * so a flare is judged at the same point as the heuristic LUF.
 */
export function greatCircleMidpoint(lat1, lon1, lat2, lon2) {
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const λ1 = (lon1 * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const Bx = Math.cos(φ2) * Math.cos(Δλ);
  const By = Math.cos(φ2) * Math.sin(Δλ);
  const φm = Math.atan2(Math.sin(φ1) + Math.sin(φ2), Math.sqrt((Math.cos(φ1) + Bx) ** 2 + By ** 2));
  const λm = λ1 + Math.atan2(By, Math.cos(φ1) + Bx);
  return {
    lat: (φm * 180) / Math.PI,
    lon: (((λm * 180) / Math.PI + 540) % 360) - 180,
  };
}
