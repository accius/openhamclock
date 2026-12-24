/**
 * HF take-off / elevation angle from path geometry (ITU-R P.533 §5.1 style).
 *
 * Used for the DE→DX readout when P.533 RPT_ELE is unavailable, and for the
 * world take-off-angle map (one geometric elevation per grid cell).
 *
 *   Δ = arctan( cot(d / 2 R0) − (R0 / (R0 + hr)) / sin(d / 2 R0) )
 *
 * d  hop length (km), hr virtual reflection height (km), R0 Earth radius.
 */

export const EARTH_RADIUS_KM = 6371;

/** Typical virtual heights: E-layer ~110 km, F2 ~300 km. Higher bands favour F2. */
export function virtualHeightKm(freqMhz) {
  const f = Number(freqMhz);
  if (!Number.isFinite(f) || f <= 0) return 300;
  if (f < 5) return 110;
  if (f < 10) return 250;
  return 300;
}

/** Minimum hops so each hop stays within a long-but-physical F2 hop. */
export function hopCount(distanceKm, freqMhz) {
  const d = Math.max(1, Number(distanceKm) || 1);
  const maxHop = Number(freqMhz) < 5 ? 2000 : 4000;
  return Math.max(1, Math.ceil(d / maxHop));
}

/**
 * Elevation / take-off angle in degrees for one hop of length `hopKm`.
 * Clamped to 0–90°.
 */
export function elevationDegForHop(hopKm, heightKm = 300) {
  const R0 = EARTH_RADIUS_KM;
  const hr = Math.max(50, Number(heightKm) || 300);
  const d = Math.max(1, Number(hopKm) || 1);
  const half = d / (2 * R0); // radians of half-hop Earth angle
  if (half <= 0 || half >= Math.PI / 2) return 0;
  const cot = Math.cos(half) / Math.sin(half);
  const csc = 1 / Math.sin(half);
  const arg = cot - (R0 / (R0 + hr)) * csc;
  const deg = (Math.atan(arg) * 180) / Math.PI;
  if (!Number.isFinite(deg)) return 0;
  return Math.max(0, Math.min(90, deg));
}

/** Take-off angle from DE to a point `distanceKm` away at `freqMhz`. */
export function takeoffAngleDeg(distanceKm, freqMhz) {
  const hops = hopCount(distanceKm, freqMhz);
  const hopKm = Math.max(1, Number(distanceKm) || 1) / hops;
  return elevationDegForHop(hopKm, virtualHeightKm(freqMhz));
}

/** Convert ITURHFProp RPT_ELE (radians) to degrees. */
export function elevationRadToDeg(rad) {
  const n = Number(rad);
  if (!Number.isFinite(n)) return null;
  // Some reports already emit degrees (values > ~1.6).
  if (Math.abs(n) > 1.7) return Math.max(0, Math.min(90, n));
  return Math.max(0, Math.min(90, (n * 180) / Math.PI));
}

/** Colour ramp for the TOA map: low angles cyan, high angles amber. */
export function takeoffColor(deg) {
  const t = Math.max(0, Math.min(1, (Number(deg) || 0) / 40));
  const r = Math.round(40 + t * 200);
  const g = Math.round(180 - t * 40);
  const b = Math.round(220 - t * 160);
  const a = 0.35 + t * 0.35;
  return { r, g, b, a, css: `rgba(${r},${g},${b},${a})` };
}
