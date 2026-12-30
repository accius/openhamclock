/**
 * Release a fetch() Response body the caller is not going to read.
 *
 * Chromium keeps an unread reply's shared-memory region (a memfd on Linux)
 * open in the renderer until the body is consumed or cancelled. A kiosk that
 * polls and drops the Response — or returns early on `!res.ok` — leaks one
 * descriptor per request until it hits the open-file limit and the page
 * dies (issue #1307).
 *
 * Safe to call with null (apiFetch backoff), a mock without a body, or a
 * Response whose body was already read.
 */
export async function discardResponseBody(res) {
  if (!res || res.bodyUsed) return;
  try {
    const stream = res.body;
    if (stream && typeof stream.cancel === 'function') {
      await stream.cancel();
      return;
    }
  } catch {
    /* already cancelled, locked, or a mock */
  }
  for (const method of ['arrayBuffer', 'text', 'json', 'blob']) {
    if (typeof res[method] !== 'function') continue;
    try {
      await res[method]();
    } catch {
      /* mock or already consumed */
    }
    return;
  }
}
