/**
 * Listens for operator Reply clicks (map popup / decode list) and sends the
 * WSJT-X Reply through Rig Bridge. Mounted inside RigProvider.
 */
import { useEffect } from 'react';
import { useRigOptional } from '../contexts/RigContext.jsx';
import { replyToWsjtxDecode, WSJTX_REPLY_EVENT } from '../utils/wsjtxReply.js';
import { showToast } from '../utils/toast.js';

export default function WsjtxReplyBridge({ decodes = [], enabled = true, apiToken = '' }) {
  const rig = useRigOptional();

  useEffect(() => {
    const onReply = async (e) => {
      const id = e.detail?.id;
      const decode = e.detail?.decode || (id ? decodes.find((d) => d.id === id) : null);
      const result = await replyToWsjtxDecode(decode, rig, { apiToken: apiToken || rig?.apiToken || '', enabled });
      if (result.ok) {
        const who = decode?.caller || decode?.deCall || decode?.message || 'station';
        showToast(`Replying to ${who} in WSJT-X`, { variant: 'info' });
      } else {
        showToast(result.error || 'Could not reply in WSJT-X', { variant: 'warning' });
      }
    };
    window.addEventListener(WSJTX_REPLY_EVENT, onReply);
    return () => window.removeEventListener(WSJTX_REPLY_EVENT, onReply);
  }, [decodes, enabled, apiToken, rig]);

  return null;
}
