// Mirror of the signal-margin / status helpers in
// server/utils/propagationPhysics.js, kept pure + ESM so the browser engine
// (src/services/p533/engineBrowser.js) can apply the same post-processing
// the REST endpoint does. Server-side and browser-side results have to line
// up cell-for-cell — the unit tests in propagationAdjust.test.js pin both
// engines to the same golden values. If you touch one file, touch both.

// Amateur-radio Path.SNRr (dB) in the fixed Path.BW=3000 reference bandwidth.
// Converted from VOACAP Online / amateur dB-Hz thresholds:
//   SNRr ≈ dB-Hz − 10·log10(3000) ≈ dB-Hz − 34.8
// SSB 38 → +3, CW 24 → −11, FT8 15 → −20, and the rest of the mode table
// aligned the same way so the UI margin badge stays consistent with Path.SNRr.
export const MODE_REQUIRED_SNR_DB = {
  SSB: 3,
  AM: 14, // 49 dB-Hz
  CW: -11,
  RTTY: -5, // ~30 dB-Hz
  PSK31: -8, // ~27 dB-Hz
  FT8: -20,
  FT4: -17, // ~18 dB-Hz
  // FT2 trades sensitivity for speed: decode threshold is -12/-13 dB vs
  // FT4's -17.5 and FT8's -21 (ft2.it technical document) — the LEAST
  // sensitive of the FTx modes despite being the fastest.
  FT2: -13,
  WSPR: -32, // 3 dB-Hz
  JS8: -23, // ~12 dB-Hz
  OLIVIA: -17,
  JT65: -26, // ~9 dB-Hz
};

// Path.SNRr the P.533 engines use for SSB, in dB within the fixed
// Path.BW=3000 reference bandwidth (see buildInputConfig / the REST
// service's generateInputFile).
export const P533_REF_SNR_DB = MODE_REQUIRED_SNR_DB.SSB;

// Mode advantage (dB) over SSB, derived from the calibrated Path.SNRr table
// so the VOACAP header badge (+14 dB CW, +23 dB FT8, …) matches the engine.
export const MODE_ADVANTAGE_DB = Object.fromEntries(
  Object.entries(MODE_REQUIRED_SNR_DB).map(([mode, snr]) => [mode, P533_REF_SNR_DB - snr]),
);

export const ANTENNA_PROFILES = {
  isotropic: { name: 'Isotropic', gain: 0, directional: false },
  dipole: { name: 'Dipole', gain: 2.15, directional: false },
  'vert-qw': { name: 'Vertical 1/4λ', gain: 1.5, directional: false },
  'vert-5/8': { name: 'Vertical 5/8λ', gain: 3.2, directional: false },
  invv: { name: 'Inverted V', gain: 1.8, directional: false },
  ocfd: { name: 'OCFD / Windom', gain: 2.5, directional: false },
  efhw: { name: 'EFHW', gain: 2.0, directional: false },
  g5rv: { name: 'G5RV', gain: 2.0, directional: false },
  yagi2: { name: 'Yagi 2-el', gain: 5.5, directional: true, beamwidth: 70, frontToBack: 18 },
  yagi3: { name: 'Yagi 3-el', gain: 8.0, directional: true, beamwidth: 60, frontToBack: 20 },
  yagi5: { name: 'Yagi 5-el', gain: 10.5, directional: true, beamwidth: 50, frontToBack: 22 },
  hexbeam: { name: 'Hex Beam', gain: 5.0, directional: true, beamwidth: 80, frontToBack: 12 },
  cobweb: { name: 'Cobweb', gain: 4.0, directional: true, beamwidth: 80, frontToBack: 12 },
  loop: { name: 'Magnetic Loop', gain: -1.0, directional: false },
  longwire: { name: 'Long Wire / Random', gain: 0.5, directional: false },
};

export function calculateSignalMargin(mode, powerWatts, antGain) {
  const modeAdv = MODE_ADVANTAGE_DB[mode] || 0;
  const power = Math.max(0.01, powerWatts || 100);
  const powerOffset = 10 * Math.log10(power / 100);
  return modeAdv + powerOffset + (antGain || 0);
}

// Mode-only advantage (dB) over SSB. Still used by calculateSignalMargin for
// the heuristic engine and the UI margin badge, and by the server as a
// post-hoc fallback when a legacy iturhfprop-service ignores requiredSNR.
export function modeAdvantageDb(mode) {
  return MODE_ADVANTAGE_DB[mode] || 0;
}

// Required SNR for a mode, passed into the P.533 input so digital-mode
// decode thresholds are part of the engine run itself. A post-hoc dB bump
// on BCR can never reopen a band the engine scored 0% for SSB, which is
// why FT8 coverage looked drastically restricted (#W3AAX report). SSB maps
// to the reference value.
export function modeRequiredSNR(mode) {
  return MODE_REQUIRED_SNR_DB[mode] ?? P533_REF_SNR_DB;
}

export function adjustReliability(baseRel, signalMarginDb) {
  if (!signalMarginDb || baseRel <= 0) return baseRel;
  let rel = baseRel;
  const factor = signalMarginDb / 15;
  if (factor > 0) {
    const headroom = 99 - rel;
    rel += headroom * (1 - Math.exp(-factor * 1.2));
  } else {
    rel -= rel * (1 - Math.exp(factor * 1.2));
  }
  return Math.max(0, Math.min(99, Math.round(rel)));
}

export function calculateSNR(reliability) {
  if (reliability >= 80) return '+20dB';
  if (reliability >= 60) return '+10dB';
  if (reliability >= 40) return '0dB';
  if (reliability >= 20) return '-10dB';
  return '-20dB';
}

export function getStatus(reliability) {
  if (reliability >= 70) return 'EXCELLENT';
  if (reliability >= 50) return 'GOOD';
  if (reliability >= 30) return 'FAIR';
  if (reliability >= 15) return 'POOR';
  return 'CLOSED';
}
