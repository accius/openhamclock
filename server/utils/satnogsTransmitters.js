'use strict';

/**
 * SatNOGS Transmitter DB helpers (#1292).
 *
 * One GET of /api/transmitters/?format=json returns the whole catalogue
 * (~5,200 records). Callers filter by NORAD id locally instead of walking
 * one satellite at a time.
 */

const transmittersFromPayload = (json) => {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json?.results)) return json.results;
  return [];
};

const noradOf = (tx) => {
  const raw = tx?.norad_cat_id ?? tx?.satellite__norad_cat_id ?? tx?.norad;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Keep transmitters whose NORAD id is in `wantedNorads`, capped per satellite.
 * @returns {{ recordsByNorad: Record<string, object[]>, totalRecords: number }}
 */
function groupTransmittersByNorad(transmitters, wantedNorads, perSatCap = 16) {
  const wanted = new Set((wantedNorads || []).map((n) => String(n)));
  const recordsByNorad = {};
  let totalRecords = 0;
  for (const tx of transmittersFromPayload(transmitters)) {
    const norad = noradOf(tx);
    if (norad == null) continue;
    const key = String(norad);
    if (!wanted.has(key)) continue;
    if (!recordsByNorad[key]) recordsByNorad[key] = [];
    if (recordsByNorad[key].length >= perSatCap) continue;
    recordsByNorad[key].push(tx);
    totalRecords++;
  }
  return { recordsByNorad, totalRecords };
}

module.exports = { transmittersFromPayload, groupTransmittersByNorad, noradOf };
