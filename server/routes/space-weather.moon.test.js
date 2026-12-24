/**
 * Moon routes — NASA Dial-A-Moon via the current science.nasa.gov yearly tables.
 * The retired svs.gsfc.nasa.gov/api/dialamoon endpoint now returns HTML.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const route = require('./space-weather.js');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const MANIFEST_URL = 'https://science.nasa.gov/specials/apps/dial-a-moon/jsons/manifest.json';
const YEAR_URL = 'https://science.nasa.gov/specials/apps/dial-a-moon/jsons/years/mooninfo_2026.json';
const FRAME_URL =
  'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a005500/a005587/frames/730x730_1x1_30p.jpg/_jcr_content/items/moon.0001.jpg';

const MANIFEST = {
  frameBaseUrl: 'https://assets.science.nasa.gov/content/dam/science/cds/svs/',
  years: {
    2026: {
      data: 'jsons/years/mooninfo_2026.json',
      images: {
        north: {
          frameSetPath: 'a000000/a005500/a005587/frames/730x730_1x1_30p.jpg',
          itemFilename: 'moon.%04d.jpg',
        },
      },
    },
  },
};

function jsonResponse(body, url) {
  const text = JSON.stringify(body);
  return {
    ok: true,
    status: 200,
    url,
    headers: { get: () => 'text/html; charset=utf-8' },
    text: async () => text,
  };
}

function imageResponse(url) {
  return {
    ok: true,
    status: 200,
    url,
    headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? 'image/jpeg' : null) },
    arrayBuffer: async () => JPEG.buffer.slice(JPEG.byteOffset, JPEG.byteOffset + JPEG.byteLength),
  };
}

describe('GET /api/moon-data and /api/moon-image', () => {
  let handlers;
  let ctx;
  const stubApp = {
    get: (path, fn) => {
      handlers[path] = fn;
    },
  };

  const run = async (path) => {
    let body;
    let code = 200;
    const headers = {};
    const res = {
      json: (b) => {
        body = b;
      },
      send: (b) => {
        body = b;
      },
      status: (c) => {
        code = c;
        return res;
      },
      set: (k, v) => {
        headers[k] = v;
        return res;
      },
    };
    await handlers[path]({}, res);
    return { body, code, headers };
  };

  beforeEach(() => {
    handlers = {};
    ctx = {
      now: () => new Date('2026-12-23T22:10:00Z'),
      fetch: vi.fn(async (url) => {
        if (url === MANIFEST_URL) return jsonResponse(MANIFEST, MANIFEST_URL);
        if (url === YEAR_URL) {
          return jsonResponse(
            [{ time: '23 Dec 2026 22:00 UT', phase: 99.85, age: 14.881, diameter: 2008.5, distance: 356847 }],
            YEAR_URL,
          );
        }
        if (url === FRAME_URL) return imageResponse(FRAME_URL);
        throw new Error(`unexpected fetch ${url}`);
      }),
      logDebug: () => {},
      logInfo: () => {},
      logWarn: () => {},
      logErrorOnce: () => {},
      APP_VERSION: 'test',
    };
    route(stubApp, ctx);
  });

  it('returns NASA phase metadata from the yearly Dial-A-Moon table', async () => {
    const { body, code } = await run('/api/moon-data');
    expect(code).toBe(200);
    expect(body).toEqual({ phase: 99.85, age: 14.881, diameter: 2008.5, distance: 356847 });
    expect(ctx.fetch.mock.calls.map((call) => call[0])).toEqual([MANIFEST_URL, YEAR_URL, FRAME_URL]);
  });

  it('returns the NASA JPEG for /api/moon-image and reuses the cache', async () => {
    const first = await run('/api/moon-image');
    expect(first.code).toBe(200);
    expect(first.headers['Content-Type']).toBe('image/jpeg');
    expect(Buffer.from(first.body).equals(JPEG)).toBe(true);

    const second = await run('/api/moon-data');
    expect(second.body.phase).toBe(99.85);
    expect(ctx.fetch).toHaveBeenCalledTimes(3);
  });

  it('does not treat the retired HTML Dial-A-Moon page as JSON', async () => {
    ctx.fetch.mockImplementation(async (url) => {
      if (url === MANIFEST_URL) {
        return {
          ok: true,
          status: 200,
          url: 'https://science.nasa.gov/svs/',
          headers: { get: () => 'text/html; charset=utf-8' },
          text: async () => '<!doctype html><html>SVS</html>',
        };
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    const data = await run('/api/moon-data');
    expect(data.code).toBe(503);
    expect(data.body.error).toMatch(/Moon data/);

    const image = await run('/api/moon-image');
    expect(image.code).toBe(503);
    expect(image.body.error).toMatch(/Moon image/);
  });
});
