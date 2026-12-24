/**
 * Normalize POTA scheduled-activation rows from api.pota.app/activation.
 * Times are UTC. Ended windows are dropped; the list is capped.
 */

const MAX_SCHEDULED = 400;
const MAX_HORIZON_MS = 60 * 24 * 60 * 60 * 1000; // 60 days

function parseUtc(date, time) {
  const d = String(date || '').trim();
  const t = String(time || '00:00').trim() || '00:00';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const hhmm = /^\d{2}:\d{2}$/.test(t) ? t : '00:00';
  const ms = Date.parse(`${d}T${hhmm}:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function normalizeScheduledActivation(row, now = Date.now()) {
  if (!row || typeof row !== 'object') return null;
  const activator = String(row.activator || '')
    .trim()
    .toUpperCase()
    .slice(0, 16);
  const reference = String(row.reference || '')
    .trim()
    .toUpperCase()
    .slice(0, 16);
  if (!activator || !reference) return null;

  const startMs = parseUtc(row.startDate, row.startTime);
  let endMs = parseUtc(row.endDate, row.endTime);
  if (startMs == null) return null;
  // Overnight windows (end clock earlier than start) land on the end date as given.
  if (endMs == null) endMs = startMs + 2 * 60 * 60 * 1000;
  if (endMs < startMs) endMs += 24 * 60 * 60 * 1000;
  if (endMs < now) return null;
  if (startMs - now > MAX_HORIZON_MS) return null;

  return {
    id: row.scheduledActivitiesId != null ? String(row.scheduledActivitiesId) : `${activator}-${reference}-${startMs}`,
    activator,
    reference,
    name: String(row.name || '').slice(0, 120),
    locationDesc: String(row.locationDesc || '').slice(0, 40),
    frequencies: String(row.frequencies || '').slice(0, 80),
    comments: String(row.comments || '').slice(0, 160),
    startMs,
    endMs,
    startDate: row.startDate,
    endDate: row.endDate,
    startTime: row.startTime || '',
    endTime: row.endTime || '',
    active: startMs <= now && now <= endMs,
  };
}

function normalizeScheduledList(rows, now = Date.now()) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const row of rows) {
    const item = normalizeScheduledActivation(row, now);
    if (item) out.push(item);
    if (out.length >= MAX_SCHEDULED) break;
  }
  // Soonest first. Long-running windows that started days ago sort as "now"
  // so they do not bury tonight's activations under a May start date.
  out.sort((a, b) => {
    const ak = a.active ? now : a.startMs;
    const bk = b.active ? now : b.startMs;
    return ak - bk || a.activator.localeCompare(b.activator);
  });
  return out;
}

module.exports = {
  MAX_SCHEDULED,
  parseUtc,
  normalizeScheduledActivation,
  normalizeScheduledList,
};
