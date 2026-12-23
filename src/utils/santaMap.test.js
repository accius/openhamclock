import { afterEach, describe, expect, it } from 'vitest';
import { _resetSantaClock, getSantaState } from './santa.js';
import { readSantaOverlay, santaMarkerOffsets, santaPopupHtml } from './santaMap.js';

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
});
