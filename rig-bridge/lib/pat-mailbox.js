'use strict';
/**
 * Pat (getpat.io) HTTP mailbox shapes.
 *
 * Pat v1.0.1's compose handler reads urlencoded form fields
 * (`to`, `cc`, `subject`, `body`, `date`) and returns 400 without an
 * RFC3339 `date`. Connect reads only `url` (`telnet`, `telnet://CALL`, …).
 * Mailbox lists use PascalCase (`MID`, `From.Addr`, `To[].Addr`).
 */

function addressOf(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'object') {
    return String(value.Addr || value.addr || value.Address || value.address || '').trim();
  }
  return String(value).trim();
}

function addressList(value) {
  if (Array.isArray(value)) return value.map(addressOf).filter(Boolean);
  const one = addressOf(value);
  if (!one) return [];
  return one
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function joinAddresses(value) {
  return addressList(value).join(',');
}

/** urlencoded body Pat's postOutboundMessageHandler accepts. */
function encodeComposeForm({ to, cc, subject, body, date } = {}) {
  const params = new URLSearchParams();
  params.set('to', joinAddresses(to));
  params.set('cc', joinAddresses(cc));
  params.set('subject', subject == null ? '' : String(subject));
  params.set('body', body == null ? '' : String(body));
  params.set('date', date || new Date().toISOString());
  return params.toString();
}

/**
 * Query string for POST /api/connect. Pat reads `url` only.
 * A bare transport (`telnet`) is used when no gateway call was given.
 */
function connectQuery(gateway, transport) {
  const scheme = String(transport || 'telnet').trim() || 'telnet';
  const target = String(gateway || '').trim();
  const url = target ? `${scheme}://${target}` : scheme;
  return new URLSearchParams({ url }).toString();
}

function normalizePatMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const fromRaw = msg.from != null ? msg.from : msg.From;
  return {
    mid: String(msg.mid || msg.MID || msg.Mid || ''),
    subject: String(msg.subject ?? msg.Subject ?? ''),
    from: addressOf(fromRaw),
    to: addressList(msg.to != null ? msg.to : msg.To),
    cc: addressList(msg.cc != null ? msg.cc : msg.Cc),
    date: String(msg.date || msg.Date || ''),
    body: String(msg.body ?? msg.Body ?? ''),
    unread: Boolean(msg.unread ?? msg.Unread),
  };
}

function normalizePatMessages(data) {
  if (!Array.isArray(data)) return [];
  return data.map(normalizePatMessage).filter(Boolean);
}

module.exports = {
  addressOf,
  encodeComposeForm,
  connectQuery,
  normalizePatMessage,
  normalizePatMessages,
};
