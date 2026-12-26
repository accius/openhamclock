// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildInputConfig } from '../src/services/p533/predict.js';

const require = createRequire(import.meta.url);

// Independent mathematical reference table:
// P_dB(1 kW) = 10 * log10(P_W / 1000) = P_dBW - 30
// ITU-R P.533-14 (P533.h / ValidatePath.c): valid range is -30.0 to +60.0 dB(1 kW).
const REFERENCE_CASES = [
  { watts: 1, expectedExact: -30.0, formatted: '-30.0' },
  { watts: 5, expectedExact: -23.010299956639813, formatted: '-23.0' },
  { watts: 10, expectedExact: -20.0, formatted: '-20.0' },
  { watts: 50, expectedExact: -13.010299956639813, formatted: '-13.0' },
  { watts: 100, expectedExact: -10.0, formatted: '-10.0' },
  { watts: 500, expectedExact: -3.010299956639813, formatted: '-3.0' },
  { watts: 1000, expectedExact: 0.0, formatted: '0.0' },
  { watts: 1500, expectedExact: 1.7609125905568124, formatted: '1.8' },
];

const BASE_PARAMS = {
  txLat: 40.0,
  txLon: -75.0,
  rxLat: 51.0,
  rxLon: 0.0,
  year: 2025,
  month: 6,
  hour: 12,
  ssn: 100,
};

describe('iturhfprop-service power unit conversion (issue #1282)', () => {
  const { generateInputFile, wattsToDbKw } = require('./server.js');

  it('converts watts to dB(1 kW) matching independent mathematical references', () => {
    for (const { watts, expectedExact } of REFERENCE_CASES) {
      const actual = wattsToDbKw(watts);
      expect(actual).toBeCloseTo(expectedExact, 10);
      // Verify exact 30 dB offset relative to dBW
      const dBW = 10 * Math.log10(watts);
      expect(dBW - actual).toBeCloseTo(30.0, 10);
      // Verify within ITU-R P.533 ValidatePath.c bounds [-30, +60] dB(1 kW)
      expect(actual).toBeGreaterThanOrEqual(-30.0);
      expect(actual).toBeLessThanOrEqual(60.0);
    }
  });

  it('emits Path.txpower in dB(1 kW) in generateInputFile across QRP to legal-limit powers', () => {
    for (const { watts, formatted } of REFERENCE_CASES) {
      const input = generateInputFile({ ...BASE_PARAMS, txPower: watts });
      expect(input).toContain(`Path.txpower ${formatted}\n`);
    }
  });

  it('defaults txPower to 100 W (-10.0 dB(1 kW)) when omitted', () => {
    const input = generateInputFile(BASE_PARAMS);
    expect(input).toContain('Path.txpower -10.0\n');
    expect(input).not.toContain('Path.txpower 20.0\n');
  });

  it('clamps sub-watt / excessive powers to P.533 bounds and handles invalid inputs safely', () => {
    expect(generateInputFile({ ...BASE_PARAMS, txPower: 0.1 })).toContain('Path.txpower -30.0\n');
    expect(generateInputFile({ ...BASE_PARAMS, txPower: 0.5 })).toContain('Path.txpower -30.0\n');
    expect(generateInputFile({ ...BASE_PARAMS, txPower: 1e12 })).toContain('Path.txpower 60.0\n');
    expect(generateInputFile({ ...BASE_PARAMS, txPower: 999 })).toContain('Path.txpower 0.0\n');
    expect(generateInputFile({ ...BASE_PARAMS, txPower: 0 })).toContain('Path.txpower -10.0\n');
    expect(generateInputFile({ ...BASE_PARAMS, txPower: -5 })).toContain('Path.txpower -10.0\n');
    expect(generateInputFile({ ...BASE_PARAMS, txPower: NaN })).toContain('Path.txpower -10.0\n');
  });

  it('matches src/services/p533/predict.js buildInputConfig Path.txpower across all powers', () => {
    for (const { watts, formatted } of REFERENCE_CASES) {
      const serverInput = generateInputFile({ ...BASE_PARAMS, txPower: watts });
      const wasmInput = buildInputConfig({ ...BASE_PARAMS, txPower: watts });
      const serverLine = serverInput.split('\n').find((l) => l.startsWith('Path.txpower '));
      const wasmLine = wasmInput.split('\n').find((l) => l.startsWith('Path.txpower '));
      expect(serverLine).toBe(`Path.txpower ${formatted}`);
      expect(wasmLine).toBe(serverLine);
    }
  });
});

describe('iturhfprop-service isolated HTTP validation', () => {
  let tmpDir;
  let capturePath;
  let server;
  let baseUrl;
  const origBinary = process.env.ITURHFPROP_PATH;

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'ohc-iturhfprop-test-'));
    capturePath = join(tmpDir, 'captured.jsonl');
    // Minimal mock ITURHFProp runner: reads the generated input file, records
    // the exact Path.txpower line, and writes a P.533-formatted report whose
    // Pr/SNR shifts linearly with Path.txpower (1 dB per dB) per ITU-R P.533.
    const mockScript = join(tmpDir, 'mock-iturhfprop.cjs');
    writeFileSync(
      mockScript,
      `const fs = require('fs');
const [inputPath, outputPath] = process.argv.slice(2);
const text = fs.readFileSync(inputPath, 'utf8');
const line = text.split('\\n').find((l) => l.startsWith('Path.txpower ')) || '';
const m = line.match(/^Path\\.txpower\\s+([-\\d.]+)/);
const txpower = m ? parseFloat(m[1]) : 0;
fs.appendFileSync(${JSON.stringify(capturePath)}, JSON.stringify({ line, txpower }) + '\\n', 'utf8');
const freqs = (text.match(/^Path\\.frequency\\s+(.+)$/m)?.[1] || '14.100').split(',').map((s) => parseFloat(s.trim()));
// Reference path loss at 0 dB(1 kW) gives Pr = -100 dBW, SNR = 30 dB
const rows = freqs.map((f) => {
  const pr = (-100 + txpower).toFixed(2);
  const snr = (30 + txpower).toFixed(2);
  const bcr = txpower >= -20 ? '85.00' : '40.00';
  return ' 6, 12, ' + f.toFixed(3) + ', ' + pr + ', ' + snr + ', ' + bcr;
});
const report = [
  'Column 1: Month',
  'Column 2: Hour',
  'Column 3: Frequency',
  'Column 4: Pr',
  'Column 5: SNR',
  'Column 6: BCR',
  'Calculated Parameters',
  ...rows,
].join('\\n');
fs.writeFileSync(outputPath, report, 'utf8');
`,
      'utf8',
    );

    process.env.ITURHFPROP_PATH = `"${process.execPath}" "${mockScript}"`;
    delete require.cache[require.resolve('./server.js')];
    const { app } = require('./server.js');

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (origBinary === undefined) {
      delete process.env.ITURHFPROP_PATH;
    } else {
      process.env.ITURHFPROP_PATH = origBinary;
    }
    delete require.cache[require.resolve('./server.js')];
    if (tmpDir) {
      rmSync(tmpDir, { recursive: true, force: true });
    }
    rmSync('/tmp/test_input.txt', { force: true });
    rmSync('/tmp/test_output.txt', { force: true });
  });

  it('passes -10.0 dB(1 kW) for 100 W and 0.0 dB(1 kW) for 1000 W through /api/bands', async () => {
    writeFileSync(capturePath, '', 'utf8');
    const res100 = await fetch(
      `${baseUrl}/api/bands?txLat=40&txLon=-75&rxLat=51&rxLon=0&month=6&hour=12&ssn=100&txPower=100`,
    );
    expect(res100.status).toBe(200);
    const body100 = await res100.json();
    expect(body100.bands['20m'].sdbw).toBeCloseTo(-110, 1);
    expect(body100.bands['20m'].snr).toBeCloseTo(20, 1);

    const res1000 = await fetch(
      `${baseUrl}/api/bands?txLat=40&txLon=-75&rxLat=51&rxLon=0&month=6&hour=12&ssn=100&txPower=1000`,
    );
    expect(res1000.status).toBe(200);
    const body1000 = await res1000.json();
    // 1000 W vs 100 W must produce exactly +10 dB higher Pr and SNR
    expect(body1000.bands['20m'].sdbw - body100.bands['20m'].sdbw).toBeCloseTo(10, 1);
    expect(body1000.bands['20m'].snr - body100.bands['20m'].snr).toBeCloseTo(10, 1);

    const captured = readFileSync(capturePath, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(captured.slice(-2).map((c) => c.line)).toEqual(['Path.txpower -10.0', 'Path.txpower 0.0']);
  });

  it('passes -23.0 dB(1 kW) for 5 W QRP through /api/predict', async () => {
    const res5 = await fetch(
      `${baseUrl}/api/predict?txLat=40&txLon=-75&rxLat=51&rxLon=0&month=6&hour=12&ssn=100&txPower=5&frequencies=14.1`,
    );
    expect(res5.status).toBe(200);
    const body5 = await res5.json();
    expect(body5.frequencies).toHaveLength(1);
    expect(body5.frequencies[0].sdbw).toBeCloseTo(-123.0, 1);
    expect(body5.frequencies[0].snr).toBeCloseTo(7.0, 1);
  });

  it('uses Path.txpower -10.0 (100 W in dB(1 kW)) in /api/diag test input', async () => {
    const res = await fetch(`${baseUrl}/api/diag`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.testRun.inputFile).toContain('Path.txpower -10.0');
    expect(body.testRun.inputFile).not.toContain('Path.txpower 20.0');
  });
});

describe('iturhfprop-service amateur defaults and ele parser', () => {
  const { generateInputFile, parseOutputFile } = require('./server.js');

  it('defaults Path.SNRr to amateur SSB and ManMadeNoise to RURAL', () => {
    const input = generateInputFile(BASE_PARAMS);
    expect(input).toContain('Path.SNRr 3\n');
    expect(input).toContain('Path.ManMadeNoise "RURAL"');
    expect(input).toContain('RPT_ELE');
    expect(input).not.toContain('Path.SNRr 15\n');
    expect(input).not.toContain('Path.ManMadeNoise "RESIDENTIAL"');
  });

  it('parses the lowercase ele take-off angle column', () => {
    const reportPath = join(tmpdir(), `ohc-ele-${Date.now()}.txt`);
    writeFileSync(
      reportPath,
      [
        'Column 01: Month',
        'Column 02: Hour',
        'Column 03: Frequency (MHz)',
        'Column 04: ele - Path minimum Rx elevation angle (deg)',
        'Column 05: BMUF - Path basic MUF (MHz)',
        'Column 06: Pr - Median receiver power (dB)',
        'Column 07: SNR - Signal-to-noise ratio (dB)',
        'Column 08: BCR - Basic Circuit Reliability (%)',
        'Calculated Parameters',
        ' 01, 17, 14.100, 9.91, 21.15, -125.10, 22.15, 95.70',
        'End Calculated Parameters',
      ].join('\n'),
    );
    const parsed = parseOutputFile(reportPath);
    rmSync(reportPath, { force: true });
    expect(parsed.frequencies).toHaveLength(1);
    expect(parsed.frequencies[0].elevation).toBeCloseTo(9.91);
    expect(parsed.frequencies[0].reliability).toBeCloseTo(95.7);
    expect(parsed.muf).toBeCloseTo(21.15);
  });
});
