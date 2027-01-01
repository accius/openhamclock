/**
 * Tests for server/utils/sotaSummits.js: the daily SOTA summit list.
 */
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createSummitDirectory, SUMMITS_TTL_MS } = require('./sotaSummits.js');

const HEADER =
  'SummitCode,AssociationName,RegionName,SummitName,AltM,AltFt,GridRef1,GridRef2,Longitude,Latitude,Points,BonusPoints';
const csv = (...rows) => ['SOTA Summits List (Date=01/01/2027)', HEADER, ...rows, ''].join('\n');
const NOIRE =
  '3B8/MU-001,Mauritius,Mauritius,"Piton de la Petite Rivière Noire (Peak, Black River)",828,2716,,,57.4,-20.4,10,0';
const BOTH = '3B8/MU-002,Mauritius,Mauritius,"Pieter Both",821,2692,,,57.5,-20.1,10,0';

// One byte per chunk, so every line and multi-byte character is split.
const respond = (text, over = {}) => ({
  ok: true,
  status: 200,
  body: Readable.from([...Buffer.from(text)].map((b) => Buffer.from([b]))),
  ...over,
});

const cutOff = (text) =>
  Readable.from(
    (async function* () {
      yield Buffer.from(text);
      throw new Error('Premature close');
    })(),
  );

describe('createSummitDirectory', () => {
  let fetch;
  let logErrorOnce;
  let directory;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    fetch = vi.fn(async () => respond(csv(NOIRE, BOTH)));
    logErrorOnce = vi.fn();
    directory = createSummitDirectory({ fetch, logDebug: vi.fn(), logErrorOnce });
  });

  afterEach(() => vi.useRealTimers());

  it('reads summits from a CSV split at any byte', async () => {
    expect(directory.isLoaded()).toBe(false);
    await directory.refresh();
    expect(directory.get('3B8/MU-001')).toEqual({
      latitude: '-20.4',
      longitude: '57.4',
      name: 'Piton de la Petite Rivière Noire (Peak, Black River)',
      altM: '828',
      points: '10',
    });
    expect(directory.get('3B8/MU-002').name).toBe('Pieter Both');
    expect(directory.get('W0/XX-999')).toBeUndefined();
  });

  it('downloads once for simultaneous callers, and again only after a day', async () => {
    await Promise.all([directory.refresh(), directory.refresh(), directory.refresh()]);
    await directory.refresh();
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + SUMMITS_TTL_MS);
    await Promise.all([directory.refresh(), directory.refresh()]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an error status', () => respond('Service Unavailable', { ok: false, status: 503 })],
    ['a page without summits', () => respond('<html>\n<body>Maintenance</body>\n</html>\n')],
    ['a download cut off part way', () => respond('', { body: cutOff(csv(BOTH)) })],
  ])('keeps the old list after %s, then tries again', async (_name, bad) => {
    await directory.refresh();
    vi.setSystemTime(Date.now() + SUMMITS_TTL_MS);

    fetch.mockImplementationOnce(async () => bad());
    await directory.refresh();
    expect(logErrorOnce).toHaveBeenCalledTimes(1);
    expect(directory.get('3B8/MU-001').altM).toBe('828');

    await directory.refresh();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(logErrorOnce).toHaveBeenCalledTimes(1);
  });
});
