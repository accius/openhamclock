/**
 * Parse one <Callsign> record from the QRZ XML data service.
 *
 * Pure: XML text in, lookup result out. The top-level fields are the shape
 * every callsign lookup source shares; `profile` holds what only a full
 * callbook record has (QTH, license, QSL, photo) for the QRZ Lookup panel.
 * Without an XML subscription QRZ sends only a few fields, so anything
 * may be missing.
 */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decode XML entities once ("&amp;lt;" stays "&lt;"). */
function decodeXml(text) {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (match, hex, dec, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = parseInt(hex || dec, hex ? 16 : 10);
    try {
      return String.fromCodePoint(code);
    } catch {
      return match;
    }
  });
}

/** '1'/'Y' → true, '0'/'N' → false, anything else → null (not stated). */
function parseFlag(value) {
  if (/^[1Y]$/i.test(value)) return true;
  if (/^[0N]$/i.test(value)) return false;
  return null;
}

/** An https URL the browser may load as an image, or ''. */
function safeImageUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'http:') url.protocol = 'https:';
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

/** QRZ sends 0000-00-00 for a date it does not have. */
const parseDate = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000') ? value : '');

function parseCoordinate(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * @param {string} xml - response body from xmldata.qrz.com
 * @param {string} callsign - the callsign asked for, used when the record has none
 * @returns {object|null} lookup result (lat/lon null when QRZ gave none), or null without a record
 */
function parseQrzRecord(xml, callsign) {
  const record = /<Callsign>([\s\S]*?)<\/Callsign>/.exec(xml || '')?.[1];
  if (!record) return null;

  const get = (field) => {
    const m = record.match(new RegExp(`<${field}>([^<]*)</${field}>`));
    return m ? decodeXml(m[1]).trim() : '';
  };

  // A position needs both halves; one alone is as good as none.
  const lat = parseCoordinate(get('lat'));
  const lon = parseCoordinate(get('lon'));
  const placed = lat != null && lon != null;
  const fname = get('fname');
  const name = get('name');

  return {
    callsign: get('call') || callsign,
    lat: placed ? lat : null,
    lon: placed ? lon : null,
    grid: get('grid'),
    country: get('country') || get('land') || 'Unknown',
    state: get('state'),
    county: get('county'),
    cqZone: get('cqzone'),
    ituZone: get('ituzone'),
    fname,
    name,
    geoloc: get('geoloc') || 'unknown', // user|geocode|grid|zip|state|dxcc|none
    source: 'qrz',
    profile: {
      fullName: get('name_fmt') || [fname, name].filter(Boolean).join(' '),
      street: get('addr1'),
      city: get('addr2'),
      zip: get('zip'),
      country: get('country') || get('land'),
      grid: get('grid'),
      licenseClass: get('class'),
      licenseExpires: parseDate(get('expdate')),
      qslManager: get('qslmgr'),
      lotw: parseFlag(get('lotw')),
      eqsl: parseFlag(get('eqsl')),
      paperQsl: parseFlag(get('mqsl')),
      image: safeImageUrl(get('image')),
    },
  };
}

module.exports = { parseQrzRecord };
