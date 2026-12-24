'use strict';
/**
 * NASA Dial-A-Moon client.
 *
 * The old hourly JSON API at svs.gsfc.nasa.gov/api/dialamoon/ now 301s to the
 * science.nasa.gov SVS HTML index, so response.json() failed and the Lunar
 * panel / 3D globe lost the moon. NASA's current Dial-A-Moon app publishes:
 *   - a manifest of yearly files and frame-set paths
 *   - one JSON table per year (hourly phase, age, diameter, distance)
 *   - 730×730 JPEG frames on assets.science.nasa.gov
 *
 * Yearly tables are ~2 MB, so they are cached separately from the 1-hour
 * moon image/metadata cache in the space-weather routes.
 */

const { toNasaHttpsUrl } = require('./nasaImageUrl');

const DIAL_A_MOON_APP = 'https://science.nasa.gov/specials/apps/dial-a-moon/';
const MANIFEST_URL = `${DIAL_A_MOON_APP}jsons/manifest.json`;
const META_TIMEOUT_MS = 15000;
const IMAGE_TIMEOUT_MS = 20000;
const YEAR_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const NEAREST_TOLERANCE_MS = 30 * 60 * 1000;

const MONTHS = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

function parseMoonTime(value) {
  const text = String(value || '').trim();

  const svsMatch = text.match(/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4}) (\d{2}):(\d{2})(?::(\d{2}))? (?:UT|UTC)$/);
  if (svsMatch) {
    const [, day, monthName, year, hour, minute, second = '0'] = svsMatch;
    if (!Object.prototype.hasOwnProperty.call(MONTHS, monthName)) return null;
    return Date.UTC(Number(year), MONTHS[monthName], Number(day), Number(hour), Number(minute), Number(second), 0);
  }

  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (isoMatch) {
    const [year, month, day, hour, minute, second] = isoMatch.slice(1).map((part) => Number(part ?? 0));
    return Date.UTC(year, month - 1, day, hour, minute, second, 0);
  }

  return null;
}

function formatFrameFilename(pattern, frameNumber) {
  return String(pattern || 'moon.%04d.jpg').replace(/%0?(\d*)d/g, (_match, width) => {
    const padding = Number(width || 0);
    return String(frameNumber).padStart(padding, '0');
  });
}

function joinUrl(...parts) {
  return parts
    .filter((part) => typeof part === 'string' && part.length > 0)
    .map((part, index) => {
      if (index === 0) return part.replace(/\/+$/, '');
      return part.replace(/^\/+|\/+$/g, '');
    })
    .join('/');
}

function resolveNasaUrl(path, base = DIAL_A_MOON_APP) {
  if (typeof path !== 'string' || !path) return null;
  let parsed;
  try {
    parsed = new URL(path, base);
  } catch {
    return null;
  }
  return toNasaHttpsUrl(parsed.toString());
}

function findNearestRow(rows, selectedMs) {
  if (!rows.length) return null;

  let low = 0;
  let high = rows.length - 1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (rows[mid].timeMs <= selectedMs) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const before = rows[high] || null;
  const after = rows[low] || null;

  if (before && after) {
    return after.timeMs - selectedMs <= selectedMs - before.timeMs ? after : before;
  }

  return before || after;
}

function normalizeYearEntry(entry) {
  if (typeof entry === 'string') {
    return { data: entry, images: null };
  }
  return entry;
}

function imageUrlFor(row, manifest) {
  const rawImage = row.raw?.images?.north;
  if (typeof rawImage === 'string') {
    const url = resolveNasaUrl(rawImage);
    if (!url) throw new Error(`Rejected non-NASA URL: '${rawImage}'`);
    return url;
  }
  if (rawImage && typeof rawImage.url === 'string') {
    const url = resolveNasaUrl(rawImage.url);
    if (!url) throw new Error(`Rejected non-NASA URL: '${rawImage.url}'`);
    return url;
  }

  const imageConfig = row.yearConfig?.images?.north;
  if (!imageConfig) {
    throw new Error('No north-up Moon image pattern is configured for this Dial-A-Moon year');
  }
  if (imageConfig.url) {
    const url = resolveNasaUrl(imageConfig.url);
    if (!url) throw new Error(`Rejected non-NASA URL: '${imageConfig.url}'`);
    return url;
  }

  const frameBaseUrl = resolveNasaUrl(manifest.frameBaseUrl);
  if (!frameBaseUrl) throw new Error(`Rejected non-NASA frame base URL: '${manifest.frameBaseUrl}'`);

  const filename = formatFrameFilename(imageConfig.itemFilename, row.frameNumber);
  const built = joinUrl(frameBaseUrl, imageConfig.frameSetPath, '_jcr_content/items', filename);
  const url = resolveNasaUrl(built);
  if (!url) throw new Error(`Rejected non-NASA URL: '${built}'`);
  return url;
}

function looksLikeJson(text) {
  const trimmed = String(text || '').trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[');
}

function looksLikeImage(buffer, contentType) {
  if (typeof contentType === 'string' && contentType.toLowerCase().startsWith('image/')) return true;
  if (!buffer || buffer.length < 3) return false;
  // JPEG SOI, PNG signature, GIF header
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e) return true;
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) return true;
  return false;
}

function assertNasaResponseUrl(response, requestedUrl) {
  const finalUrl = response?.url || requestedUrl;
  if (!toNasaHttpsUrl(finalUrl)) {
    throw new Error(`Rejected non-NASA redirect target: '${finalUrl}'`);
  }
}

async function fetchNasaJson(fetchFn, url, timeoutMs) {
  const safeUrl = resolveNasaUrl(url);
  if (!safeUrl) throw new Error(`Rejected non-NASA URL: '${url}'`);

  const response = await fetchFn(safeUrl, { signal: AbortSignal.timeout(timeoutMs) });
  assertNasaResponseUrl(response, safeUrl);
  if (!response.ok) throw new Error(`Dial-A-Moon API returned ${response.status}`);

  const text = await response.text();
  if (!looksLikeJson(text)) {
    throw new Error(`Dial-A-Moon returned non-JSON from ${safeUrl}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Dial-A-Moon JSON parse failed: ${error.message}`);
  }
}

function createDialAMoonClient({ fetch: fetchFn, now = () => new Date() } = {}) {
  if (typeof fetchFn !== 'function') {
    throw new Error('createDialAMoonClient requires fetch');
  }

  let manifestCache = { data: null, timestamp: 0 };
  const yearCache = new Map();

  async function loadManifest() {
    if (manifestCache.data && Date.now() - manifestCache.timestamp < YEAR_CACHE_TTL_MS) {
      return manifestCache.data;
    }
    const data = await fetchNasaJson(fetchFn, MANIFEST_URL, META_TIMEOUT_MS);
    if (!data || typeof data !== 'object' || !data.years || typeof data.years !== 'object') {
      throw new Error('Dial-A-Moon manifest is missing yearly entries');
    }
    manifestCache = { data, timestamp: Date.now() };
    return data;
  }

  async function loadYearRows(year, manifest) {
    const cached = yearCache.get(year);
    if (cached && Date.now() - cached.timestamp < YEAR_CACHE_TTL_MS) {
      return cached.rows;
    }

    const yearConfig = normalizeYearEntry(manifest.years[year] || manifest.years[String(year)]);
    if (!yearConfig?.data) return [];

    const dataUrl = resolveNasaUrl(yearConfig.data);
    if (!dataUrl) throw new Error(`Rejected non-NASA URL: '${yearConfig.data}'`);

    const rawRows = await fetchNasaJson(fetchFn, dataUrl, META_TIMEOUT_MS);
    if (!Array.isArray(rawRows)) {
      throw new Error(`Dial-A-Moon year ${year} data is not an array`);
    }

    const rows = rawRows
      .map((row, index) => {
        const timeMs = parseMoonTime(row?.time);
        if (timeMs === null) {
          throw new Error(`Invalid moon time in ${dataUrl}: ${row?.time}`);
        }
        return {
          raw: row,
          timeMs,
          yearConfig,
          frameNumber: Number.isInteger(row.frame) && row.frame > 0 ? row.frame : index + 1,
        };
      })
      .sort((a, b) => a.timeMs - b.timeMs);

    yearCache.set(year, { rows, timestamp: Date.now() });
    return rows;
  }

  async function resolveCurrent() {
    const selectedMs = now().getTime();
    const manifest = await loadManifest();
    const selectedYear = new Date(selectedMs).getUTCFullYear();
    const years = [selectedYear - 1, selectedYear, selectedYear + 1];
    const rowGroups = await Promise.all(
      years.map((year) => (manifest.years[year] || manifest.years[String(year)] ? loadYearRows(year, manifest) : [])),
    );
    const rows = rowGroups.flat().sort((a, b) => a.timeMs - b.timeMs);
    const nearest = findNearestRow(rows, selectedMs);
    if (!nearest || Math.abs(nearest.timeMs - selectedMs) > NEAREST_TOLERANCE_MS) {
      throw new Error('No Dial-A-Moon frame is available for the current hour');
    }

    const raw = nearest.raw || {};
    return {
      meta: {
        phase: raw.phase ?? null,
        age: raw.age ?? null,
        diameter: raw.diameter ?? null,
        distance: raw.distance ?? null,
      },
      imageUrl: imageUrlFor(nearest, manifest),
      timeMs: nearest.timeMs,
      frameNumber: nearest.frameNumber,
    };
  }

  async function fetchCurrent() {
    const resolved = await resolveCurrent();
    const imgResponse = await fetchFn(resolved.imageUrl, { signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) });
    assertNasaResponseUrl(imgResponse, resolved.imageUrl);
    if (!imgResponse.ok) throw new Error(`Moon image fetch returned ${imgResponse.status}`);

    const buffer = Buffer.from(await imgResponse.arrayBuffer());
    const contentType = imgResponse.headers.get('content-type') || 'image/jpeg';
    if (!looksLikeImage(buffer, contentType)) {
      throw new Error('Moon image fetch returned a non-image response');
    }

    return {
      meta: resolved.meta,
      buffer,
      contentType: contentType.toLowerCase().startsWith('image/') ? contentType : 'image/jpeg',
      imageUrl: resolved.imageUrl,
    };
  }

  return {
    fetchCurrent,
    resolveCurrent,
    loadManifest,
  };
}

module.exports = {
  DIAL_A_MOON_APP,
  MANIFEST_URL,
  META_TIMEOUT_MS,
  IMAGE_TIMEOUT_MS,
  parseMoonTime,
  formatFrameFilename,
  findNearestRow,
  resolveNasaUrl,
  imageUrlFor,
  looksLikeJson,
  looksLikeImage,
  createDialAMoonClient,
};
