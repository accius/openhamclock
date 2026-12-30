import { useState, useEffect, useRef } from 'react';
import { addMinimizeToggle } from './addMinimizeToggle.js';
import { makeDraggable } from './makeDraggable.js';
import { takeoffColor } from '../../utils/takeoffAngle.js';
import { BANDS, deFromLocator } from '../../utils/voacapHeatmap.js';
import { discardResponseBody } from '../../utils/discardResponseBody.js';

/**
 * Take-off angle map — geometric elevation from DE to every grid cell for
 * the selected HF band. Complements the VOACAP reliability heatmap.
 */

export const metadata = {
  id: 'toa-map',
  name: 'Take-off Angle Map',
  description: 'HF take-off angle from your station to the world for the selected band',
  icon: '📐',
  category: 'propagation',
  defaultEnabled: false,
  defaultOpacity: 0.55,
};

export function useLayer({ map, enabled, opacity, locator }) {
  const [data, setData] = useState(null);
  const [gridSize, setGridSize] = useState(10);
  const [bandIndex, setBandIndex] = useState(4);
  const layersRef = useRef([]);
  const controlRef = useRef(null);
  const deLocation = deFromLocator(locator);
  const band = BANDS[bandIndex] || BANDS[4];

  useEffect(() => {
    if (!enabled || !deLocation) return undefined;
    let alive = true;
    const fetchData = async () => {
      try {
        const url = `/api/propagation/toamap?deLat=${deLocation.lat.toFixed(1)}&deLon=${deLocation.lon.toFixed(1)}&grid=${gridSize}&freq=${band.freq}`;
        const res = await fetch(url);
        if (res.ok && alive) setData(await res.json());
        else await discardResponseBody(res);
      } catch (err) {
        console.error('[TOA Map] Fetch error:', err);
      }
    };
    fetchData();
    const id = setInterval(fetchData, 10 * 60 * 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [enabled, deLocation?.lat, deLocation?.lon, gridSize, band.freq]);

  useEffect(() => {
    if (!map || !enabled || !data?.cells) return undefined;
    layersRef.current.forEach((layer) => {
      try {
        map.removeLayer(layer);
      } catch (e) {}
    });
    layersRef.current = [];
    const half = (data.gridSize || gridSize) / 2;
    for (const cell of data.cells) {
      const color = takeoffColor(cell.toa);
      const rect = L.rectangle(
        [
          [cell.lat - half, cell.lon - half],
          [cell.lat + half, cell.lon + half],
        ],
        {
          color: 'transparent',
          weight: 0,
          fillColor: `rgb(${color.r},${color.g},${color.b})`,
          fillOpacity: color.a * ((opacity ?? 0.55) / 0.55),
          interactive: false,
        },
      );
      rect.addTo(map);
      layersRef.current.push(rect);
    }
    return () => {
      layersRef.current.forEach((layer) => {
        try {
          map.removeLayer(layer);
        } catch (e) {}
      });
      layersRef.current = [];
    };
  }, [map, enabled, data, opacity, gridSize]);

  useEffect(() => {
    if (!enabled || !map || controlRef.current) return undefined;
    const ToaControl = L.Control.extend({
      options: { position: 'topright' },
      onAdd: function () {
        const panelWrapper = L.DomUtil.create('div', 'panel-wrapper');
        const container = L.DomUtil.create('div', 'toa-map-control', panelWrapper);
        const bandOptions = BANDS.map(
          (b, i) => `<option value="${i}" ${i === bandIndex ? 'selected' : ''}>${b.label}</option>`,
        ).join('');
        container.innerHTML = `
          <div class="floating-panel-header">📐 Take-off Angle</div>
          <label style="color: var(--text-secondary); font-size: 10px;">Band</label>
          <select id="toa-band-select" style="width:100%;margin:2px 0 6px;padding:4px;background:var(--bg-tertiary);color:var(--text-primary);border:1px solid var(--border-color);border-radius:3px;font-family:var(--font-mono);font-size:11px;">${bandOptions}</select>
          <div style="font-size:10px;color:var(--text-muted);">Low angle (DX) cyan → high angle (NVIS) amber</div>
        `;
        container.style.cssText =
          'background: var(--bg-primary); border: 1px solid var(--border-color); border-radius: 6px; padding: 8px; min-width: 160px; font-family: var(--font-mono); font-size: 11px; color: var(--text-primary);';
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        setTimeout(() => {
          container.querySelector('#toa-band-select')?.addEventListener('change', (e) => {
            setBandIndex(parseInt(e.target.value, 10) || 0);
          });
          addMinimizeToggle(container, 'toa-map');
          makeDraggable(panelWrapper, container.querySelector('.floating-panel-header'));
        }, 0);
        return panelWrapper;
      },
    });
    controlRef.current = new ToaControl();
    map.addControl(controlRef.current);
    return () => {
      if (controlRef.current && map) {
        try {
          map.removeControl(controlRef.current);
        } catch (e) {}
        controlRef.current = null;
      }
    };
  }, [enabled, map, bandIndex]);

  useEffect(() => {
    if (enabled) return;
    layersRef.current.forEach((layer) => {
      try {
        map?.removeLayer(layer);
      } catch (e) {}
    });
    layersRef.current = [];
    if (controlRef.current && map) {
      try {
        map.removeControl(controlRef.current);
      } catch (e) {}
      controlRef.current = null;
    }
  }, [enabled, map]);
}
