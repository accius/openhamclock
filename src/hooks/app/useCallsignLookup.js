/**
 * useCallsignLookup — fetches station info for a callsign.
 *
 * Returns { data, loading, error, refetch }
 * data shape: { callsign, name, grid, country, state, county,
 *               lat, lon, cqZone, ituZone, geoloc, source,
 *               profile? } — profile is the full QRZ record (QTH, license,
 *               QSL, photo; see server/utils/qrzRecord.js)
 *
 * `data` always belongs to the current `call`: it is cleared when the call
 * changes, and an answer for an earlier call is only cached, never shown.
 * refetch() asks the server again, past the in-memory cache.
 *
 * Uses an in-memory cache to avoid redundant requests.
 * Falls back gracefully to ctyLookup data if the API is unavailable.
 *
 * Usage:
 *   const { data, loading } = useCallsignLookup('K1ABC');
 *   // data is null on first load, then populated on resolve
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import { apiFetch } from '../../utils/apiFetch.js';
import { callbookAuthHeaders } from '../../utils/callbookAuth.js';
import { extractBaseCall } from '../../components/CallsignLink.jsx';
import { discardResponseBody } from '../../utils/discardResponseBody.js';

// TTL: 24 hours (matches server-side cache TTL)
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// LRU cache: Map keeps insertion order; first key = least recently used.
const cache = new Map(); // callsign → { data, timestamp }
const CACHE_MAX = 500;

function setCachedCall(callsign, data) {
  // Move existing entry to end (most recently used)
  if (cache.has(callsign)) {
    const entry = cache.get(callsign);
    cache.delete(callsign);
  }

  // Evict LRU if at cap
  if (cache.size >= CACHE_MAX) {
    const lruKey = cache.keys().next().value;
    if (lruKey) cache.delete(lruKey);
  }

  cache.set(callsign, { data, timestamp: Date.now() });
}

function getCachedCall(callsign) {
  const entry = cache.get(callsign);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    cache.delete(callsign);
    return null;
  }
  // Move to end = most recently used (LRU)
  cache.delete(callsign);
  cache.set(callsign, entry);
  return entry;
}

export default function useCallsignLookup(call) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const latestRequest = useRef(0);

  const fetchCall = useCallback(async (callsign) => {
    const request = ++latestRequest.current;
    const isCurrent = () => request === latestRequest.current;
    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch(`/api/callsign/${encodeURIComponent(callsign)}`, {
        headers: callbookAuthHeaders(),
        signal: AbortSignal.timeout(5000),
      });
      if (!res) {
        // Backoff — don't treat as error
        if (isCurrent()) setData(null);
        return;
      }
      if (!res.ok) {
        await discardResponseBody(res);
        if (isCurrent()) {
          setData(null);
          setError(`HTTP ${res.status}`);
        }
        return;
      }
      const result = await res.json();
      setCachedCall(callsign, result);
      if (isCurrent()) setData(result);
    } catch (err) {
      if (err.name !== 'AbortError' && isCurrent()) {
        setError(err.message);
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const baseCall = extractBaseCall(call);
    latestRequest.current++; // whatever is still in flight is for another call
    setError(null);
    if (!baseCall) {
      setData(null);
      setLoading(false);
      return;
    }

    const cached = getCachedCall(baseCall);
    if (cached) {
      setData(cached.data);
      setLoading(false);
      return;
    }

    setData(null);
    fetchCall(baseCall);
  }, [call, fetchCall]);

  const refetch = useCallback(() => {
    const baseCall = extractBaseCall(call);
    if (baseCall) fetchCall(baseCall);
  }, [call, fetchCall]);

  return { data, loading, error, refetch };
}
