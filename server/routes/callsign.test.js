/**
 * /api/callsign/:call — the QRZ profile, and QRZ records without a position.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import route from './callsign.js';

const SESSION = '<QRZDatabase><Session><Key>abc</Key></Session></QRZDatabase>';
const record = (body) => `<QRZDatabase><Callsign><call>N0CALL</call>${body}</Callsign></QRZDatabase>`;

let recordXml;
let recordLookups;
let handler;
const savedHosted = process.env.OHC_HOSTED;

beforeEach(() => {
  vi.useFakeTimers(); // the route starts a cache-cleanup interval
  delete process.env.OHC_HOSTED;
  recordLookups = 0;
  const fetch = async (url) => {
    if (url.includes('hamqth.com')) {
      return { ok: true, json: async () => ({ callsign: 'N0CALL', lat: '39', lng: '-94', name: 'United States' }) };
    }
    if (url.includes(';callsign=')) recordLookups++;
    return { ok: true, text: async () => (url.includes(';callsign=') ? recordXml : SESSION) };
  };
  const app = { get: vi.fn(), post: vi.fn() };
  const noop = () => {};
  route(app, {
    fetch,
    CONFIG: { _qrzUsername: 'user', _qrzPassword: 'example' },
    APP_VERSION: 'test',
    ROOT_DIR: '/nonexistent',
    logDebug: noop,
    logInfo: noop,
    logWarn: noop,
    logErrorOnce: noop,
    writeLimiter: noop,
    requireWriteAuth: noop,
  });
  handler = app.get.mock.calls.find(([path]) => path === '/api/callsign/:call').at(-1);
  vi.spyOn(console, 'log').mockImplementation(noop);
});

afterEach(() => {
  if (savedHosted === undefined) delete process.env.OHC_HOSTED;
  else process.env.OHC_HOSTED = savedHosted;
});

const lookup = async (headers = {}) => {
  let body;
  const res = { json: (b) => (body = b), status: () => res };
  await handler({ params: { call: 'N0CALL' }, headers, query: {} }, res);
  return body;
};

describe('/api/callsign/:call with QRZ', () => {
  it('returns the profile with the location', async () => {
    recordXml = record('<fname>Jane</fname><name>Doe</name><lat>43.2</lat><lon>-71.5</lon><class>E</class>');
    expect(await lookup()).toMatchObject({
      lat: 43.2,
      source: 'qrz',
      profile: { fullName: 'Jane Doe', licenseClass: 'E' },
    });
  });

  it('keeps the street address on a self-hosted lookup', async () => {
    recordXml = record(
      '<fname>Jane</fname><name>Doe</name><addr1>12 Elm Street</addr1><zip>03301</zip><lat>43.2</lat><lon>-71.5</lon>',
    );
    const body = await lookup();
    expect(body.profile.street).toBe('12 Elm Street');
    expect(body.profile.zip).toBe('03301');
  });

  it('hides street and ZIP on a hosted instance unless the visitor used their own QRZ login', async () => {
    process.env.OHC_HOSTED = '1';
    recordXml = record(
      '<fname>Jane</fname><name>Doe</name><addr1>12 Elm Street</addr1><zip>03301</zip><lat>43.2</lat><lon>-71.5</lon>',
    );
    const body = await lookup();
    expect(body.profile.street).toBe('');
    expect(body.profile.zip).toBe('');
    expect(body.profile.fullName).toBe('Jane Doe');
  });

  it('returns street and ZIP on a hosted instance when the visitor sent their own QRZ login', async () => {
    process.env.OHC_HOSTED = '1';
    vi.useRealTimers();
    recordXml = record(
      '<fname>Jane</fname><name>Doe</name><addr1>12 Elm Street</addr1><zip>03301</zip><lat>43.2</lat><lon>-71.5</lon>',
    );
    const body = await lookup({
      'x-qrz-auth': Buffer.from('visitor:secret').toString('base64'),
    });
    expect(body.profile.street).toBe('12 Elm Street');
    expect(body.profile.zip).toBe('03301');
  });

  it('keeps the profile when QRZ has no position, and caches it', async () => {
    recordXml = record('<fname>Jane</fname><name>Doe</name><state>NH</state>');
    expect(await lookup()).toMatchObject({
      lat: 39,
      source: 'hamqth-dxcc',
      state: 'NH',
      profile: { fullName: 'Jane Doe' },
    });
    await lookup();
    expect(recordLookups).toBe(1);
  });
});
