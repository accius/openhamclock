import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./bridgeFetch.js', () => ({
  bridgeFetch: vi.fn(),
}));
vi.mock('./relaySign.js', () => ({
  sendRelayCommand: vi.fn(),
}));
vi.mock('./aprsMessageSend.js', () => ({
  directRigUrl: vi.fn(),
}));

import { bridgeFetch } from './bridgeFetch.js';
import { sendRelayCommand } from './relaySign.js';
import { directRigUrl } from './aprsMessageSend.js';
import { replyToWsjtxDecode } from './wsjtxReply.js';

const decode = {
  message: 'CQ W1ABC FN31',
  timestamp: Date.now(),
  timeMs: 1000,
  snr: -8,
  dt: 0.1,
  freq: 1200,
  mode: 'FT8',
};

afterEach(() => {
  vi.clearAllMocks();
});

describe('replyToWsjtxDecode', () => {
  it('refuses when the setting is off', async () => {
    const r = await replyToWsjtxDecode(decode, { enabled: true }, { enabled: false });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/turned off/);
  });

  it('posts to the local Rig Bridge when this browser talks to it directly', async () => {
    directRigUrl.mockReturnValue('http://localhost:5555');
    bridgeFetch.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    const r = await replyToWsjtxDecode(decode, { enabled: true, isCloudRelay: false, rigUrl: 'http://localhost:5555' });
    expect(r).toEqual({ ok: true });
    expect(bridgeFetch).toHaveBeenCalledWith(
      '/wsjtx/reply',
      expect.objectContaining({ method: 'POST', rigUrl: 'http://localhost:5555' }),
    );
  });

  it('queues a signed Cloud Relay command when the bridge is remote', async () => {
    directRigUrl.mockReturnValue(null);
    sendRelayCommand.mockResolvedValue({ ok: true });
    const r = await replyToWsjtxDecode(decode, { isCloudRelay: true, cloudRelaySession: 'sess1' });
    expect(r).toEqual({ ok: true });
    expect(sendRelayCommand).toHaveBeenCalledWith(
      'sess1',
      'wsjtxReply',
      expect.objectContaining({ message: decode.message }),
    );
  });

  it('explains when Rig Bridge is not available', async () => {
    directRigUrl.mockReturnValue(null);
    const r = await replyToWsjtxDecode(decode, { enabled: false });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Rig Bridge/);
  });
});
