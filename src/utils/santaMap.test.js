import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { _resetSantaClock, getSantaState } from './santa.js';
import {
  readSantaOverlay,
  SANTA_MARKER_ART_HEIGHT,
  SANTA_MARKER_ART_WIDTH,
  SANTA_MARKER_ICON_ANCHOR,
  SANTA_MARKER_ICON_SIZE,
  SANTA_MARKER_Z_INDEX,
  SANTA_MARKER_SRC,
  santaFacesWest,
  santaMarkerHtml,
  santaMarkerIcon,
  santaMarkerOffsets,
  santaMarkerOverlapsPoint,
  santaPopupHtml,
  santaScreenHeading,
} from './santaMap.js';

afterEach(() => {
  _resetSantaClock();
  window.history.replaceState({}, '', '/');
});

describe('santa map overlay', () => {
  it('is hidden outside the Christmas window', () => {
    window.history.replaceState({}, '', '/?santa=2026-07-04T12:00:00Z');
    _resetSantaClock();
    expect(readSantaOverlay().state.visible).toBe(false);
  });

  it('is visible for a simulated Christmas Eve and names the stop', () => {
    window.history.replaceState({}, '', '/?santa=2026-12-24T18:00:00Z');
    _resetSantaClock();
    const { clock, state } = readSantaOverlay(0);
    expect(clock.simulated).toBe(true);
    expect(state.visible).toBe(true);
    expect(santaPopupHtml(state, true)).toContain('Santa');
    expect(santaPopupHtml(state, true)).toContain('simulated');
  });

  it('draws one marker on the azimuthal map and world copies on Mercator', () => {
    expect(santaMarkerOffsets('azimuthal')).toEqual([0]);
    expect(santaMarkerOffsets('mercator')).toEqual([-360, 0, 360]);
  });

  it('popup uses the same Christmas state as the globe', () => {
    const state = getSantaState(Date.UTC(2026, 11, 24, 18));
    expect(state.visible).toBe(true);
    expect(santaPopupHtml(state, false)).toContain(state.lastStop);
  });

  it('ships the approved side-view marker images', () => {
    for (const name of [
      'santa-nine.png',
      'santa-nine-640.png',
      'santa-nine-320.png',
      'santa-nine-160.png',
      'santa-nine-80.png',
    ]) {
      const asset = path.resolve('public/icons', name);
      expect(existsSync(asset)).toBe(true);
      expect(statSync(asset).size).toBeGreaterThan(1_000);
    }
  });

  it('draws the approved sleigh team instead of the old emoji marker', () => {
    const html = santaMarkerHtml(90);
    expect(html).toContain('<img');
    expect(html).toContain(SANTA_MARKER_SRC);
    expect(html).toContain('srcset=');
    expect(html).toContain('/icons/santa-nine.png 2176w');
    expect(html).not.toContain('🦌');
    expect(html).not.toContain('🛷');
    expect(html).toContain('transform:none');
  });

  it('flips the upright sleigh so Rudolph faces the direction of travel', () => {
    expect(santaMarkerHtml(90)).toContain('transform:none');
    expect(santaMarkerHtml(0)).toContain('transform:none');
    expect(santaMarkerHtml(270)).toContain('transform:scaleX(-1)');
    expect(santaMarkerHtml(200)).toContain('transform:scaleX(-1)');
    expect(santaMarkerHtml(270)).not.toContain('rotate');
  });

  it('sizes the icon to the artwork so the whole team stays readable and unclipped', () => {
    expect(SANTA_MARKER_ART_WIDTH / SANTA_MARKER_ART_HEIGHT).toBeCloseTo(4, 5);
    expect(SANTA_MARKER_ICON_SIZE[0]).toBeGreaterThanOrEqual(SANTA_MARKER_ART_WIDTH);
    expect(SANTA_MARKER_ICON_SIZE[1]).toBeGreaterThanOrEqual(SANTA_MARKER_ART_HEIGHT);
    expect(SANTA_MARKER_ICON_ANCHOR).toEqual([SANTA_MARKER_ICON_SIZE[0] / 2, SANTA_MARKER_ICON_SIZE[1] / 2]);
    const icon = santaMarkerIcon(
      {
        divIcon: (opts) => opts,
      },
      45,
    );
    expect(icon.className).toBe('santa-marker-icon');
    expect(icon.iconSize).toEqual(SANTA_MARKER_ICON_SIZE);
    expect(icon.html).toContain('/icons/santa-nine-320.png');
    expect(SANTA_MARKER_Z_INDEX).toBeGreaterThan(20000);
  });

  it('converts geographic heading into screen heading on the map', () => {
    const map = {
      latLngToLayerPoint([lat, lon]) {
        return { x: lon, y: -lat };
      },
    };
    expect(santaScreenHeading(map, 10, 20, 90)).toBeCloseTo(90, 0);
    expect(santaScreenHeading(map, 10, 20, 0)).toBeCloseTo(0, 0);
    expect(santaScreenHeading(null, 10, 20, 270)).toBe(270);
  });

  it('treats headings with a westward component as facing left', () => {
    expect(santaFacesWest(90)).toBe(false);
    expect(santaFacesWest(270)).toBe(true);
    expect(santaFacesWest(181)).toBe(true);
  });

  it('treats a station marker inside the sleigh icon box as overlapping Santa', () => {
    expect(santaMarkerOverlapsPoint(100, 100, 100, 100)).toBe(true);
    expect(santaMarkerOverlapsPoint(100, 100, 100 + 120, 100)).toBe(true);
    expect(santaMarkerOverlapsPoint(100, 100, 100, 100 + 50)).toBe(true);
    expect(santaMarkerOverlapsPoint(100, 100, 100 + 200, 100)).toBe(false);
    expect(santaMarkerOverlapsPoint(100, 100, 100, 100 + 90)).toBe(false);
  });
});
