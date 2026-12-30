/**
 * Send a WSJT-X Reply for a decode — same action as double-clicking it in
 * WSJT-X. Goes to the local Rig Bridge, or through Cloud Relay when that is
 * how this browser reaches the station computer.
 */
import { bridgeFetch } from './bridgeFetch.js';
import { sendRelayCommand } from './relaySign.js';
import { directRigUrl } from './aprsMessageSend.js';
import { canReplyToDecode, replyPayloadFromDecode } from './wsjtxDecode.js';
import { discardResponseBody } from './discardResponseBody.js';

export const WSJTX_REPLY_EVENT = 'ohc:wsjtx-reply';

export function requestWsjtxReply(decodeId) {
  if (!decodeId) return;
  window.dispatchEvent(new CustomEvent(WSJTX_REPLY_EVENT, { detail: { id: String(decodeId) } }));
}

/**
 * @param {object} decode
 * @param {object} rig  RigContext value (enabled, isCloudRelay, rigUrl, cloudRelaySession)
 * @param {object} [opts]
 * @param {string} [opts.apiToken]
 * @param {boolean} [opts.enabled]  Settings toggle; false refuses the send
 */
export async function replyToWsjtxDecode(decode, rig, { apiToken = '', enabled = true } = {}) {
  if (!enabled) return { ok: false, error: 'Reply in WSJT-X is turned off in Settings' };
  if (!canReplyToDecode(decode)) {
    return { ok: false, error: 'That decode is too old to reply to — wait for the next CQ' };
  }
  const payload = replyPayloadFromDecode(decode);
  if (!payload) return { ok: false, error: 'Decode is missing the message WSJT-X needs' };

  const rigUrl = directRigUrl(rig);
  if (rigUrl) {
    try {
      const res = await bridgeFetch('/wsjtx/reply', {
        rigUrl,
        apiToken,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res) return { ok: false, error: 'Rate limited' };
      if (!res.ok) {
        if (res.status === 401) {
          await discardResponseBody(res);
          return { ok: false, error: 'Rig Bridge API token missing or wrong' };
        }
        const err = await res.json().catch(() => ({}));
        return { ok: false, error: err.error || `HTTP ${res.status}` };
      }
      await discardResponseBody(res);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: `Rig Bridge not reachable at ${rigUrl}` };
    }
  }

  if (rig?.isCloudRelay && rig.cloudRelaySession) {
    const sent = await sendRelayCommand(rig.cloudRelaySession, 'wsjtxReply', payload);
    if (sent.ok) return { ok: true };
    return { ok: false, error: sent.error || 'Cloud Relay did not accept the reply' };
  }

  return {
    ok: false,
    error: 'Rig Bridge is required to reply in WSJT-X (direct or Cloud Relay)',
  };
}
