import { describe, it, expect, vi } from 'vitest';
import { discardResponseBody } from './discardResponseBody.js';

describe('discardResponseBody', () => {
  it('cancels an unread Response body so the stream is released', async () => {
    const res = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    expect(res.bodyUsed).toBe(false);
    await discardResponseBody(res);
    expect(res.bodyUsed).toBe(true);
  });

  it('is a no-op for null, already-consumed bodies, and mocks without a body', async () => {
    await expect(discardResponseBody(null)).resolves.toBeUndefined();
    const res = new Response('{}');
    await res.json();
    await expect(discardResponseBody(res)).resolves.toBeUndefined();
    await expect(discardResponseBody({ ok: false, status: 502 })).resolves.toBeUndefined();
  });

  it('falls back to arrayBuffer when the Response has no cancellable stream', async () => {
    const arrayBuffer = vi.fn(async () => new ArrayBuffer(0));
    await discardResponseBody({ bodyUsed: false, arrayBuffer });
    expect(arrayBuffer).toHaveBeenCalledTimes(1);
  });
});
