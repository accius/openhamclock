/**
 * ARRL Special Event Stations listing parser.
 *
 * ARRL publishes upcoming special-event stations only as HTML search pages
 * (https://www.arrl.org/special_events/search). There is no stable public
 * JSON/RSS feed. This module turns those listing pages into a capped,
 * normalised list the dashboard can cache.
 *
 * Listing item shape (CakePHP):
 *   <h3><span>12/27/2026 | </span> Event title </h3>
 *   <p><B>Dec 27, 1700Z-2100Z, WE7GV</B>, City, ST. Sponsor. freqs. …</p>
 */

const MAX_EVENTS = 200;
const MAX_PAGES = 8;
const TITLE_MAX = 160;
const TEXT_MAX = 240;
const FREQ_MAX = 80;

const MONTHS = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripTags(s) {
  return decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(s, n) {
  const t = String(s || '').trim();
  return t.length > n ? t.slice(0, n) : t;
}

function parseListingDate(span) {
  const m = String(span || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const month = Number(m[1]) - 1;
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return Date.UTC(year, month, day, 0, 0, 0);
}

function parseZuluRange(bold, listingMs) {
  const text = stripTags(bold);
  const times = text.match(/(\d{4})Z\s*-\s*(\d{4})Z/i);
  const startZ = times ? times[1] : '0000';
  const endZ = times ? times[2] : '2359';
  const startH = Number(startZ.slice(0, 2));
  const startM = Number(startZ.slice(2, 4));
  const endH = Number(endZ.slice(0, 2));
  const endM = Number(endZ.slice(2, 4));

  const listing = Number.isFinite(listingMs) ? new Date(listingMs) : new Date();
  const year = listing.getUTCFullYear();

  const range = text.match(/([A-Za-z]{3})\s+(\d{1,2})(?:\s*-\s*(?:([A-Za-z]{3})\s+)?(\d{1,2}))?/);
  let startMonth = listing.getUTCMonth();
  let startDay = listing.getUTCDate();
  let endMonth = startMonth;
  let endDay = startDay;
  if (range) {
    const sm = MONTHS[range[1].slice(0, 3).toLowerCase()];
    if (sm != null) startMonth = sm;
    startDay = Number(range[2]) || startDay;
    if (range[4]) {
      const em = range[3] ? MONTHS[range[3].slice(0, 3).toLowerCase()] : startMonth;
      if (em != null) endMonth = em;
      endDay = Number(range[4]) || endDay;
    } else {
      endMonth = startMonth;
      endDay = startDay;
    }
  }

  let startYear = year;
  let endYear = year;
  // Year wrap: listing in January covering a December start, etc.
  if (startMonth === 11 && listing.getUTCMonth() === 0) startYear -= 1;
  if (endMonth < startMonth) endYear = startYear + 1;

  const startMs = Date.UTC(startYear, startMonth, startDay, startH, startM, 0);
  let endMs = Date.UTC(endYear, endMonth, endDay, endH, endM, 0);
  if (endMs < startMs) endMs += 24 * 60 * 60 * 1000;
  return { startMs, endMs };
}

function extractCall(bold) {
  const text = stripTags(bold);
  const parts = text.split(',').map((p) => p.trim());
  const last = parts[parts.length - 1] || '';
  const call = last.replace(/[^A-Za-z0-9/]/g, '').toUpperCase();
  return /^[A-Z0-9]{1,3}[0-9][A-Z0-9/]{0,12}$/.test(call) ? call : last.slice(0, 16).toUpperCase();
}

function extractFreqs(body) {
  const mhz = [];
  const re = /\b(\d{1,2}\.\d{3,4})\b/g;
  let m;
  while ((m = re.exec(body))) {
    mhz.push(m[1]);
    if (mhz.length >= 12) break;
  }
  return clip(mhz.join(' '), FREQ_MAX);
}

function extractUrl(html) {
  const m = String(html || '').match(/<A\s+HREF="(https?:\/\/[^"]+)"[^>]*class="spevlink"/i);
  if (!m) return '';
  const url = m[1].trim();
  if (!url || url === 'http://' || url === 'https://') return '';
  return clip(url, 200);
}

/**
 * Parse one ARRL listing HTML page into raw event objects (not yet filtered).
 */
function parseArrlListingHtml(html) {
  const out = [];
  if (!html || typeof html !== 'string') return out;
  const re = /<h3>\s*<span>([^<]*)<\/span>\s*([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/gi;
  let m;
  while ((m = re.exec(html))) {
    const listingMs = parseListingDate(m[1]);
    const title = clip(stripTags(m[2]), TITLE_MAX);
    const bodyHtml = m[3];
    const bold = (bodyHtml.match(/<B>([\s\S]*?)<\/B>/i) || [])[1] || '';
    const body = stripTags(bodyHtml);
    if (!title && !bold) continue;
    const { startMs, endMs } = parseZuluRange(bold, listingMs);
    const call = extractCall(bold);
    const afterBold = body.replace(stripTags(bold), '').replace(/^[,\s]+/, '');
    const location = clip((afterBold.split('.')[0] || '').replace(/^[,\s]+/, ''), 80);
    out.push({
      id: `${call}|${startMs}|${title}`.slice(0, 120),
      call,
      title: title || call,
      location,
      summary: clip(afterBold, TEXT_MAX),
      frequencies: extractFreqs(body),
      url: extractUrl(bodyHtml),
      startMs,
      endMs,
      listingMs,
    });
    if (out.length >= MAX_EVENTS) break;
  }
  return out;
}

function pageCountFromHtml(html) {
  const pages = [...String(html || '').matchAll(/page:(\d+)/g)].map((m) => Number(m[1]));
  const max = pages.length ? Math.max(...pages) : 1;
  return Math.min(MAX_PAGES, Math.max(1, max));
}

/**
 * Keep current and upcoming events, drop ended ones, sort active first.
 */
function normalizeSpecialEvents(events, now = Date.now()) {
  const horizon = now + 90 * 24 * 60 * 60 * 1000;
  const seen = new Set();
  const rows = [];
  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || !Number.isFinite(ev.startMs) || !Number.isFinite(ev.endMs)) continue;
    if (ev.endMs < now) continue;
    if (ev.startMs > horizon) continue;
    const id = ev.id || `${ev.call}|${ev.startMs}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const active = ev.startMs <= now && ev.endMs >= now;
    rows.push({
      id,
      call: clip(ev.call, 16),
      title: clip(ev.title, TITLE_MAX),
      location: clip(ev.location, 80),
      summary: clip(ev.summary, TEXT_MAX),
      frequencies: clip(ev.frequencies, FREQ_MAX),
      url: clip(ev.url, 200),
      startMs: ev.startMs,
      endMs: ev.endMs,
      active,
    });
    if (rows.length >= MAX_EVENTS) break;
  }
  rows.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return a.startMs - b.startMs;
  });
  return rows;
}

module.exports = {
  MAX_EVENTS,
  MAX_PAGES,
  parseArrlListingHtml,
  pageCountFromHtml,
  normalizeSpecialEvents,
};
