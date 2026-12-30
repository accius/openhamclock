/**
 * useRemoteControl — report loop must drain every POST body, avoid overlapping
 * requests, and abort in-flight work on unmount (issue #1307).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import useRemoteControl from './useRemoteControl.js';
import { CONTROL_ID_KEY, CONTROL_SECRET_KEY } from '../../utils/remoteControl.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;
let fetchMock;
let eventSources;

class MockEventSource {
  constructor(url) {
    this.url = url;
    this.listeners = new Map();
    this.closed = false;
    eventSources.push(this);
  }
  addEventListener(name, handler) {
    this.listeners.set(name, handler);
  }
  close() {
    this.closed = true;
  }
}

function Harness({ enabled = true }) {
  useRemoteControl({
    enabled,
    config: { callsign: 'N0CALL', layout: 'modern' },
    onSaveConfig: () => {},
    dxLocation: null,
    dxCallsign: null,
    setDxLocation: () => {},
    setDxCallsign: () => {},
    satellites: [],
  });
  return null;
}

const reportCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('/api/control/report'));

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.setItem(CONTROL_ID_KEY, 'ohc-testid01');
  localStorage.setItem(CONTROL_SECRET_KEY, 'A'.repeat(32));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  eventSources = [];
  globalThis.EventSource = MockEventSource;
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete globalThis.EventSource;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useRemoteControl report loop', () => {
  it('consumes every /api/control/report response body', async () => {
    const bodies = [];
    fetchMock.mockImplementation(async () => {
      const res = new Response(JSON.stringify({ ok: true }), { status: 200 });
      bodies.push(res);
      return res;
    });

    await act(async () => {
      root.render(<Harness />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(reportCalls().length).toBeGreaterThan(0);
    expect(bodies.every((r) => r.bodyUsed)).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(reportCalls().length).toBeGreaterThan(1);
    expect(bodies.every((r) => r.bodyUsed)).toBe(true);
  });

  it('does not start a second report while one is still in flight', async () => {
    let release;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    fetchMock.mockImplementation(async () => {
      await held;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await act(async () => {
      root.render(<Harness />);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(reportCalls()).toHaveLength(1);

    await act(async () => {
      release();
      await Promise.resolve();
    });
  });

  it('aborts the in-flight report and stops the poll timer on unmount', async () => {
    const signals = [];
    fetchMock.mockImplementation(
      (_url, opts) =>
        new Promise((_resolve, reject) => {
          signals.push(opts.signal);
          opts.signal.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          );
        }),
    );

    await act(async () => {
      root.render(<Harness />);
    });
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    await act(async () => {
      root.unmount();
    });
    expect(signals[0].aborted).toBe(true);
    expect(eventSources.every((es) => es.closed)).toBe(true);

    const before = reportCalls().length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(reportCalls()).toHaveLength(before);
  });
});
