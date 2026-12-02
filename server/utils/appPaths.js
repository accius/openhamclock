/**
 * Resolve where OpenHamClock reads bundled files from and where it writes.
 *
 * In a normal checkout both are the repo root. Inside a single-file
 * executable built with @yao-pkg/pkg, the code and bundled assets live in
 * pkg's read-only virtual filesystem (/snapshot/... or C:\snapshot\...), so
 * everything the server writes — .env, config.json, data/ — has to go to a
 * real directory instead: the folder containing the executable.
 *
 * OPENHAMCLOCK_HOME overrides the writable folder in both cases, so a
 * container can keep everything the server writes on one mounted volume.
 */

const path = require('path');

/**
 * @param {object} opts
 * @param {string} opts.moduleDir - __dirname of the module that owns the repo root (server/)
 * @param {boolean} [opts.packaged] - true when running inside a pkg executable (process.pkg)
 * @param {string} [opts.execPath] - process.execPath
 * @param {object} [opts.env] - process.env
 * @returns {{ ASSET_DIR: string, ROOT_DIR: string, IS_PACKAGED: boolean }}
 *   ASSET_DIR — bundled, read-only files (dist/, public/, package.json, .env.example)
 *   ROOT_DIR  — writable home (.env, config.json, data/); OPENHAMCLOCK_HOME when set, else
 *               ASSET_DIR in a checkout or the executable's folder when packaged
 */
function resolveAppDirs({ moduleDir, packaged = false, execPath = '', env = {} }) {
  const ASSET_DIR = path.join(moduleDir, '..');
  const home = (env.OPENHAMCLOCK_HOME || '').trim();
  const fallback = packaged ? path.dirname(execPath) : ASSET_DIR;
  return { ASSET_DIR, ROOT_DIR: home ? path.resolve(home) : fallback, IS_PACKAGED: packaged };
}

module.exports = { resolveAppDirs };
