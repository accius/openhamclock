/**
 * QrzLookupPanel — the card, the street address reveal, and the log drawer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => (opts?.defaultValue || key).replace(/\{\{(\w+)\}\}/g, (_, name) => opts[name]),
  }),
}));

const rig = { connected: false, freq: 0, mode: '' };
vi.mock('../contexts/RigContext.jsx', () => ({ useRig: () => rig }));

const onQsoLogged = vi.fn();
vi.mock('../utils/logsync.js', () => ({ onQsoLogged: (...args) => onQsoLogged(...args) }));

import { __resetLogbookForTests, getAll, setTunedSpot } from '../services/logbookStore.js';
import { QrzLookupPanel } from './QrzLookupPanel.jsx';

const STATIONS = {
  N0CALL: {
    callsign: 'N0CALL',
    lat: 43.2,
    lon: -71.5,
    state: 'NH',
    source: 'qrz',
    profile: {
      fullName: 'Jane Doe',
      street: '12 Elm Street',
      city: 'Concord',
      country: 'United States',
      grid: 'FN43hf',
      licenseClass: 'E',
      licenseExpires: '2031-03-02',
      image: 'https://cdn.example/n0call.jpg',
    },
  },
  N1SLOW: { callsign: 'N1SLOW', source: 'qrz', profile: { fullName: 'Slow Answer' } },
};

let container;
let root;
let releaseSlow;

const text = () => container.textContent;
const button = (label) => [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const field = (label) => container.querySelector(`[aria-label="${label}"]`);
const click = (el) => act(async () => el.click());
const type = (el, value) =>
  act(async () => {
    const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement : window.HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
const search = async (call) => {
  await type(field('Callsign to look up'), call);
  await click(field('Search'));
};

beforeEach(async () => {
  __resetLogbookForTests();
  onQsoLogged.mockClear();
  Object.assign(rig, { connected: false, freq: 0, mode: '' });
  vi.stubGlobal('fetch', async (url) => {
    const call = String(url).split('/api/callsign/')[1];
    if (!call) return { ok: false, status: 404, headers: new Headers() };
    if (call === 'N1SLOW') await new Promise((resolve) => (releaseSlow = resolve));
    return { ok: true, status: 200, json: async () => STATIONS[call] };
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<QrzLookupPanel userCallsign="W1AW" myGrid="FN31" />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('QrzLookupPanel', () => {
  it('shows the record, with the street only on request', async () => {
    await search('N0CALL');
    for (const s of ['Jane Doe', 'Concord, NH', 'FN43hf', 'Extra', '2031-03-02', 'Not in your logbook']) {
      expect(text()).toContain(s);
    }
    expect(container.querySelector('img').src).toBe('https://cdn.example/n0call.jpg');
    expect(text()).not.toContain('12 Elm Street');
    await click(button('Show street'));
    expect(text()).toContain('12 Elm Street');
  });

  it('logs nothing until Log QSO confirms the drawer', async () => {
    Object.assign(rig, { connected: true, freq: 14250000, mode: 'USB' });
    await search('N0CALL');
    await click(button('Log contact'));
    expect(field('Frequency in MHz').value).toBe('14.25');
    expect(field('Band').value).toBe('20m');
    expect(field('Mode').value).toBe('USB');
    expect(field('RST sent').value).toBe('59');
    expect(getAll()).toHaveLength(0);

    await type(field('RST received'), '57');
    await click(button('Log QSO'));
    expect(getAll()).toHaveLength(1);
    expect(getAll()[0]).toMatchObject({
      call: 'N0CALL',
      band: '20m',
      mode: 'USB',
      rst_sent: '59',
      rst_rcvd: '57',
      name: 'Jane Doe',
      gridsquare: 'FN43hf',
      my_gridsquare: 'FN31',
    });
    expect(onQsoLogged).toHaveBeenCalledWith(getAll()[0], { myCall: 'W1AW' });
    expect(text()).toContain('Worked, QSOs in log: 1');
    expect(text()).toContain('Last: 20m USB');
  });

  it('asks for frequency and mode when no rig is connected', async () => {
    await search('N0CALL');
    await click(button('Log contact'));
    expect(text()).toContain('No rig: enter frequency and mode');
    expect(field('Mode').value).toBe('');
    await click(button('Log QSO'));
    expect(getAll()).toHaveLength(0);
    await type(field('Mode'), 'CW');
    await type(field('Band'), '40m');
    await click(button('Log QSO'));
    expect(getAll()[0]).toMatchObject({ band: '40m', mode: 'CW', rst_sent: '599' });
  });

  it('keeps the looked-up call when Rig is pressed near another spot', async () => {
    Object.assign(rig, { connected: true, freq: 14025000, mode: 'CW' });
    setTunedSpot({ call: 'ZL1XYZ', freqHz: 14025000, gridsquare: 'RF73' });
    await search('N0CALL');
    await click(button('Log contact'));
    await click(button('Rig'));
    expect(field('Callsign').value).toBe('N0CALL');
    expect(field('Gridsquare').value).toBe('FN43hf');
  });

  it('logs a portable call as typed, without the home grid', async () => {
    await search('N0CALL/P');
    await click(button('Log contact'));
    expect(field('Callsign').value).toBe('N0CALL/P');
    expect(field('Gridsquare').value).toBe('');
  });

  it('ignores a slow answer for a call searched earlier', async () => {
    await search('N1SLOW');
    await search('N0CALL');
    expect(text()).toContain('Jane Doe');
    await act(async () => releaseSlow());
    expect(text()).toContain('Jane Doe');
    expect(text()).not.toContain('Slow Answer');
  });
});
