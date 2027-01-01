/**
 * SOTA summit directory: SummitCode → { latitude, longitude, name, altM, points }.
 *
 * SOTA publishes every summit once a day as one ~25 MB CSV. Parsing it in one
 * go held the text, every row and every column at once (~260 MB, and the event
 * loop blocked for over a second), so it is parsed row by row as it downloads.
 */

const Papa = require('papaparse');

const SUMMITS_URL = 'https://storage.sota.org.uk/summitslist.csv';
const SUMMITS_TTL_MS = 24 * 60 * 60 * 1000;
const SUMMITS_TIMEOUT_MS = 2 * 60 * 1000;

// V8 keeps a long substring as a pointer into its parent, so a stored summit
// name would pin the whole chunk of CSV it came from. This makes a real copy.
const detach = (s) => (s ? Buffer.from(s, 'utf8').toString('utf8') : s);

/**
 * @param {import('stream').Readable} stream the CSV: a title line, a header line, then one summit per line
 * @returns {Promise<Map<string, object>>}
 */
function parseSummits(stream) {
  return new Promise((resolve, reject) => {
    const summits = new Map();
    // Decode here: Papa would decode each chunk alone and break characters that span two.
    stream.setEncoding('utf8');
    let columns = null;
    Papa.parse(stream, {
      delimiter: ',', // given, or Papa guesses it from the first chunk, however short
      skipEmptyLines: true,
      step: ({ data: row }) => {
        if (!columns) {
          // A title line with the date comes before the header
          if (row[0] === 'SummitCode') columns = Object.fromEntries(row.map((name, i) => [name, i]));
          return;
        }
        summits.set(row[0], {
          latitude: row[columns.Latitude],
          longitude: row[columns.Longitude],
          name: detach(row[columns.SummitName]),
          altM: row[columns.AltM],
          points: row[columns.Points],
        });
      },
      complete: () => resolve(summits),
      error: reject,
    });
  });
}

/**
 * @param {{ fetch: Function, logDebug: Function, logErrorOnce: Function }} ctx
 */
function createSummitDirectory({ fetch, logDebug, logErrorOnce }) {
  let summits = null;
  let timestamp = 0;
  let refreshing = null;

  async function load() {
    logDebug('[SOTA] Refreshing summits');
    const startedAt = Date.now();
    const response = await fetch(SUMMITS_URL, { signal: AbortSignal.timeout(SUMMITS_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`summits list responded ${response.status}`);
    const parsed = await parseSummits(response.body);
    if (!parsed.size) throw new Error('summits list empty');
    summits = parsed;
    timestamp = startedAt;
  }

  /** Reload if older than a day. Callers during a reload share it, and a failure keeps the old list. */
  function refresh() {
    if (summits && Date.now() - timestamp < SUMMITS_TTL_MS) return Promise.resolve();
    refreshing ??= load()
      .catch((error) => logErrorOnce('[SOTA]', error.message))
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  return {
    refresh,
    isLoaded: () => summits !== null,
    get: (summitCode) => summits?.get(summitCode),
  };
}

module.exports = { createSummitDirectory, SUMMITS_TTL_MS };
