/**
 * Special Event Stations — ARRL listing proxy.
 *
 * ARRL has no public JSON/RSS feed; the search UI is HTML. We fetch a
 * bounded number of listing pages, parse them, drop ended events, and
 * cache the result so 2,000+ browsers share one upstream pull.
 *
 * GET /api/special-events → { events, source, fetchedAt, stale?, limitation }
 */

const {
  parseArrlListingHtml,
  pageCountFromHtml,
  normalizeSpecialEvents,
  MAX_PAGES,
} = require('../utils/specialEvents.js');

const LISTING_URL = 'https://www.arrl.org/special_events/search/page:PAGE/model:Event';
const USER_AGENT = 'OpenHamClock (+https://openhamclock.com; special-event panel)';
const CACHE_TTL_MS = 30 * 60 * 1000;
const STALE_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12000;
const MAX_HTML_BYTES = 512 * 1024;

const LIMITATION =
  'ARRL publishes special-event stations as HTML search pages only; there is no public JSON feed. This list is parsed from those pages and may lag ARRL.';

module.exports = function (app, ctx) {
  const { fetch, logDebug, logErrorOnce } = ctx;

  let cache = { data: null, timestamp: 0 };

  async function fetchPage(page) {
    const url = LISTING_URL.replace('PAGE', String(page));
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`ARRL listing page ${page} responded ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_HTML_BYTES) throw new Error(`ARRL listing page ${page} exceeded size cap`);
    return buf.toString('utf8');
  }

  async function refresh() {
    const first = await fetchPage(1);
    const pages = pageCountFromHtml(first);
    const htmls = [first];
    for (let p = 2; p <= pages && p <= MAX_PAGES; p++) {
      htmls.push(await fetchPage(p));
    }
    const parsed = htmls.flatMap((html) => parseArrlListingHtml(html));
    const events = normalizeSpecialEvents(parsed);
    return {
      events,
      source: 'arrl-html',
      fetchedAt: new Date().toISOString(),
      limitation: LIMITATION,
    };
  }

  app.get('/api/special-events', async (req, res) => {
    try {
      if (cache.data && Date.now() - cache.timestamp < CACHE_TTL_MS) {
        res.set('Cache-Control', 'no-store');
        return res.json(cache.data);
      }
      const data = ctx.upstream?.fetch ? await ctx.upstream.fetch('special-events:arrl', refresh) : await refresh();
      cache = { data, timestamp: Date.now() };
      logDebug(`[SpecialEvents] ${data.events.length} current/upcoming stations`);
      res.set('Cache-Control', 'no-store');
      res.json(data);
    } catch (error) {
      logErrorOnce('SpecialEvents', error.message);
      if (cache.data && Date.now() - cache.timestamp < STALE_TTL_MS) {
        return res.json({ ...cache.data, stale: true });
      }
      res.status(500).json({ error: 'Failed to fetch special event stations' });
    }
  });
};
