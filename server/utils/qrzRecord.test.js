import { describe, expect, it } from 'vitest';
import qrz from './qrzRecord.js';

const { parseQrzRecord } = qrz;

// Made-up station.
const xmlFor = (fields) =>
  `<?xml version="1.0"?><QRZDatabase><Callsign>${Object.entries(fields)
    .map(([k, v]) => `<${k}>${v}</${k}>`)
    .join('')}</Callsign><Session><Key>abc</Key></Session></QRZDatabase>`;

const FULL = {
  call: 'N0CALL',
  fname: 'Jane Q',
  name: 'Doe',
  name_fmt: 'Jane Q &quot;Janie&quot; Doe',
  addr1: '12 Elm &amp; Main',
  addr2: 'Concord',
  state: 'NH',
  zip: '03301',
  country: 'United States',
  lat: '43.2',
  lon: '-71.5',
  grid: 'FN43hf',
  county: 'Merrimack',
  class: 'E',
  expdate: '2031-03-02',
  qslmgr: 'Direct with SASE',
  lotw: '1',
  eqsl: '0',
  image: 'https://cdn.example/n0call.jpg',
};

describe('parseQrzRecord', () => {
  it('reads the whole record and decodes entities', () => {
    const r = parseQrzRecord(xmlFor(FULL), 'N0CALL');
    expect(r).toMatchObject({ callsign: 'N0CALL', lat: 43.2, lon: -71.5, name: 'Doe', source: 'qrz' });
    expect(r.profile).toMatchObject({
      fullName: 'Jane Q "Janie" Doe',
      street: '12 Elm & Main',
      city: 'Concord',
      zip: '03301',
      licenseClass: 'E',
      licenseExpires: '2031-03-02',
      qslManager: 'Direct with SASE',
      lotw: true,
      eqsl: false,
      paperQsl: null,
      image: 'https://cdn.example/n0call.jpg',
    });
  });

  it('keeps a sparse record without a position', () => {
    const r = parseQrzRecord(xmlFor({ call: 'N0CALL', fname: 'Sam', name: 'Roe', lat: '43.2' }), 'N0CALL');
    expect(r).toMatchObject({ lat: null, lon: null });
    expect(r.profile.fullName).toBe('Sam Roe');
  });

  it('drops unusable dates and image addresses', () => {
    const r = parseQrzRecord(xmlFor({ ...FULL, expdate: '0000-00-00', image: 'javascript:alert(1)' }), 'N0CALL');
    expect(r.profile.licenseExpires).toBe('');
    expect(r.profile.image).toBe('');
  });

  it('decodes entities only once and survives bad ones', () => {
    const r = parseQrzRecord(xmlFor({ ...FULL, name_fmt: '&amp;lt; &#233; &#x1F4FB; &#99999999;' }), 'N0CALL');
    expect(r.profile.fullName).toBe('&lt; é 📻 &#99999999;');
  });

  it('returns null without a callsign record', () => {
    expect(parseQrzRecord('<QRZDatabase><Session/></QRZDatabase>', 'N0CALL')).toBeNull();
  });
});
