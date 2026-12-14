/**
 * Public-service course overlay (#1249).
 *
 * Draws the imported GPX/KML line, mile or kilometre ticks, and checkpoint
 * labels on the Leaflet map (Mercator and azimuthal). The 3D globe draws
 * the same course natively — a city-scale route cannot survive the globe's
 * equirectangular overlay texture. The layer stays off until event mode is
 * turned on, which writes this layer's enabled flag.
 */
import { useEffect, useState } from 'react';
import { esc } from '../../utils/escapeHtml.js';
import { replicatePath } from '../../utils/geo.js';
import {
  EVENT_NAME,
  courseRuns,
  courseTicks,
  formatProgress,
  getPublicServiceState,
  themeColor,
} from '../../utils/publicServiceEvent.js';

export const metadata = {
  id: 'public-service',
  name: 'plugins.layers.publicService.name',
  description: 'plugins.layers.publicService.description',
  icon: '🏁',
  category: 'overlay',
  defaultEnabled: false,
  defaultOpacity: 0.95,
  version: '1.0.0',
};

function distanceUnits() {
  try {
    const cfg = JSON.parse(localStorage.getItem('openhamclock_config') || '{}');
    return cfg.allUnits?.dist === 'metric' ? 'metric' : 'imperial';
  } catch {
    return 'imperial';
  }
}

export function useLayer({ enabled = false, opacity = 0.95, map = null }) {
  const [rev, setRev] = useState(0);

  useEffect(() => {
    const bump = () => setRev((n) => n + 1);
    window.addEventListener(EVENT_NAME, bump);
    window.addEventListener('openhamclock-theme-change', bump);
    window.addEventListener('openhamclock-config-change', bump);
    return () => {
      window.removeEventListener(EVENT_NAME, bump);
      window.removeEventListener('openhamclock-theme-change', bump);
      window.removeEventListener('openhamclock-config-change', bump);
    };
  }, []);

  useEffect(() => {
    if (!map || typeof L === 'undefined') return undefined;
    const layers = [];
    const drop = () => {
      layers.forEach((layer) => {
        try {
          map.removeLayer(layer);
        } catch {
          /* map already gone */
        }
      });
    };

    const state = getPublicServiceState();
    const course = state.course;
    if (!enabled || !state.enabled || !course) return drop;

    const routeColor = themeColor('--accent-amber');
    const units = distanceUnits();
    const tooltip = { sticky: true, direction: 'top', opacity: 0.95 };

    if (course.points?.length >= 2 && routeColor) {
      for (const run of courseRuns(course.points)) {
        const latlngs = run.map((p) => [p.lat, p.lon]);
        for (const copy of replicatePath(latlngs)) {
          const line = L.polyline(copy, {
            color: routeColor,
            weight: 4,
            opacity,
            lineCap: 'round',
            lineJoin: 'round',
          });
          line.bindTooltip(esc(course.name || 'Course'), tooltip);
          line.addTo(map);
          layers.push(line);
        }
      }
      for (const tick of courseTicks(course, units)) {
        const mark = L.circleMarker([tick.lat, tick.lon], {
          radius: 3,
          color: routeColor,
          weight: 1,
          fillColor: routeColor,
          fillOpacity: opacity,
          interactive: false,
        });
        mark.bindTooltip(tick.label, {
          permanent: true,
          direction: 'right',
          className: 'ohc-ps-tick',
          opacity,
        });
        mark.addTo(map);
        layers.push(mark);
      }
    }

    for (const cp of course.checkpoints || []) {
      const along = cp.distM != null ? formatProgress(cp.distM, course.totalM, units) : '';
      const title = along ? `${cp.name} · ${along}` : cp.name;
      const marker = L.marker([cp.lat, cp.lon], {
        icon: L.divIcon({
          className: '',
          html: `<span class="ohc-ps-checkpoint">${esc(cp.name)}</span>`,
          iconSize: [0, 0],
          iconAnchor: [0, 14],
        }),
        zIndexOffset: 800,
      });
      marker.bindTooltip(esc(title), { direction: 'top' });
      marker.addTo(map);
      layers.push(marker);
    }

    return drop;
  }, [enabled, opacity, map, rev]);

  return null;
}
