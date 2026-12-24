import { describe, expect, it } from 'vitest';
import {
  baseCallsign,
  callsMatch,
  canReplyToDecode,
  decodeStationCall,
  decodeWatchlistSpot,
  isCallingMe,
  isRecentDecode,
  replyPayloadFromDecode,
} from './wsjtxDecode.js';

const now = 1_700_000_000_000;

describe('wsjtxDecode helpers', () => {
  it('matches portable and hashed callsigns', () => {
    expect(baseCallsign('<K0CJH/P>')).toBe('K0CJH');
    expect(callsMatch('K0CJH', 'k0cjh/p')).toBe(true);
    expect(callsMatch('W1AW', 'K0CJH')).toBe(false);
  });

  it('picks the other station from CQ and QSO decodes', () => {
    expect(decodeStationCall({ type: 'CQ', caller: 'W1ABC' }, 'K0CJH')).toBe('W1ABC');
    expect(decodeStationCall({ type: 'QSO', dxCall: 'K0CJH', deCall: 'W1ABC' }, 'K0CJH')).toBe('W1ABC');
    expect(decodeStationCall({ type: 'QSO', dxCall: 'W1ABC', deCall: 'K0CJH' }, 'K0CJH')).toBe('W1ABC');
  });

  it('detects a station calling us, and ignores CQ and our own TX', () => {
    expect(isCallingMe({ type: 'QSO', dxCall: 'K0CJH', deCall: 'W1ABC', message: 'K0CJH W1ABC FN31' }, 'K0CJH')).toBe(
      true,
    );
    expect(isCallingMe({ type: 'CQ', caller: 'W1ABC', message: 'CQ W1ABC FN31' }, 'K0CJH')).toBe(false);
    expect(isCallingMe({ type: 'QSO', dxCall: 'W1ABC', deCall: 'K0CJH', message: 'W1ABC K0CJH FN31' }, 'K0CJH')).toBe(
      false,
    );
  });

  it('only offers Reply for a recent decode that still has the message text', () => {
    const decode = { message: 'CQ W1ABC FN31', timestamp: now - 30_000, mode: 'FT8' };
    expect(canReplyToDecode(decode, now)).toBe(true);
    expect(canReplyToDecode({ ...decode, timestamp: now - 5 * 60_000 }, now)).toBe(false);
    expect(canReplyToDecode({ ...decode, message: '' }, now)).toBe(false);
    expect(canReplyToDecode({ ...decode, offAir: true }, now)).toBe(false);
    expect(isRecentDecode(decode, now)).toBe(true);
  });

  it('builds the Rig Bridge Reply payload from stored decode fields', () => {
    expect(
      replyPayloadFromDecode({
        timeMs: 12345,
        snr: -12,
        dt: 0.2,
        freq: 1500,
        mode: 'FT8',
        message: 'CQ W1ABC FN31',
        lowConfidence: false,
      }),
    ).toEqual({
      time: 12345,
      snr: -12,
      deltaTime: 0.2,
      deltaFreq: 1500,
      mode: 'FT8',
      message: 'CQ W1ABC FN31',
      lowConfidence: false,
      modifiers: 0,
    });
    expect(replyPayloadFromDecode({})).toBeNull();
  });

  it('maps a decode onto the watchlist matcher shape', () => {
    expect(
      decodeWatchlistSpot({ caller: '3Y0J', dialFrequency: 14074000, grid: 'JD15', band: '20m' }, 'K0CJH'),
    ).toEqual({
      call: '3Y0J',
      freq: 14074000,
      grid: 'JD15',
      band: '20m',
    });
  });
});
