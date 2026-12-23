import { describe, expect, it } from 'vitest';
import {
  enrichAntennaProfile,
  gainTowardBearing,
  isDirectionalAntenna,
  normalizeHeading,
} from './directionalAntenna.js';

describe('directionalAntenna', () => {
  it('treats yagis as directional and dipoles as omni', () => {
    expect(isDirectionalAntenna('yagi5')).toBe(true);
    expect(isDirectionalAntenna('dipole')).toBe(false);
  });

  it('normalizes heading and keeps auto as the default token', () => {
    expect(normalizeHeading('auto')).toBe('auto');
    expect(normalizeHeading(370)).toBe(10);
    expect(normalizeHeading(null)).toBe('auto');
  });

  it('returns peak gain on heading and less gain off the back', () => {
    const profile = enrichAntennaProfile('yagi5', { name: 'Yagi 5-el', gain: 10.5 });
    expect(gainTowardBearing(profile, 90, 90)).toBeCloseTo(10.5, 5);
    expect(gainTowardBearing(profile, 90, 270)).toBeLessThan(10.5);
    expect(gainTowardBearing(profile, 'auto', 270)).toBe(10.5);
  });

  it('does not change omni gain with heading', () => {
    const profile = enrichAntennaProfile('dipole', { name: 'Dipole', gain: 2.15 });
    expect(gainTowardBearing(profile, 0, 180)).toBe(2.15);
  });
});
