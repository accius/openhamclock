import { describe, expect, it } from 'vitest';
import {
  elevationDegForHop,
  elevationRadToDeg,
  hopCount,
  takeoffAngleDeg,
  takeoffColor,
  virtualHeightKm,
} from './takeoffAngle.js';

describe('takeoffAngle', () => {
  it('gives a high angle on a short hop and a low angle on a long hop', () => {
    const nvis = takeoffAngleDeg(200, 7);
    const dx = takeoffAngleDeg(3500, 14);
    expect(nvis).toBeGreaterThan(dx);
    expect(nvis).toBeGreaterThan(20);
    expect(dx).toBeLessThan(20);
  });

  it('uses more hops as distance grows', () => {
    expect(hopCount(500, 14)).toBe(1);
    expect(hopCount(9000, 14)).toBeGreaterThan(1);
  });

  it('picks E-layer height on 80 m and F2 on 20 m', () => {
    expect(virtualHeightKm(3.5)).toBe(110);
    expect(virtualHeightKm(14)).toBe(300);
  });

  it('converts RPT_ELE radians and already-degree values', () => {
    expect(elevationRadToDeg(Math.PI / 12)).toBeCloseTo(15, 5);
    expect(elevationRadToDeg(12)).toBe(12);
    expect(elevationRadToDeg('x')).toBeNull();
  });

  it('clamps elevation to 0–90', () => {
    expect(elevationDegForHop(1, 300)).toBeGreaterThanOrEqual(0);
    expect(elevationDegForHop(1, 300)).toBeLessThanOrEqual(90);
  });

  it('returns a colour for the map ramp', () => {
    const c = takeoffColor(10);
    expect(c.css).toMatch(/^rgba\(/);
  });
});
