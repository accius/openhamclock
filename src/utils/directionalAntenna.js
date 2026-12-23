/**
 * Directional antenna helpers for VOACAP / P.533.
 *
 * Profiles stay gain-only for omnidirectional antennas. Directional types
 * (Yagi, hexbeam, cobweb) apply a cosine-power azimuth pattern around the
 * chosen heading. Heading `auto` (default) points at the DX target on a
 * DE→DX prediction, which matches the previous TX2RX isotropic-gain
 * behaviour for those profiles when the beam is on the path.
 */

export const DIRECTIONAL_KEYS = new Set(['yagi2', 'yagi3', 'yagi5', 'hexbeam', 'cobweb']);

export function isDirectionalAntenna(key) {
  return DIRECTIONAL_KEYS.has(String(key || ''));
}

export function normalizeHeading(heading) {
  if (heading == null || heading === '' || heading === 'auto') return 'auto';
  const n = Number(heading);
  if (!Number.isFinite(n)) return 'auto';
  return ((n % 360) + 360) % 360;
}

function offAxisDeg(heading, bearing) {
  let d = Math.abs(normalizeHeading(heading) - (((Number(bearing) % 360) + 360) % 360));
  if (d > 180) d = 360 - d;
  return d;
}

/**
 * Gain in dBi toward `bearingDeg`. Omnidirectional profiles ignore heading.
 * Directional profiles use a raised-cosine pattern with a front-to-back floor.
 */
export function gainTowardBearing(profile, heading, bearingDeg) {
  const peak = Number(profile?.gain) || 0;
  if (!profile?.directional) return peak;
  const h = normalizeHeading(heading);
  if (h === 'auto') return peak;
  if (!Number.isFinite(Number(bearingDeg))) return peak;
  const off = offAxisDeg(h, bearingDeg);
  const bw = Math.max(20, Number(profile.beamwidth) || 60);
  const ftb = Math.max(6, Number(profile.frontToBack) || 18);
  // Raised cosine: 0 dB off-peak at half the beamwidth, floor at F/B.
  const x = Math.min(1, off / (bw / 2 + 90));
  const patternDb = 10 * Math.log10(Math.max(10 ** (-ftb / 10), ((1 + Math.cos(Math.PI * x)) / 2) ** 1.4));
  return peak + patternDb;
}

export function enrichAntennaProfile(key, profile) {
  const directional = isDirectionalAntenna(key);
  const beamwidth = key === 'yagi5' ? 50 : key === 'yagi3' ? 60 : key === 'yagi2' ? 70 : directional ? 80 : 360;
  const frontToBack = key?.startsWith('yagi') ? 20 : directional ? 12 : 0;
  return {
    ...profile,
    directional,
    beamwidth,
    frontToBack,
  };
}
