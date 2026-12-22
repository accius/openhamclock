/**
 * contactHistory — what the native logbook says about one station.
 *
 * useWorkedBefore answers "worked or dupe?" for whole spot lists; this
 * answers "how often, and when was the last time?" for a single call.
 */
import { extractBaseCall } from '../components/CallsignLink.jsx';
import { bandFromFreq } from './workedBefore.js';

/** Sortable YYYYMMDDHHMMSS; QSOs without a usable date sort oldest. */
const sortKey = (qso) => {
  const date = String(qso.qso_date || '').replace(/\D/g, '');
  const time = String(qso.time_on || '').replace(/\D/g, '');
  return (date.length === 8 ? date : '00000000') + time.slice(0, 6).padEnd(6, '0');
};

/** '20261114' + '0132xx' → '2026-11-14 0132Z'; '' without a date. */
export const formatQsoDateTime = (qsoDate, timeOn) => {
  const d = String(qsoDate || '').replace(/\D/g, '');
  if (d.length !== 8) return '';
  const time = String(timeOn || '').replace(/\D/g, '');
  const day = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  return time.length >= 4 ? `${day} ${time.slice(0, 4)}Z` : day;
};

/**
 * @param {Array}  qsos logbook records (see services/logbookStore.js)
 * @param {string} call any form of the call; portable and home calls match
 * @returns {{ count: number, last: null | { band: string, mode: string, when: string } }}
 */
export const contactHistory = (qsos, call) => {
  const base = extractBaseCall(String(call || '').trim());
  if (!base || !Array.isArray(qsos)) return { count: 0, last: null };

  let count = 0;
  let latest = null;
  let latestKey = '';
  for (const qso of qsos) {
    if (!qso?.call || extractBaseCall(String(qso.call).trim()) !== base) continue;
    count++;
    const key = sortKey(qso);
    if (!latest || key > latestKey) {
      latest = qso;
      latestKey = key;
    }
  }
  if (!latest) return { count: 0, last: null };

  return {
    count,
    last: {
      band: String(latest.band || bandFromFreq(latest.freq) || '').toLowerCase(),
      // ADIF files FT4 and the like as a submode of MFSK; the submode is the
      // name an operator would recognise.
      mode: String(latest.submode || latest.mode || '').toUpperCase(),
      when: formatQsoDateTime(latest.qso_date, latest.time_on),
    },
  };
};
