import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { _resetSantaClock } from '../utils/santa.js';
import { restoreSantaBanner } from '../utils/santaProminence.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => (opts?.defaultValue || key).replace(/\{\{(\w+)\}\}/g, (_, name) => opts[name] ?? ''),
  }),
}));

import SantaTrackerBanner from './SantaTrackerBanner.jsx';

let container;
let root;

beforeEach(() => {
  _resetSantaClock();
  restoreSantaBanner();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  _resetSantaClock();
  restoreSantaBanner();
  window.history.replaceState({}, '', '/');
});

describe('SantaTrackerBanner', () => {
  it('stays hidden outside the Christmas window', async () => {
    window.history.replaceState({}, '', '/?santa=2026-07-04T12:00:00Z');
    _resetSantaClock();
    await act(async () => root.render(<SantaTrackerBanner />));
    expect(container.textContent).toBe('');
  });

  it('shows the tracker and can be dismissed during a simulated Christmas Eve', async () => {
    window.history.replaceState({}, '', '/?santa=2026-12-24T18:00:00Z');
    _resetSantaClock();
    await act(async () => root.render(<SantaTrackerBanner />));
    expect(container.textContent).toContain('Santa tracker');
    expect(container.textContent).toContain('Follow on map');
    const dismiss = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Dismiss');
    await act(async () => dismiss.click());
    expect(container.querySelector('button')?.getAttribute('aria-label')).toBe('Show Santa tracker');
  });
});
