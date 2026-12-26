// @vitest-environment node
//
// The integration test imports wasm-build/dist/p533.mjs, whose Emscripten
// loader resolves the sibling .wasm via new URL(..., import.meta.url). Under
// jsdom, vitest rewrites import.meta.url to a non-file:// URL and the load
// fails. The unit tests in this file don't touch the DOM either, so running
// the whole suite under Node is fine.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { buildInputConfig, parseReport, predict } from './predict.js';

// ── buildInputConfig ────────────────────────────────────────────────────────

describe('buildInputConfig', () => {
  const base = {
    txLat: 33.749,
    txLon: -84.388,
    rxLat: 51.5074,
    rxLon: -0.1278,
    year: 2025,
    month: 1,
    hour: 17,
    ssn: 120,
    txPower: 100,
  };

  it('emits an ITURHFProp config with coordinates + MEMFS paths', () => {
    const cfg = buildInputConfig(base);
    expect(cfg).toMatch(/Path\.L_tx\.lat 33\.7490/);
    expect(cfg).toMatch(/Path\.L_tx\.lng -84\.3880/);
    expect(cfg).toMatch(/Path\.L_rx\.lat 51\.5074/);
    expect(cfg).toMatch(/Path\.year 2025/);
    expect(cfg).toMatch(/Path\.month 1/);
    expect(cfg).toMatch(/Path\.hour 17/);
    expect(cfg).toMatch(/Path\.SSN 120/);
    expect(cfg).toMatch(/DataFilePath "\/data\/"/);
    expect(cfg).toMatch(/RptFilePath "\/tmp\/"/);
  });

  it('converts txPower (W) to dB(1 kW) via 10*log10(P_W / 1000)', () => {
    // ITU-R P.533-14 (P533.h): Path.txpower is in dB relative to 1 kW, range [-30, +60].
    // Independent reference table: dB(1 kW) = 10 * log10(W) - 30.
    const cases = [
      [1, '-30.0'], // QRP floor accepted by P533 ValidatePath (-30 dB(1 kW))
      [5, '-23.0'], // 5 W QRP: 10*log10(0.005) = -23.0103
      [10, '-20.0'], // 10 W: 10*log10(0.01) = -20.0
      [50, '-13.0'], // 50 W: 10*log10(0.05) = -13.0103
      [100, '-10.0'], // 100 W default: 10*log10(0.1) = -10.0 (was erroneously 20.0 dBW)
      [500, '-3.0'], // 500 W: 10*log10(0.5) = -3.0103
      [1000, '0.0'], // 1 kW reference: 10*log10(1) = 0.0
      [1500, '1.8'], // 1.5 kW legal limit: 10*log10(1.5) = +1.7609
    ];
    for (const [watts, expected] of cases) {
      const cfg = buildInputConfig({ ...base, txPower: watts });
      expect(cfg).toContain(`Path.txpower ${expected}\n`);
    }
    // Edge cases: sub-watt QRPp clamped to P.533 lower bound (-30.0 dB(1 kW)),
    // 999 W avoids "-0.0", non-positive/NaN falls back to 100 W (-10.0 dB(1 kW)).
    expect(buildInputConfig({ ...base, txPower: 0.1 })).toContain('Path.txpower -30.0\n');
    expect(buildInputConfig({ ...base, txPower: 0.5 })).toContain('Path.txpower -30.0\n');
    expect(buildInputConfig({ ...base, txPower: 999 })).toContain('Path.txpower 0.0\n');
    expect(buildInputConfig({ ...base, txPower: 0 })).toContain('Path.txpower -10.0\n');
    expect(buildInputConfig({ ...base, txPower: -5 })).toContain('Path.txpower -10.0\n');
    expect(buildInputConfig({ ...base, txPower: NaN })).toContain('Path.txpower -10.0\n');
  });

  it('threads requiredSNR into Path.SNRr, including digital-mode negative values', () => {
    // Mode decode thresholds arrive as requiredSNR (SSB 3, FT8 -20, WSPR -32
    // — see modeRequiredSNR in src/utils/propagationAdjust.js). Verified
    // empirically that the WASM accepts negative SNRr and raises BCR
    // monotonically as the threshold drops.
    expect(buildInputConfig(base)).toMatch(/Path\.SNRr 3/); // default = amateur SSB
    expect(buildInputConfig(base)).toMatch(/Path\.ManMadeNoise "RURAL"/);
    expect(buildInputConfig({ ...base, requiredSNR: -20 })).toMatch(/Path\.SNRr -20/);
    expect(buildInputConfig({ ...base, requiredSNR: -32 })).toMatch(/Path\.SNRr -32/);
  });

  it('remaps hour 0 → 24 to match ITURHFProp semantics (and REST wrapper)', () => {
    expect(buildInputConfig({ ...base, hour: 0 })).toMatch(/Path\.hour 24/);
    expect(buildInputConfig({ ...base, hour: 5 })).toMatch(/Path\.hour 5/);
  });

  it('requests RPT_BMUF in RptFileFormat so MUF lands in the output', () => {
    expect(buildInputConfig(base)).toMatch(/RptFileFormat\s+"[^"]*\bRPT_BMUF\b[^"]*"/);
  });

  it('requests RPT_ELE so take-off / elevation lands in the output', () => {
    expect(buildInputConfig(base)).toMatch(/RptFileFormat\s+"[^"]*\bRPT_ELE\b[^"]*"/);
  });

  it('defaults frequencies to the nine HF amateur bands', () => {
    const cfg = buildInputConfig(base);
    // Spot-check a couple: 7.1 MHz and 28.1 MHz should both appear
    expect(cfg).toMatch(/Path\.frequency .*7\.100/);
    expect(cfg).toMatch(/Path\.frequency .*28\.100/);
  });

  it('rejects out-of-range month', () => {
    expect(() => buildInputConfig({ ...base, month: 0 })).toThrow(/month must be 1-12/);
    expect(() => buildInputConfig({ ...base, month: 13 })).toThrow(/month must be 1-12/);
  });

  it('rejects non-finite coordinates', () => {
    expect(() => buildInputConfig({ ...base, txLat: NaN })).toThrow(/txLat.*finite/);
  });
});

// ── parseReport ─────────────────────────────────────────────────────────────

describe('parseReport', () => {
  it('parses the "Calculated Parameters" block via Column-name lookup', () => {
    // Realistic ITURHFProp output shape (header=TRUE default):
    // each requested RPT_* flag emits a "Column NN: NAME ..." line,
    // then comma-separated data rows under the Calculated Parameters block.
    const report = `
***********************
* HF Propagation Report
***********************

Column 01: Month
Column 02: Hour
Column 03: Frequency (MHz)
Column 04: BMUF - Path basic MUF (MHz)
Column 05: Pr - Median receiver power (dB)
Column 06: SNR - Signal-to-noise ratio (dB)
Column 07: BCR - Basic Circuit Reliability (%)

Calculated Parameters
   01,    17,   3.500,    18.40, -150.21,  -45.04,   0.00
   01,    17,   7.100,    18.40, -140.29,  -16.04,  42.30
   01,    17,  14.100,    18.40, -125.10,   22.15,  95.70
End Calculated Parameters
`;
    const parsed = parseReport(report);
    expect(parsed.frequencies).toHaveLength(3);
    expect(parsed.frequencies[0]).toEqual({ freq: 3.5, sdbw: -150.21, snr: -45.04, reliability: 0 });
    expect(parsed.frequencies[2].reliability).toBeCloseTo(95.7);
    expect(parsed.muf).toBeCloseTo(18.4);
  });

  it('picks up BMUF from the per-row data column when RPT_BMUF is requested', () => {
    const report = `
Column 01: Month
Column 02: Hour
Column 03: Frequency (MHz)
Column 04: BMUF - Path basic MUF (MHz)
Column 05: Pr - Median receiver power (dB)
Column 06: SNR - Signal-to-noise ratio (dB)
Column 07: BCR - Basic Circuit Reliability (%)
Calculated Parameters
   01,    12,  14.100,    21.30, -120.00,   10.00,  80.00
End Calculated Parameters
`;
    expect(parseReport(report).muf).toBeCloseTo(21.3);
  });

  it('falls back to a header-line MUF value when no Column header is present', () => {
    const report = `
Operational MUF: 18.4 MHz
Calculated Parameters
   01,    12,  14.100, -120.00,  10.00,  80.00
End Calculated Parameters
`;
    expect(parseReport(report).muf).toBeCloseTo(18.4);
  });

  it('returns empty frequencies on malformed or empty input', () => {
    expect(parseReport('').frequencies).toEqual([]);
    expect(parseReport('garbage text').frequencies).toEqual([]);
  });

  it('parses the lowercase ITURHFProp ele take-off angle column', () => {
    // Live WASM / ITURHFProp reports label Column NN as `ele`, not ELE/Elev.
    const report = `
Column 01: Month
Column 02: Hour
Column 03: Frequency (MHz)
Column 04: ele - Path minimum Rx elevation angle (deg)
Column 05: BMUF - Path basic MUF (MHz)
Column 06: Pr - Median receiver power (dB)
Column 07: SNR - Signal-to-noise ratio (dB)
Column 08: BCR - Basic Circuit Reliability (%)
Calculated Parameters
   01,    17,  14.100,   9.91,  21.15, -125.10,   22.15,  95.70
   01,    17,  21.100,   8.40,  21.15, -140.44,   -7.32,  12.00
End Calculated Parameters
`;
    const parsed = parseReport(report);
    expect(parsed.frequencies).toHaveLength(2);
    expect(parsed.frequencies[0].elevation).toBeCloseTo(9.91);
    expect(parsed.frequencies[1].elevation).toBeCloseTo(8.4);
    expect(parsed.frequencies[0].reliability).toBeCloseTo(95.7);
    expect(parsed.muf).toBeCloseTo(21.15);
  });

  it('parses ELE / Elev / Elevation column labels case-insensitively', () => {
    const report = `
Column 01: Month
Column 02: Hour
Column 03: Frequency (MHz)
Column 04: ELE - Path minimum Rx elevation angle (deg)
Column 05: Pr - Median receiver power (dB)
Column 06: SNR - Signal-to-noise ratio (dB)
Column 07: BCR - Basic Circuit Reliability (%)
Calculated Parameters
   01,    12,  14.100,  11.20, -120.00,   10.00,  80.00
End Calculated Parameters
`;
    expect(parseReport(report).frequencies[0].elevation).toBeCloseTo(11.2);
  });

  it('skips non-data lines inside the Calculated block (comments / dashes)', () => {
    const report = `
Calculated Parameters
-----------------
* comment line
   01,    17,   7.100, -140.29, -16.04,  42.30
End Calculated Parameters
`;
    expect(parseReport(report).frequencies).toHaveLength(1);
  });
});

// ── predict argument validation ─────────────────────────────────────────────

describe('predict argument validation', () => {
  const okParams = {
    txLat: 40,
    txLon: -74,
    rxLat: 51,
    rxLon: 0,
    year: 2025,
    month: 6,
    hour: 12,
    ssn: 100,
    txPower: 100,
  };

  it('rejects a missing createModule', async () => {
    await expect(
      predict({ createModule: null, params: okParams, dataFiles: [{ name: 'x', bytes: new Uint8Array() }] }),
    ).rejects.toThrow(/createModule/);
  });

  it('rejects an empty dataFiles array', async () => {
    await expect(predict({ createModule: vi.fn(), params: okParams, dataFiles: [] })).rejects.toThrow(/dataFiles/);
  });
});

// ── integration: real WASM + local data-local files ─────────────────────────
//
// Skipped when wasm-build/dist/ or data-local/ is absent (CI or fresh clone).
// When present, proves the full MEMFS-mount + callMain + parseReport path
// matches the Phase-A regression expectations (Atlanta→London midday Jan 2025).

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(HERE, '../../../wasm-build/dist/p533.mjs');
const DATA_DIR = resolve(HERE, '../../../wasm-build/data-local');
const INTEGRATION_FILES = ['ionos01.bin', 'COEFF01W.txt', 'P1239-3 Decile Factors.txt'];
const INTEGRATION_READY = existsSync(DIST) && INTEGRATION_FILES.every((n) => existsSync(resolve(DATA_DIR, n)));

describe.skipIf(!INTEGRATION_READY)('predict (integration)', () => {
  let createModule;
  afterAll(() => {
    createModule = null; // let GC drop the ~300 KB module
  });

  it('runs Atlanta→London Jan 2025 SSN 120 across five HF bands', async () => {
    const { default: factory } = await import(/* @vite-ignore */ DIST);
    createModule = factory;

    const dataFiles = await Promise.all(
      INTEGRATION_FILES.map(async (name) => ({ name, bytes: new Uint8Array(await readFile(resolve(DATA_DIR, name))) })),
    );

    // vitest+jsdom transforms `import.meta.url` inside the imported WASM loader
    // in a way that breaks Emscripten's default new URL(.wasm, import.meta.url)
    // resolution. Feed the raw bytes in via `wasmBinary` so the loader never
    // touches the URL path.
    const wasmPath = resolve(HERE, '../../../wasm-build/dist/p533.wasm');
    const wasmBinary = new Uint8Array(await readFile(wasmPath));
    const result = await predict({
      createModule,
      dataFiles,
      moduleOptions: { wasmBinary },
      params: {
        txLat: 33.749,
        txLon: -84.388,
        rxLat: 51.5074,
        rxLon: -0.1278,
        year: 2025,
        month: 1,
        hour: 17, // ~noon local over mid-Atlantic
        ssn: 120,
        txPower: 100,
        // Match the smoke-test-e2e scenario: 5 bands so the test stays fast.
        frequencies: [3.5, 7.1, 14.1, 21.1, 28.1],
      },
    });

    expect(result.engine).toBe('wasm-p533');
    expect(result.model).toBe('ITU-R P.533-14');
    expect(result.elapsed).toBeGreaterThan(0);
    expect(result.frequencies).toHaveLength(5);

    // Physics sanity & independent native ITURHFProp v14.3 reference
    // (100 W = -10.0 dB(1 kW), ISOTROPIC 0 dBi, RURAL noise, amateur SSB SNRr=3 dB):
    //  - 80m (3.5 MHz) midday over 7000 km: D-layer absorption crushes it (Pr -220.63 dBW, SNR -105.00 dB, BCR 0%)
    //  - 15m (21.1 MHz) at SSN 120 midday: strongest band by >80 dB (Pr -140.44 dBW, SNR -2.65 dB, BCR ~25%)
    //    with 0 dBi isotropic antennas. The old +15 dB / RESIDENTIAL defaults painted this 0%.
    const by = Object.fromEntries(result.frequencies.map((r) => [r.freq, r]));
    expect(by[3.5].reliability).toBeLessThan(20); // essentially closed
    expect(by[21.1].snr).toBeGreaterThan(by[3.5].snr + 80); // 15m far stronger than 80m
    expect(by[21.1].sdbw).toBeCloseTo(-140.44, 1); // native ITURHFProp v14.3 reference at 100 W
    expect(by[21.1].snr).toBeCloseTo(-2.65, 1); // RURAL noise, 100 W
    expect(by[21.1].reliability).toBeGreaterThan(10); // amateur SSB is no longer solid dark-red
    expect(by[21.1].reliability).toBeLessThan(50); // 100 W isotropic is still a modest opening
    expect(by[21.1].elevation).toBeGreaterThan(0); // WASM `ele` column parsed

    // Pr (dBW) should be negative and finite on every band
    for (const r of result.frequencies) {
      expect(Number.isFinite(r.sdbw)).toBe(true);
      expect(r.sdbw).toBeLessThan(0);
    }

    // BMUF should match the native ITURHFProp v14.3 reference (21.15 MHz) and
    // stay within a sensible HF MUF range.
    expect(Number.isFinite(result.muf)).toBe(true);
    expect(result.muf).toBeCloseTo(21.15, 1);
    expect(result.muf).toBeGreaterThan(3);
    expect(result.muf).toBeLessThan(60);
  }, 30000); // callMain over 5 bands takes ~30 ms locally; 30 s cap just in case

  // Doug n4hnhradio-ai's problem paths (issue #887, reopened 2026-04-24).
  // The Phase-A heuristic predicted these wrong. P.533 is supposed to be
  // physically correct here — these tests pin the behavior so we know if
  // future upstream changes regress it.

  it("Doug's Kuwait case: US → 9K2ES daytime 80m should be ~closed", async () => {
    const { default: factory } = await import(/* @vite-ignore */ DIST);
    const dataFiles = await Promise.all(
      INTEGRATION_FILES.map(async (name) => ({ name, bytes: new Uint8Array(await readFile(resolve(DATA_DIR, name))) })),
    );
    const wasmBinary = new Uint8Array(await readFile(resolve(HERE, '../../../wasm-build/dist/p533.wasm')));

    const result = await predict({
      createModule: factory,
      dataFiles,
      moduleOptions: { wasmBinary },
      params: {
        // US East Coast → Kuwait City — ~10,500 km, half in UTC daytime.
        txLat: 33.749, // Atlanta stand-in for US East
        txLon: -84.388,
        rxLat: 29.37, // Kuwait City
        rxLon: 47.98,
        year: 2025,
        month: 1,
        hour: 14, // 14 UTC = mid-afternoon Kuwait, morning US East — strong D-layer both ends
        ssn: 120,
        txPower: 100,
        frequencies: [3.5, 7.1, 14.1],
      },
    });

    const by = Object.fromEntries(result.frequencies.map((r) => [r.freq, r]));
    // Heuristic falsely showed 80m green on this path. P.533 should show it
    // as ~closed — D-layer absorption over 10,000 km of daytime path is brutal.
    // This is the concrete bug Doug flagged; the other bands are just sanity.
    expect(by[3.5].reliability).toBeLessThan(20);
    for (const r of result.frequencies) {
      expect(r.reliability).toBeGreaterThanOrEqual(0);
      expect(r.reliability).toBeLessThanOrEqual(99);
    }
  }, 30000);

  it("Doug's Fiji case: US → 3D2JK 30m opens ~06-15Z, closed rest of day", async () => {
    // On a US East → Yasawa Is. Fiji path (~12,500 km) the 30m band has a
    // distinct open window — US-night hours when the mid-Pacific path sees
    // minimal D-layer absorption. Outside that window 30m is effectively
    // dead. Doug flagged "30 red" on his HamClock, which was consistent
    // with checking during his daytime (18Z-03Z); the WASM engine agrees.
    // This test pins both halves of the pattern so a future coefficient or
    // build change that flattens one or the other doesn't slip through.
    const { default: factory } = await import(/* @vite-ignore */ DIST);
    const dataFiles = await Promise.all(
      INTEGRATION_FILES.map(async (name) => ({ name, bytes: new Uint8Array(await readFile(resolve(DATA_DIR, name))) })),
    );
    const wasmBinary = new Uint8Array(await readFile(resolve(HERE, '../../../wasm-build/dist/p533.wasm')));

    async function predictAt(hour, freq, requiredSNR = 3) {
      const r = await predict({
        createModule: factory,
        dataFiles,
        moduleOptions: { wasmBinary },
        params: {
          txLat: 33.749,
          txLon: -84.388,
          rxLat: -16.77,
          rxLon: 177.03,
          year: 2025,
          month: 1,
          hour,
          ssn: 120,
          txPower: 100,
          requiredSNR,
          frequencies: [freq],
        },
      });
      return r.frequencies[0];
    }

    // Closed hours (US evening/pre-dawn): 30m is absorbed hard.
    for (const hour of [0, 21]) {
      const f = await predictAt(hour, 10.1);
      expect(f.reliability).toBeLessThan(15);
      expect(f.snr).toBeLessThan(-80);
    }
    // Open-window hours (US night / Fiji dusk-to-dawn) at 100 W isotropic amateur SSB:
    // SNR -3.46 dB @ 09Z and -12.70 dB @ 12Z (>70 dB stronger than closed hours).
    const f9 = await predictAt(9, 10.1);
    const f12 = await predictAt(12, 10.1);
    expect(f9.snr).toBeCloseTo(-3.46, 1);
    expect(f12.snr).toBeCloseTo(-12.7, 1);
    expect(f9.reliability).toBeGreaterThan(10);
    expect(f9.reliability).toBeLessThan(40);
    expect(f12.reliability).toBeLessThan(20);

    // And the heuristic's original over-promise on 40m at 06Z: should not
    // come back as a near-certainty.
    const fortyAt6 = await predictAt(6, 7.1);
    expect(fortyAt6.snr).toBeCloseTo(-15.65, 1);
    expect(fortyAt6.reliability).toBeLessThan(85);
    expect(fortyAt6.reliability).toBeGreaterThanOrEqual(0);
  }, 60000); // 6 sequential predict calls — up the cap.

  it('digital FT8 mode (SNRr=-20 dB) opens 15m Atlanta→London and 30m US→Fiji at 100 W', async () => {
    const { default: factory } = await import(/* @vite-ignore */ DIST);
    const dataFiles = await Promise.all(
      INTEGRATION_FILES.map(async (name) => ({ name, bytes: new Uint8Array(await readFile(resolve(DATA_DIR, name))) })),
    );
    const wasmBinary = new Uint8Array(await readFile(resolve(HERE, '../../../wasm-build/dist/p533.wasm')));

    // Atlanta→London 17Z Jan 2025 SSN 120, 100 W FT8 (SNRr = -20 dB per modeRequiredSNR)
    const atlLon = await predict({
      createModule: factory,
      dataFiles,
      moduleOptions: { wasmBinary },
      params: {
        txLat: 33.749,
        txLon: -84.388,
        rxLat: 51.5074,
        rxLon: -0.1278,
        year: 2025,
        month: 1,
        hour: 17,
        ssn: 120,
        txPower: 100,
        requiredSNR: -20,
        frequencies: [3.5, 14.1, 21.1],
      },
    });
    const by = Object.fromEntries(atlLon.frequencies.map((r) => [r.freq, r]));
    expect(by[3.5].reliability).toBe(0); // 80m midday remains closed even for FT8
    expect(by[14.1].reliability).toBeGreaterThan(40);
    expect(by[14.1].reliability).toBeLessThan(85);
    expect(by[21.1].reliability).toBeGreaterThan(70);
    expect(by[21.1].reliability).toBeLessThan(99);

    // US→Fiji 30m (10.1 MHz) 100 W FT8: closed at 00Z/21Z, open at 09Z/12Z
    const fijiFt8 = async (hour) => {
      const r = await predict({
        createModule: factory,
        dataFiles,
        moduleOptions: { wasmBinary },
        params: {
          txLat: 33.749,
          txLon: -84.388,
          rxLat: -16.77,
          rxLon: 177.03,
          year: 2025,
          month: 1,
          hour,
          ssn: 120,
          txPower: 100,
          requiredSNR: -20,
          frequencies: [10.1],
        },
      });
      return r.frequencies[0];
    };
    expect((await fijiFt8(0)).reliability).toBe(0);
    expect((await fijiFt8(21)).reliability).toBe(0);
    expect((await fijiFt8(9)).reliability).toBeGreaterThan(80);
    expect((await fijiFt8(12)).reliability).toBeGreaterThan(50);
  }, 60000);

  it('Atlanta→London and NYC→Tokyo amateur charts are neither solid dark-red nor fully open', async () => {
    const { default: factory } = await import(/* @vite-ignore */ DIST);
    const wasmBinary = new Uint8Array(await readFile(resolve(HERE, '../../../wasm-build/dist/p533.wasm')));
    const loadMonth = async (month) => {
      const mm = String(month).padStart(2, '0');
      const names = [`ionos${mm}.bin`, `COEFF${mm}W.txt`, 'P1239-3 Decile Factors.txt'];
      if (!names.every((n) => existsSync(resolve(DATA_DIR, n)))) return null;
      return Promise.all(
        names.map(async (name) => ({ name, bytes: new Uint8Array(await readFile(resolve(DATA_DIR, name))) })),
      );
    };

    async function chart(params, dataFiles) {
      const out = {};
      for (const [mode, requiredSNR] of [
        ['SSB', 3],
        ['CW', -11],
        ['FT8', -20],
      ]) {
        const r = await predict({
          createModule: factory,
          dataFiles,
          moduleOptions: { wasmBinary },
          params: { ...params, txPower: 100, requiredSNR, frequencies: [3.5, 7.1, 10.1, 14.1, 18.1, 21.1, 24.9, 28.1] },
        });
        out[mode] = r.frequencies.map((f) => f.reliability);
      }
      return out;
    }

    const jan = await loadMonth(1);
    const atl = await chart(
      { txLat: 33.749, txLon: -84.388, rxLat: 51.5074, rxLon: -0.1278, year: 2025, month: 1, hour: 17, ssn: 120 },
      jan,
    );
    expect(Math.max(...atl.SSB)).toBeGreaterThan(10);
    expect(Math.max(...atl.SSB)).toBeLessThan(90);
    expect(atl.SSB.filter((x) => x < 1).length).toBeGreaterThan(0);
    expect(Math.max(...atl.CW)).toBeGreaterThan(Math.max(...atl.SSB));
    expect(Math.max(...atl.FT8)).toBeGreaterThan(Math.max(...atl.CW));
    expect(Math.max(...atl.FT8)).toBeLessThan(99);

    const dec = await loadMonth(12);
    if (dec) {
      const nyc = await chart(
        { txLat: 40.7128, txLon: -74.006, rxLat: 35.6762, rxLon: 139.6503, year: 2025, month: 12, hour: 12, ssn: 24 },
        dec,
      );
      expect(Math.max(...nyc.SSB)).toBeLessThan(50);
      expect(Math.max(...nyc.CW)).toBeGreaterThan(Math.max(...nyc.SSB));
      expect(Math.max(...nyc.FT8)).toBeGreaterThan(40);
      expect(nyc.FT8.filter((x) => x > 90).length).toBe(0);
    }
  }, 60000);

  it('reproduces exact 30.0 dB Pr/SNR shift between 100 W (-10 dB(1 kW)) and 100 kW (+20 dB(1 kW)) while preserving MUF', async () => {
    const { default: factory } = await import(/* @vite-ignore */ DIST);
    const dataFiles = await Promise.all(
      INTEGRATION_FILES.map(async (name) => ({ name, bytes: new Uint8Array(await readFile(resolve(DATA_DIR, name))) })),
    );
    const wasmBinary = new Uint8Array(await readFile(resolve(HERE, '../../../wasm-build/dist/p533.wasm')));
    const basePath = {
      txLat: 33.749,
      txLon: -84.388,
      rxLat: 51.5074,
      rxLon: -0.1278,
      year: 2025,
      month: 1,
      hour: 17,
      ssn: 120,
      frequencies: [3.5, 7.1, 14.1, 21.1, 28.1],
    };

    const at100W = await predict({
      createModule: factory,
      dataFiles,
      moduleOptions: { wasmBinary },
      params: { ...basePath, txPower: 100 },
    });
    const at100kW = await predict({
      createModule: factory,
      dataFiles,
      moduleOptions: { wasmBinary },
      params: { ...basePath, txPower: 100000 },
    });

    // MUF is purely ionospheric and must remain invariant to transmitter power
    expect(at100W.muf).toBeCloseTo(21.15, 1);
    expect(at100kW.muf).toBeCloseTo(at100W.muf, 2);

    // Every frequency row must shift by exactly +30.0 dB in Pr and SNR
    for (let i = 0; i < at100W.frequencies.length; i++) {
      expect(at100kW.frequencies[i].sdbw - at100W.frequencies[i].sdbw).toBeCloseTo(30.0, 1);
      expect(at100kW.frequencies[i].snr - at100W.frequencies[i].snr).toBeCloseTo(30.0, 1);
    }
  }, 30000);
});
