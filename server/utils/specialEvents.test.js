import { describe, expect, it } from 'vitest';
const { parseArrlListingHtml, pageCountFromHtml, normalizeSpecialEvents, MAX_EVENTS } = require('./specialEvents.js');

const SAMPLE = `
<li>
  <h3>
  <span>12/27/2026 | </span>
  Green Valley Amateur Radio Club Christmas Event			</h3>
  <p>
  <B>Dec 27, 1700Z-2100Z, WE7GV</B>, Sahuarita, AZ. GREEN VALLEY AMATEUR RADIO CLUB.  14.242 14.245 14.247. Certificate &amp; QSL. TOM LANG. <A HREF="http://" class="spevlink"></A>
  </p>
</li>
<li>
  <h3>
  <span>01/02/2027 | </span>
  Straight Key Month			</h3>
  <p>
  <B>Jan 2-Jan 31, 0000Z-2359Z, K3Y</B>, Ellicot City. SKCC.  3.550 7.055 14.050 21.050. <A HREF="https://www.skccgroup.com/k3y" class="spevlink">skcc</A>
  </p>
</li>
<li>
  <h3>
  <span>02/13/2026 | </span>
  Pluto Discovery Anniversary S.E.			</h3>
  <p>
  <B>Feb 13-Feb 21, 0000Z-2359Z, W7P</B>, Flagstaff, AZ. NADXA. 7.290 14.090.
  </p>
</li>
`;

describe('parseArrlListingHtml', () => {
  it('extracts call, title, window and frequencies from ARRL listing markup', () => {
    const rows = parseArrlListingHtml(SAMPLE);
    expect(rows).toHaveLength(3);
    expect(rows[0].call).toBe('WE7GV');
    expect(rows[0].title).toMatch(/Green Valley/);
    expect(rows[0].frequencies).toContain('14.242');
    expect(rows[0].location).toBe('Sahuarita, AZ');
    expect(rows[1].call).toBe('K3Y');
    expect(rows[1].url).toBe('https://www.skccgroup.com/k3y');
    expect(rows[1].endMs).toBeGreaterThan(rows[1].startMs);
  });

  it('returns an empty list for junk input', () => {
    expect(parseArrlListingHtml('')).toEqual([]);
    expect(parseArrlListingHtml(null)).toEqual([]);
  });
});

describe('pageCountFromHtml', () => {
  it('caps pagination at MAX_PAGES', () => {
    expect(pageCountFromHtml('page:1 page:5 page:12')).toBe(8);
    expect(pageCountFromHtml('no pages')).toBe(1);
  });
});

describe('normalizeSpecialEvents', () => {
  it('drops ended events, marks in-window events active, and caps the list', () => {
    const parsed = parseArrlListingHtml(SAMPLE);
    const now = Date.UTC(2026, 11, 23, 12, 0, 0);
    const rows = normalizeSpecialEvents(parsed, now);
    expect(rows.find((r) => r.call === 'W7P')).toBeUndefined();
    expect(rows.map((r) => r.call)).toEqual(['WE7GV', 'K3Y']);
    expect(rows[0].active).toBe(false);
    const live = normalizeSpecialEvents(parsed, Date.UTC(2026, 11, 27, 18, 0, 0));
    expect(live[0].call).toBe('WE7GV');
    expect(live[0].active).toBe(true);
  });

  it('never returns more than MAX_EVENTS', () => {
    const many = Array.from({ length: MAX_EVENTS + 20 }, (_, i) => ({
      id: `e${i}`,
      call: 'W1AW',
      title: 'x',
      startMs: Date.now() + i * 1000,
      endMs: Date.now() + 86400000,
    }));
    expect(normalizeSpecialEvents(many).length).toBe(MAX_EVENTS);
  });
});
