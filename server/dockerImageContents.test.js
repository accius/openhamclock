/**
 * Guard: the production Docker image is a slim copy of the repo. Every local
 * file the server require()s, plus runtime assets it reads from outside
 * server/, must be listed in the production-stage COPY instructions.
 *
 * Staging deploys started crashing after the flare-floor module landed in
 * src/utils/flareAbsorption.js because the Dockerfile copied only src/server
 * and themes.css from src/. This test fails if that class of miss returns.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

const RUNTIME_ROOT_FILES = ['server.js', 'config.js'];
const RUNTIME_DIRS = ['server', 'src/server'];

function readDockerfile() {
  return fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
}

/** Production-stage COPY sources, excluding --from=builder artifacts. */
function productionCopySources(dockerfile) {
  const stageMatch = dockerfile.split(/^FROM\s+/m).find((block) => /^node:22-alpine AS production\b/.test(block));
  expect(stageMatch, 'Dockerfile must have a production stage').toBeTruthy();

  const sources = [];
  for (const rawLine of stageMatch.split('\n')) {
    const line = rawLine.replace(/#.*$/, '').trim();
    const m = line.match(/^COPY\s+(.*)$/);
    if (!m) continue;
    const tokens = m[1].split(/\s+/).filter(Boolean);
    if (tokens.some((t) => t.startsWith('--from='))) continue;
    const paths = tokens.filter((t) => !t.startsWith('--'));
    if (paths.length < 2) continue;
    sources.push(...paths.slice(0, -1));
  }
  return sources;
}

function copyCovers(relPath, sources) {
  const normalized = relPath.replace(/\\/g, '/');
  return sources.some((src) => {
    const pattern = src.replace(/\\/g, '/').replace(/^\.\//, '');
    if (pattern.includes('*')) {
      const re = new RegExp(`^${pattern.replace(/\./g, '\\.').replace(/\*/g, '[^/]*')}$`);
      return re.test(normalized);
    }
    const trimmed = pattern.replace(/\/$/, '');
    return normalized === trimmed || normalized.startsWith(`${trimmed}/`);
  });
}

function listRuntimeJsFiles() {
  const files = RUNTIME_ROOT_FILES.map((f) => path.join(ROOT, f));
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(js|cjs|mjs)$/.test(ent.name) && !ent.name.endsWith('.test.js')) files.push(full);
    }
  };
  for (const dir of RUNTIME_DIRS) walk(path.join(ROOT, dir));
  return files;
}

function resolveLocalRequire(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [base, `${base}.js`, `${base}.json`, `${base}.cjs`, `${base}.mjs`, path.join(base, 'index.js')];
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile()) || null;
}

function collectRequiredLocalFiles() {
  const reqRe = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  const required = new Map();
  const queue = listRuntimeJsFiles();
  const seen = new Set();

  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const src = fs.readFileSync(file, 'utf8');
    let match;
    while ((match = reqRe.exec(src))) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue;
      const resolved = resolveLocalRequire(file, spec);
      expect(resolved, `${path.relative(ROOT, file)} requires ${spec}`).toBeTruthy();
      const rel = path.relative(ROOT, resolved).replace(/\\/g, '/');
      if (!required.has(rel)) required.set(rel, path.relative(ROOT, file).replace(/\\/g, '/'));
      if (/\.(js|cjs|mjs)$/.test(resolved)) queue.push(resolved);
    }
  }
  return required;
}

describe('production Docker image includes server runtime files', () => {
  const dockerfile = readDockerfile();
  const sources = productionCopySources(dockerfile);

  it('copies every local module the server require()s', () => {
    const required = collectRequiredLocalFiles();
    const missing = [...required.entries()]
      .filter(([rel]) => !copyCovers(rel, sources))
      .map(([rel, from]) => `${rel} (required by ${from})`);
    expect(missing).toEqual([]);
  });

  it('copies src/utils/flareAbsorption.js with --link', () => {
    expect(dockerfile).toMatch(/COPY --link src\/utils\/flareAbsorption\.js \.\/src\/utils\/flareAbsorption\.js/);
    expect(fs.existsSync(path.join(ROOT, 'src/utils/flareAbsorption.js'))).toBe(true);
  });

  it('copies src/utils/takeoffAngle.js with --link', () => {
    expect(dockerfile).toMatch(/COPY --link src\/utils\/takeoffAngle\.js \.\/src\/utils\/takeoffAngle\.js/);
    expect(fs.existsSync(path.join(ROOT, 'src/utils/takeoffAngle.js'))).toBe(true);
  });

  it('lets CommonJS require() load the ESM takeoffAngle module', () => {
    const mod = require('../src/utils/takeoffAngle.js');
    expect(typeof mod.takeoffAngleDeg).toBe('function');
    expect(mod.takeoffAngleDeg(3000, 14)).toBeGreaterThan(0);
  });

  it('copies themes.css, which the solar badge reads at runtime', () => {
    expect(copyCovers('src/styles/themes.css', sources)).toBe(true);
  });

  it('lets CommonJS require() load the ESM flareAbsorption module', () => {
    const mod = require('../src/utils/flareAbsorption.js');
    expect(typeof mod.flareAffectedHafMhz).toBe('function');
    expect(mod.flareAffectedHafMhz(0, 0, 12, 6, 1e-5)).toBeGreaterThan(0);
  });
});
