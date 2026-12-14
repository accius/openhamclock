/**
 * Public-service panel — the mode starts off, and importing a course turns it on.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import '../lang/i18n.js';
import PublicServicePanel from './PublicServicePanel.jsx';
import { STORAGE_KEY, importCourseText, resetPublicServiceCache } from '../utils/publicServiceEvent.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const GPX = `<?xml version="1.0"?><gpx>
  <wpt lat="39.01" lon="-84.5"><name>Water 1</name></wpt>
  <trk><name>Loop</name><trkseg>
    <trkpt lat="39.0" lon="-84.5"/>
    <trkpt lat="39.02" lon="-84.5"/>
  </trkseg></trk>
</gpx>`;

let root;
let container;

function render(props) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<PublicServicePanel units="imperial" {...props} />);
  });
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem('openhamclock_mapSettings');
  resetPublicServiceCache();
});

describe('PublicServicePanel', () => {
  it('starts off and lists an imported course with its tactical station', async () => {
    render();
    const toggle = [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-pressed') === 'false');
    expect(toggle).toBeTruthy();
    expect(container.textContent).toContain('Off');
    expect(container.querySelector('input[type="file"]')).toBeTruthy();

    act(() => {
      importCourseText(GPX, 'loop.gpx');
    });

    expect(container.textContent).toContain('Loop');
    expect(container.textContent).toContain('Water 1');
    expect(container.querySelector('button[aria-pressed="true"]')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).enabled).toBe(true);
  });

  it('adds a callsign with a tactical name', () => {
    render();
    const boxes = container.querySelectorAll('input[type="text"], input:not([type])');
    const call = [...container.querySelectorAll('input')].find((el) => el.getAttribute('aria-label') === 'Callsign');
    const name = [...container.querySelectorAll('input')].find(
      (el) => el.getAttribute('aria-label') === 'Tactical name',
    );
    expect(call).toBeTruthy();
    expect(name).toBeTruthy();
    expect(boxes.length).toBeGreaterThan(0);
    act(() => {
      const set = (el, value) => {
        const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        proto.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      set(call, 'W8ABC');
      set(name, 'Sweep 1');
    });
    const form = call.closest('form');
    act(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(container.textContent).toContain('W8ABC');
    expect(container.textContent).toContain('Sweep 1');
  });
});
