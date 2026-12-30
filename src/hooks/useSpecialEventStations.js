/**
 * Upcoming and current special event stations (ARRL listing via the OHC proxy).
 */
import { useState, useEffect, useRef } from 'react';
import { useVisibilityRefresh } from './useVisibilityRefresh';
import { apiFetch } from '../utils/apiFetch';

import { discardResponseBody } from '../utils/discardResponseBody.js';

export function useSpecialEventStations() {
  const [data, setData] = useState({ events: [], source: null, limitation: '', stale: false });
  const [loading, setLoading] = useState(true);
  const fetchRef = useRef(null);

  useEffect(() => {
    const fetchEvents = async () => {
      try {
        const res = await apiFetch('/api/special-events', { cache: 'no-store' });
        if (res?.ok) {
          const json = await res.json();
          setData({
            events: Array.isArray(json?.events) ? json.events : [],
            source: json?.source || null,
            limitation: json?.limitation || '',
            stale: !!json?.stale,
          });
        } else {
          await discardResponseBody(res);
        }
      } catch (err) {
        console.error('[SpecialEvents]', err);
      } finally {
        setLoading(false);
      }
    };
    fetchEvents();
    fetchRef.current = fetchEvents;
    const interval = setInterval(fetchEvents, 15 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  useVisibilityRefresh(() => fetchRef.current?.(), 30000);

  return { data: data.events, meta: data, loading };
}

export default useSpecialEventStations;
