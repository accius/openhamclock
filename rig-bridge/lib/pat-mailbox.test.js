// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { connectQuery, encodeComposeForm, normalizePatMessages } from './pat-mailbox.js';

describe('encodeComposeForm', () => {
  it('sends urlencoded fields Pat reads, including an RFC3339 date', () => {
    const body = encodeComposeForm({
      to: ['W1AW', 'N0CALL'],
      cc: 'KE9BPB',
      subject: 'Net',
      body: 'Check-in',
      date: '2026-11-26T03:38:25.000Z',
    });
    const params = new URLSearchParams(body);
    expect(params.get('to')).toBe('W1AW,N0CALL');
    expect(params.get('cc')).toBe('KE9BPB');
    expect(params.get('subject')).toBe('Net');
    expect(params.get('body')).toBe('Check-in');
    expect(params.get('date')).toBe('2026-11-26T03:38:25.000Z');
    expect(body).not.toContain('{');
  });
});

describe('connectQuery', () => {
  it("uses Pat's url parameter, not transport and target", () => {
    expect(connectQuery('W1AW', 'telnet')).toBe('url=telnet%3A%2F%2FW1AW');
    expect(connectQuery('', 'ax25')).toBe('url=ax25');
    expect(connectQuery('N0CALL')).toBe('url=telnet%3A%2F%2FN0CALL');
  });
});

describe('normalizePatMessages', () => {
  it('flattens PascalCase Pat mailbox rows into the panel shape', () => {
    const rows = normalizePatMessages([
      {
        MID: 'ABC',
        Date: '2026-11-26T03:00:00Z',
        From: { Addr: 'W1AW' },
        To: [{ Addr: 'KE9BPB' }],
        Cc: [],
        Subject: 'Bulletin',
        Body: 'Hello',
        Unread: true,
      },
    ]);
    expect(rows).toEqual([
      {
        mid: 'ABC',
        subject: 'Bulletin',
        from: 'W1AW',
        to: ['KE9BPB'],
        cc: [],
        date: '2026-11-26T03:00:00Z',
        body: 'Hello',
        unread: true,
      },
    ]);
  });

  it('returns an empty list when Pat did not return a mailbox array', () => {
    expect(normalizePatMessages({ error: 'nope' })).toEqual([]);
    expect(normalizePatMessages(null)).toEqual([]);
  });
});
