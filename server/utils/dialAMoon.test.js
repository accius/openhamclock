import { describe, expect, it, vi } from 'vitest';
import {
  MANIFEST_URL,
  createDialAMoonClient,
  findNearestRow,
  formatFrameFilename,
  imageUrlFor,
  looksLikeImage,
  looksLikeJson,
  parseMoonTime,
  resolveNasaUrl,
} from './dialAMoon.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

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
    2027: {
      data: 'jsons/years/mooninfo_2027.json',
      images: {
        north: {
          frameSetPath: 'a000000/a005600/a005691/frames/730x730_1x1_30p.jpg',
          itemFilename: 'moon.%04d.jpg',
        },
      },
    },
  },
};

const YEAR_2026 = [
  {
    time: '23 Dec 2026 22:00 UT',
    phase: 99.85,
    age: 14.881,
    diameter: 2008.5,
    distance: 356847,
  },
  {
    time: '23 Dec 2026 23:00 UT',
    phase: 99.9,
    age: 14.923,
    diameter: 2008.7,
    distance: 356820,
  },
  {
    time: '31 Dec 2026 23:00 UT',
    phase: 38.23,
    age: 22.922,
    diameter: 1831.9,
    distance: 391253,
  },
];

const YEAR_2027 = [
  {
    time: '01 Jan 2027 00:00 UT',
    phase: 37.5,
    age: 22.964,
    diameter: 1832.1,
    distance: 391200,
  },
];

function jsonResponse(body, url) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: true,
    status: 200,
    url,
    headers: { get: () => 'text/html; charset=utf-8' },
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

function imageResponse(url, buffer = JPEG, contentType = 'image/jpeg') {
  return {
    ok: true,
    status: 200,
    url,
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  };
}

function mockFetch(handlers) {
  return vi.fn(async (url) => {
    const handler = handlers[url];
    if (!handler) throw new Error(`unexpected fetch ${url}`);
    return typeof handler === 'function' ? handler(url) : handler;
  });
}

describe('parseMoonTime', () => {
  it('parses NASA SVS hourly stamps as UTC', () => {
    expect(parseMoonTime('23 Dec 2026 22:00 UT')).toBe(Date.UTC(2026, 11, 23, 22, 0, 0));
    expect(parseMoonTime('01 Jan 2026 00:00 UTC')).toBe(Date.UTC(2026, 0, 1, 0, 0, 0));
  });

  it('parses ISO minute stamps', () => {
    expect(parseMoonTime('2026-12-23T22:00')).toBe(Date.UTC(2026, 11, 23, 22, 0, 0));
  });

  it('rejects junk', () => {
    expect(parseMoonTime('')).toBeNull();
    expect(parseMoonTime('not a time')).toBeNull();
  });
});

describe('formatFrameFilename', () => {
  it('zero-pads the Dial-A-Moon frame number', () => {
    expect(formatFrameFilename('moon.%04d.jpg', 1)).toBe('moon.0001.jpg');
    expect(formatFrameFilename('moon.%04d.jpg', 8567)).toBe('moon.8567.jpg');
  });
});

describe('findNearestRow', () => {
  const rows = [{ timeMs: Date.UTC(2026, 11, 23, 22, 0, 0) }, { timeMs: Date.UTC(2026, 11, 23, 23, 0, 0) }];

  it('picks the nearer hourly frame', () => {
    expect(findNearestRow(rows, Date.UTC(2026, 11, 23, 22, 10, 0)).timeMs).toBe(rows[0].timeMs);
    expect(findNearestRow(rows, Date.UTC(2026, 11, 23, 22, 40, 0)).timeMs).toBe(rows[1].timeMs);
  });
});

describe('resolveNasaUrl / imageUrlFor', () => {
  it('resolves relative Dial-A-Moon JSON paths onto science.nasa.gov', () => {
    expect(resolveNasaUrl('jsons/manifest.json')).toBe(MANIFEST_URL);
  });

  it('builds the assets.science.nasa.gov frame URL for the north-up 730px JPEG', () => {
    const row = {
      raw: YEAR_2026[0],
      timeMs: Date.UTC(2026, 11, 23, 22, 0, 0),
      yearConfig: MANIFEST.years[2026],
      frameNumber: 8567,
    };
    expect(imageUrlFor(row, MANIFEST)).toBe(
      'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a005500/a005587/frames/730x730_1x1_30p.jpg/_jcr_content/items/moon.8567.jpg',
    );
  });

  it('rejects image URLs outside nasa.gov', () => {
    const row = {
      raw: { images: { north: 'https://evil.example/moon.jpg' } },
      yearConfig: MANIFEST.years[2026],
      frameNumber: 1,
    };
    expect(() => imageUrlFor(row, MANIFEST)).toThrow(/Rejected non-NASA URL/);
  });
});

describe('looksLikeJson / looksLikeImage', () => {
  it('accepts JSON even when NASA labels it text/html', () => {
    expect(looksLikeJson('{\n  "years": {}')).toBe(true);
    expect(looksLikeJson('<!doctype html>')).toBe(false);
  });

  it('accepts JPEG magic bytes', () => {
    expect(looksLikeImage(JPEG, 'application/octet-stream')).toBe(true);
    expect(looksLikeImage(Buffer.from('<!doctype html>'), 'text/html')).toBe(false);
  });
});

describe('createDialAMoonClient', () => {
  const year2026Url = 'https://science.nasa.gov/specials/apps/dial-a-moon/jsons/years/mooninfo_2026.json';
  const year2027Url = 'https://science.nasa.gov/specials/apps/dial-a-moon/jsons/years/mooninfo_2027.json';
  const frame8568 =
    'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a005500/a005587/frames/730x730_1x1_30p.jpg/_jcr_content/items/moon.0002.jpg';

  it('loads metadata and the nearest hourly NASA frame', async () => {
    const fetch = mockFetch({
      [MANIFEST_URL]: jsonResponse(MANIFEST, MANIFEST_URL),
      [year2026Url]: jsonResponse(YEAR_2026, year2026Url),
      [year2027Url]: jsonResponse(YEAR_2027, year2027Url),
      [frame8568]: imageResponse(frame8568),
    });
    const client = createDialAMoonClient({
      fetch,
      now: () => new Date('2026-12-23T22:40:00Z'),
    });

    const moon = await client.fetchCurrent();
    expect(moon.meta).toEqual({ phase: 99.9, age: 14.923, diameter: 2008.7, distance: 356820 });
    expect(moon.imageUrl).toBe(frame8568);
    expect(moon.contentType).toBe('image/jpeg');
    expect(Buffer.isBuffer(moon.buffer)).toBe(true);
    expect(moon.buffer[0]).toBe(0xff);
  });

  it('uses next-year frames across the UTC year boundary', async () => {
    const frame2027 =
      'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a005600/a005691/frames/730x730_1x1_30p.jpg/_jcr_content/items/moon.0001.jpg';
    const fetch = mockFetch({
      [MANIFEST_URL]: jsonResponse(MANIFEST, MANIFEST_URL),
      [year2026Url]: jsonResponse(YEAR_2026, year2026Url),
      [year2027Url]: jsonResponse(YEAR_2027, year2027Url),
      [frame2027]: imageResponse(frame2027),
    });
    const client = createDialAMoonClient({
      fetch,
      now: () => new Date('2026-12-31T23:40:00Z'),
    });

    const moon = await client.fetchCurrent();
    expect(moon.meta.phase).toBe(37.5);
    expect(moon.imageUrl).toBe(frame2027);
  });

  it('rejects the retired HTML redirect instead of parsing it as JSON', async () => {
    const fetch = mockFetch({
      [MANIFEST_URL]: jsonResponse('<!doctype html><html>SVS</html>', MANIFEST_URL),
    });
    const client = createDialAMoonClient({ fetch, now: () => new Date('2026-12-23T22:40:00Z') });
    await expect(client.fetchCurrent()).rejects.toThrow(/non-JSON/);
  });

  it('rejects a redirect that leaves nasa.gov', async () => {
    const fetch = mockFetch({
      [MANIFEST_URL]: jsonResponse(MANIFEST, 'https://evil.example/manifest.json'),
    });
    const client = createDialAMoonClient({ fetch, now: () => new Date('2026-12-23T22:40:00Z') });
    await expect(client.fetchCurrent()).rejects.toThrow(/non-NASA redirect/);
  });

  it('caches yearly tables across refreshes', async () => {
    const fetch = mockFetch({
      [MANIFEST_URL]: jsonResponse(MANIFEST, MANIFEST_URL),
      [year2026Url]: jsonResponse(YEAR_2026, year2026Url),
      [year2027Url]: jsonResponse(YEAR_2027, year2027Url),
      [frame8568]: imageResponse(frame8568),
    });
    const client = createDialAMoonClient({
      fetch,
      now: () => new Date('2026-12-23T22:40:00Z'),
    });

    await client.fetchCurrent();
    await client.fetchCurrent();
    const urls = fetch.mock.calls.map((call) => call[0]);
    expect(urls.filter((url) => url === MANIFEST_URL)).toHaveLength(1);
    expect(urls.filter((url) => url === year2026Url)).toHaveLength(1);
    expect(urls.filter((url) => url === frame8568)).toHaveLength(2);
  });
});
