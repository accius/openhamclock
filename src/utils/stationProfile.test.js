import { describe, expect, it } from 'vitest';
import { buildStationProfile } from './stationProfile.js';

const TODAY = '2026-12-22';

describe('buildStationProfile', () => {
  it('lays out a full US record', () => {
    const p = buildStationProfile(
      {
        state: 'NH',
        county: 'Merrimack',
        profile: {
          fullName: 'Jane Doe',
          city: 'Concord',
          zip: '03301',
          country: 'United States',
          licenseClass: 'E',
          licenseExpires: '2031-03-02',
          lotw: true,
          eqsl: false,
        },
      },
      TODAY,
    );
    expect(p).toMatchObject({
      fromQrz: true,
      cityLine: 'Concord, NH 03301',
      regionLine: 'Merrimack County, United States',
      licenseClass: 'Extra',
      licenseExpired: false,
      lotw: true,
      eqsl: false,
      paperQsl: null,
    });
  });

  it('flags an expired license and leaves foreign classes alone', () => {
    const p = buildStationProfile(
      { profile: { country: 'Germany', licenseClass: 'A', licenseExpires: '2026-12-21' } },
      TODAY,
    );
    expect(p.licenseClass).toBe('A');
    expect(p.licenseExpired).toBe(true);
  });

  it('uses what HamQTH gives', () => {
    const p = buildStationProfile({ name: 'Petr', qth: 'Praha', country: 'Czech Republic', lotw: 'Y', qsl: 'bureau' });
    expect(p).toMatchObject({ fromQrz: false, fullName: 'Petr', cityLine: 'Praha', lotw: true, qslNote: 'bureau' });
  });

  it('does not pass off an estimated grid as the station grid', () => {
    expect(buildStationProfile({ grid: 'EM29', estimated: true }).grid).toBe('');
  });

  it('is null without data', () => {
    expect(buildStationProfile(null)).toBeNull();
  });
});
