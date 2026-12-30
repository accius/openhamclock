/**
 * Upcoming POTA activations from the public schedule (via the OHC proxy).
 */
import { useState, useEffect, useRef } from 'react';
import { useVisibilityRefresh } from './useVisibilityRefresh';
import { apiFetch } from '../utils/apiFetch';

import { discardResponseBody } from '../utils/discardResponseBody.js';

export function usePOTAScheduled() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const fetchRef = useRef(null);

  useEffect(() => {
    const fetchScheduled = async () => {
      try {
        const res = await apiFetch('/api/pota/scheduled', { cache: 'no-store' });
        if (res?.ok) {
          const json = await res.json();
          setData(Array.isArray(json) ? json : []);
        } else {
          await discardResponseBody(res);
        }
      } catch (err) {
        console.error('[POTA schedule]', err);
      } finally {
        setLoading(false);
      }
    };
    fetchScheduled();
    fetchRef.current = fetchScheduled;
    const interval = setInterval(fetchScheduled, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  useVisibilityRefresh(() => fetchRef.current?.(), 30000);

  return { data, loading };
}

export default usePOTAScheduled;
