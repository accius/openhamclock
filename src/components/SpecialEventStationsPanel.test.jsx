import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SpecialEventStationsPanel } from './SpecialEventStationsPanel.jsx';

vi.mock('./CallsignPopupManager.jsx', () => ({
  useCallsignPopup: () => ({ showPopup: () => {} }),
}));
vi.mock('./CallsignLink.jsx', () => ({
  default: ({ call }) => <span>{call}</span>,
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let container;

function render(props) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<SpecialEventStationsPanel {...props} />));
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

describe('SpecialEventStationsPanel', () => {
  it('lists current and upcoming stations', () => {
    render({
      data: [
        {
          id: '1',
          call: 'WE7GV',
          title: 'Christmas Event',
          location: 'Sahuarita, AZ',
          frequencies: '14.242',
          startMs: Date.UTC(2026, 11, 27, 17, 0, 0),
          endMs: Date.UTC(2026, 11, 27, 21, 0, 0),
          active: false,
        },
      ],
      loading: false,
      meta: { limitation: 'html' },
    });
    expect(container.textContent).toContain('WE7GV');
    expect(container.textContent).toContain('Christmas Event');
  });

  it('shows the empty state', () => {
    render({ data: [], loading: false });
    expect(container.textContent.toLowerCase()).toMatch(/no current or upcoming/);
  });
});
