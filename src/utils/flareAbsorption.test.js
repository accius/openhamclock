import { describe, expect, it } from 'vitest';
import { flareAffectedHafMhz, lufAfterFlare, reliabilityAfterFlare, xrayClassToFluxWm2 } from './flareAbsorption.js';

describe('flareAbsorption — shared D-RAP floor (issue #1283)', () => {
  const noon = { lat: 0, lon: 0, hour: 12 };

  it('matches the D-RAP table at the sub-solar point and ignores sub-C flux', () => {
    expect(xrayClassToFluxWm2('M1')).toBeCloseTo(1e-5, 12);
    expect(flareAffectedHafMhz(noon.lat, noon.lon, noon.hour, 0, 1e-5)).toBeCloseTo(15, 5);
    expect(flareAffectedHafMhz(noon.lat, noon.lon, noon.hour, 0, 1e-4)).toBeCloseTo(25, 5);
    expect(flareAffectedHafMhz(noon.lat, noon.lon, noon.hour, 0, 1e-7)).toBe(0);
    expect(flareAffectedHafMhz(noon.lat, noon.lon, 0, 0, 1e-4)).toBe(0);
    expect(flareAffectedHafMhz(60, 0, 12, 0, 1e-5)).toBeCloseTo(15 * Math.pow(0.5, 0.75), 5);
  });

  it('zeros a P.533 reliability below the HAF and leaves the band above it', () => {
    const haf = flareAffectedHafMhz(0, 0, 12, 0, 1e-5);
    expect(reliabilityAfterFlare(7.1, 80, haf)).toBe(0);
    expect(reliabilityAfterFlare(21.1, 80, haf)).toBe(80);
    expect(reliabilityAfterFlare(7.1, 80, 0)).toBe(80);
  });

  it('floors a band-derived LUF with the HAF and keeps a higher LUF', () => {
    expect(lufAfterFlare(1.8, 15)).toBe(15);
    expect(lufAfterFlare(18, 15)).toBe(18);
    expect(lufAfterFlare(null, 15.04)).toBe(15);
    expect(lufAfterFlare(3.5, 0)).toBe(3.5);
  });
});
