/**
 * stationProfile — one display shape for a callsign lookup result, whichever
 * callbook answered. QRZ results carry a full `profile`; HamQTH results have
 * a nickname, QTH and QSL notes; the free fallbacks only know the country.
 * Fields a source did not give are '' (text) or null (flags).
 */

// QRZ sends the FCC's one-letter class; other countries' codes are their own.
const US_LICENSE_CLASSES = {
  E: 'Extra',
  A: 'Advanced',
  G: 'General',
  P: 'Technician Plus',
  T: 'Technician',
  N: 'Novice',
};

const join = (parts, separator) => parts.filter(Boolean).join(separator);

const flagFrom = (value) => {
  if (typeof value === 'boolean') return value;
  if (/^(y|1)$/i.test(value || '')) return true;
  if (/^(n|0)$/i.test(value || '')) return false;
  return null;
};

/**
 * @param {object|null} data - /api/callsign/:call result
 * @param {string} [today] - 'YYYY-MM-DD' (UTC), to tell an expired license
 */
export function buildStationProfile(data, today = new Date().toISOString().slice(0, 10)) {
  if (!data) return null;
  const p = data.profile || {};
  const country = p.country || (data.country && data.country !== 'Unknown' ? data.country : '');
  const isUS = /^(united states|usa)/i.test(country);
  const licenseClass = p.licenseClass || '';
  const licenseExpires = p.licenseExpires || '';

  return {
    fromQrz: !!data.profile,
    fullName: p.fullName || join([data.fname, data.name], ' '),
    street: p.street || '',
    // "Concord, NH 03301"
    cityLine: join([p.city || data.qth, join([data.state, p.zip], ' ')], ', '),
    // "Merrimack County, United States"
    regionLine: join([data.county && (isUS ? `${data.county} County` : data.county), country], ', '),
    // A square derived from a district or country centroid is not their grid
    grid: p.grid || (data.estimated ? '' : data.grid) || '',
    licenseClass: (isUS && US_LICENSE_CLASSES[licenseClass.toUpperCase()]) || licenseClass,
    licenseExpires,
    licenseExpired: !!licenseExpires && licenseExpires < today,
    qslNote: p.qslManager || data.qsl || '',
    lotw: flagFrom(p.lotw ?? data.lotw),
    eqsl: flagFrom(p.eqsl),
    paperQsl: flagFrom(p.paperQsl),
    image: p.image || '',
  };
}
