import { describe, expect, it } from 'vitest';
import { contactHistory, formatQsoDateTime } from './contactHistory.js';

const LOG = [
  { call: 'N0CALL', qso_date: '20250101', time_on: '1200', band: '40m', mode: 'CW' },
  { call: 'N0CALL/P', qso_date: '20261114', time_on: '013200', freq: 14.074, mode: 'MFSK', submode: 'FT4' },
  { call: 'N0CALL', qso_date: '20261114', time_on: '0101', band: '20m', mode: 'SSB' },
  { call: 'N0CALLX', qso_date: '20261201', time_on: '0101', band: '10m', mode: 'SSB' },
  { call: 'N0CALL' },
];

describe('contactHistory', () => {
  it('counts every form of the call and finds the latest', () => {
    expect(contactHistory(LOG, 'n0call')).toEqual({
      count: 4,
      last: { band: '20m', mode: 'FT4', when: '2026-11-14 0132Z' },
    });
  });

  it('finds the home call from a portable one', () => {
    expect(contactHistory(LOG, 'DL/N0CALL').count).toBe(4);
  });

  it('is empty for an unworked call or no log', () => {
    expect(contactHistory(LOG, 'W1ABC')).toEqual({ count: 0, last: null });
    expect(contactHistory(undefined, 'W1ABC')).toEqual({ count: 0, last: null });
    expect(contactHistory(LOG, '')).toEqual({ count: 0, last: null });
  });
});

describe('formatQsoDateTime', () => {
  it('leaves out what the record lacks', () => {
    expect(formatQsoDateTime('20261114', '')).toBe('2026-11-14');
    expect(formatQsoDateTime('', '0132')).toBe('');
  });
});
