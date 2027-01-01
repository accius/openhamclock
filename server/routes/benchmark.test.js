/**
 * Tests for server/routes/benchmark.js: BENCHMARK_MAX_STATIONS.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const register = require('./benchmark.js');

function setup(maxStations) {
  vi.stubEnv('BENCHMARK_MAX_STATIONS', maxStations);
  let handler;
  const ctx = {};
  const { benchmarkStore } = register({ get: (_path, fn) => (handler = fn) }, ctx);
  for (const dx of ['K1AAA', 'K1BBB', 'K1CCC']) ctx.onRbnSpot({ dx, callsign: 'W3LPL', band: '20m', snr: 10 });
  let body;
  handler({ query: { callsign: 'K1AAA', lat: '42', lon: '-71' } }, { set: vi.fn(), json: (b) => (body = b) });
  return { stored: benchmarkStore.stations.size, body };
}

describe('BENCHMARK_MAX_STATIONS', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    [undefined, 3],
    ['', 3],
    ['2', 2],
  ])('%j stores %i of 3 stations', (value, stored) => {
    expect(setup(value).stored).toBe(stored);
  });

  it('0 stores nothing and says the benchmark is off', () => {
    const { stored, body } = setup('0');
    expect(stored).toBe(0);
    expect(body).toMatchObject({ call: 'K1AAA', bands: [], mySpots: 0 });
    expect(body.explanation).toMatch(/turned off/);
  });
});
