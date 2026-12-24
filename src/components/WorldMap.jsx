/**
 * WorldMap Component
 * Leaflet map with DE/DX markers, terminator, DX paths, POTA/WWFF/SOTA/WWBOTA, satellites, PSKReporter, WSJT-X
 */
import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { MAP_STYLES } from '../utils/config.js';
import {
  readSantaOverlay,
  santaMarkerIcon,
  santaMarkerOffsets,
  santaMarkerOverlapsPoint,
  santaPopupHtml,
  santaScreenHeading,
  SANTA_MARKER_Z_INDEX,
} from '../utils/santaMap.js';
import {
  latLonToMaidenhead,
  getSunPosition,
  getMoonPosition,
  getGreatCirclePoints,
  replicatePath,
  replicatePoint,
} from '../utils/geo.js';
import {
  formatOffset,
  formatProgress,
  presentAprsStations,
  subscribePublicService,
} from '../utils/publicServiceEvent.js';
import { getBandColor, getBandFromFreq, primaryCall } from '../utils/callsign.js';
import {
  BAND_LEGEND_ORDER,
  getBandColorForBand,
  getBandTextColor,
  getEffectiveBandColors,
  loadBandColorOverrides,
  saveBandColorOverrides,
} from '../utils/bandColors.js';
import { createTerminator } from '../utils/terminator.js';
import { getAprsSymbolIcon } from '../utils/aprs-symbols.js';
import { requestAprsSelect, requestAprsHistory } from '../utils/aprsSelect.js';
import { formatAprsDevice } from '../utils/aprsDevice.js';
import { getAllLayers } from '../plugins/layerRegistry.js';
import { GLOBE_OVERLAY_LAYER_IDS } from '../utils/globeOverlays.js';
import { countryColor, fetchCountriesGeojson } from '../utils/countriesBasemap.js';
import PluginLayer from './PluginLayer.jsx';
import TimeShiftControl from './TimeShiftControl.jsx';
import VoacapGlobeControl from './VoacapGlobeControl.jsx';
import { displayNow, subscribeDisplayTime } from '../utils/displayTime.js';
import MapCursorReadout from './MapCursorReadout.jsx';
import AzimuthalMap from './AzimuthalMap.jsx';
import {
  MAP_FOCUS_EVENT,
  MAP_FOCUS_PULSE_MS,
  nearestWrappedLon,
  isInView,
  shouldPanToFocus,
} from '../utils/mapFocus.js';
import { publishMapViewport } from '../utils/mapViewport.js';
import { useMapStylesVersion } from '../utils/mapStylesLive.js';
import OfflineTilesBadge from './OfflineTilesBadge.jsx';
// three.js is ~600 kB — load it only when the operator actually opens 3D mode.
// React 18 permanently caches a rejected lazy() import, so a single failed
// chunk load (stale HTML right after a redeploy is the classic case) would
// otherwise make every later visit to 3D re-throw instantly until a hard
// reload. On failure, discard the lazy instance so the next mount re-imports.
const makeGlobe3DLazy = () =>
  React.lazy(() =>
    import('./Globe3D.jsx').catch((err) => {
      Globe3D = makeGlobe3DLazy();
      throw err;
    }),
  );
let Globe3D = makeGlobe3DLazy();
import { DXNewsTicker } from './DXNewsTicker.jsx';
import { CallsignWeatherOverlay } from './CallsignWeatherOverlay.jsx';
import { getCallsignWeather } from '../utils/callsignWeather.js';
import { filterDXPaths } from '../utils';
import { useCallsignPopup } from '../components/CallsignPopupManager.jsx';
import { use630mBandEnabled } from '../hooks/use630mBandEnabled.js';

// SECURITY: Escape HTML to prevent XSS in Leaflet popups/tooltips
// DX cluster data, POTA/SOTA spots, and WSJT-X decodes come from external sources
// and could contain malicious HTML/script tags in callsigns, comments, or park names.
import { esc } from '../utils/escapeHtml.js';
import { canReplyToDecode, wsjtxReplyOffered } from '../utils/wsjtxDecode.js';
import { requestWsjtxReply } from '../utils/wsjtxReply.js';
import { spotLabelText, spotLabelSuppressed } from '../utils/spotLabel.js';
import { extractIota, iotaName } from '../utils/iota.js';
import { LiEye, LiEyeOff, LiLock, LiUnlock, LiPlus, LiMinus, LiRotate, LiLayers, LiMoon } from './Icons.jsx';
import useCompactMapControls, { useElementSize, shouldOverflowCompactDock } from '../hooks/useCompactMapControls.js';
import useCompactOverlayDismiss from '../hooks/useCompactOverlayDismiss.js';

// Lightweight error boundary for the non-Leaflet projections (azimuthal canvas,
// 3D globe) — falls back to Mercator instead of crashing the entire dashboard.
// Compact map controls (phones): the projection toggle and basemap select
// move into a popover behind one menu button. When not compact this renders
// its children untouched — no wrapper element — so wide layouts are unchanged.
function CompactMenuWrap({ compact, open, children }) {
  if (!compact) return children;
  if (!open) return null;
  return (
    <div
      data-compact-pop="menu"
      style={{
        position: 'absolute',
        top: '44px',
        right: 0,
        zIndex: 1200,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        gap: '8px',
        padding: '8px',
        borderRadius: '6px',
        border: '1px solid #444',
        background: 'rgba(0, 0, 0, 0.92)',
        boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
      }}
    >
      {children}
    </div>
  );
}

// Compact control column on a map too short for it: the controls below the
// lock fold into a "⋯" button that opens them as a row beside it. Otherwise
// renders its children untouched (no wrapper element).
function DockOverflowWrap({ overflow, open, onToggle, label, children }) {
  if (!overflow) return children;
  return (
    <div data-compact-pop="more" style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={onToggle}
        title={label}
        aria-label={label}
        aria-expanded={open}
        style={{
          width: '36px',
          minHeight: '36px',
          padding: 0,
          background: open ? 'rgba(0, 255, 204, 0.18)' : 'rgba(0, 0, 0, 0.65)',
          border: `1px solid ${open ? '#00ffcc' : '#444'}`,
          borderRadius: '4px',
          color: '#ccc',
          fontSize: '18px',
          lineHeight: 1,
          cursor: 'pointer',
        }}
      >
        ⋯
      </button>
      {open && (
        <div
          style={{
            position: 'absolute',
            left: '44px',
            top: 0,
            zIndex: 1200,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 8px',
            borderRadius: '6px',
            border: '1px solid #444',
            background: 'rgba(0, 0, 0, 0.92)',
            whiteSpace: 'nowrap',
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

class AzimuthalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error, info) {
    console.error(`[${this.props.label || 'AzimuthalMap'}] Render crash, falling back to Mercator:`, error, info);
    if (this.props.onFallback) this.props.onFallback();
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

// Normalize callsign keys used for DX hover/highlight matching
const normalizeCallsignKey = (v) => (v || '').toString().toUpperCase().trim();

function windArrow(deg) {
  if (deg == null || Number.isNaN(deg)) return '';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(deg / 22.5) % 16];
}

const normalizeBandKey = (band) => {
  if (band == null) return null;
  const raw = String(band).trim().toLowerCase();
  if (!raw || raw === 'other') return null;
  if (raw.endsWith('cm') || raw.endsWith('m')) return raw;
  if (/^\d+(\.\d+)?$/.test(raw)) return `${raw}m`;
  return raw;
};

const bandFromAnyFrequency = (freq) => {
  if (freq == null || freq === '') return null;
  const n = parseFloat(freq);
  if (!Number.isFinite(n) || n <= 0) return null;
  return normalizeBandKey(getBandFromFreq(n));
};

// ActivatePanel defaults
import { mapDefs as POTADefs } from './POTAPanel.jsx';
import { mapDefs as SOTADefs } from './SOTAPanel.jsx';
import { mapDefs as WWBOTADefs } from './WWBOTAPanel.jsx';
import { mapDefs as WWFFDefs } from './WWFFPanel.jsx';
import { useHistoryScrubbing } from '../hooks/useHistoryScrubbing.js';

const POPUP_AUTO_CLOSE_MS = 20_000;

// Per-style Leaflet tile options: custom subdomains (operator tile server)
// and a native zoom ceiling for sources that stop short of the map's zoom.
const tileSourceOptions = (style) => ({
  ...(style?.subdomains ? { subdomains: style.subdomains } : {}),
  ...(Number.isFinite(style?.maxNativeZoom) ? { maxNativeZoom: style.maxNativeZoom } : {}),
});

export const WorldMap = ({
  config,
  isLocalInstall,
  deLocation,
  dxLocation,
  onDXChange,
  dxLocked,
  potaSpots,
  wwffSpots,
  sotaSpots,
  wwbotaSpots,
  dxPaths,
  dxFilters,
  mapBandFilter,
  onMapBandFilterChange,
  satellites,
  pskReporterSpots,
  wsjtxSpots,
  showDXPaths,
  showDeDxMarkers = true,
  showDXLabels,
  onToggleDXLabels,
  // Spot label text mode and HamClock "Min label dist" (km) — see utils/spotLabel.js
  spotLabelMode = 'call',
  spotLabelMinKm = 0,
  showPOTA,
  showPOTALabels = true,
  showWWFF,
  showWWFFLabels = true,
  showSOTA,
  showSOTALabels = true,
  showWWBOTA,
  showWWBOTALabels = true,
  showPSKReporter,
  showPSKPaths = true,
  showMutualReception = true,
  showWSJTX,
  showAPRS,
  aprsStations,
  aprsWatchlistCalls,
  showAPRSLabels = false,
  aprsIconScale = 1,
  showMeshCom,
  meshcomNodes,
  onSpotClick,
  hoveredSpot,
  callsign = 'N0CALL',
  showDXNews = true,
  hideOverlays,
  lowMemoryMode = false,
  allUnits = { dist: 'imperial', temp: 'imperial', press: 'imperial' },
  mouseZoom,
  showRotatorBearing = false,
  rotatorAzimuth = null,
  rotatorLastGoodAzimuth = null,
  rotatorIsStale = false,
  rotatorControlEnabled,
  onRotatorTurnRequest,
  // Auto-track: azimuth the rotator was last commanded to (drawn as a second
  // beam until the needle catches up); null when auto-track is off.
  rotatorTargetAzimuth = null,
  onMapReady,
  // Purpose-built layouts (EME) can pin a projection without touching the
  // user's saved choice; the projection toggle hides while pinned.
  projectionOverride = null,
  emeMode = false,
  emeFrameKey = 0,
  // Satellite relay mode (EME layout): globe shows only this satellite, legs
  // go through it, and the satellites plugin layer is forced on.
  relaySatName = null,
  relayTarget = null,
  emeActivityPaths = null,
  // Compact map controls for phones: true forces on (Mobile layout), false
  // forces off, undefined = automatic below 600 px viewport width.
  compactControls,
  // Height (px) the host layout's own buttons take up at the bottom of the
  // map; the control column is kept clear of it (Classic's Settings/DX row).
  controlsBottomInset = 0,
}) => {
  const { t, i18n } = useTranslation();
  const mapLang = i18n.language?.split('-')[0] || 'en'; // e.g. 'de', 'ja', 'en'
  const { showPopup } = useCallsignPopup();
  const [band630mEnabled] = use630mBandEnabled();
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const terminatorRef = useRef(null);
  const deMarkerRef = useRef([]);
  const dxMarkerRef = useRef([]);
  const sunMarkerRef = useRef([]);
  const moonMarkerRef = useRef([]);
  const santaMarkerRef = useRef([]);
  const potaMarkersRef = useRef([]);
  const wwffMarkersRef = useRef([]);
  const sotaMarkersRef = useRef([]);
  const wwbotaMarkersRef = useRef([]);
  const dxPathsLinesRef = useRef([]);
  const dxPathsMarkersRef = useRef([]);
  // History Playback scrubbed into the past → hide live DX paths
  const historyScrubbing = useHistoryScrubbing();
  const pskMarkersRef = useRef([]);
  const wsjtxMarkersRef = useRef([]);
  const aprsMarkersRef = useRef([]);
  const meshcomMarkersRef = useRef([]);
  const countriesLayerRef = useRef([]);
  const dxLockedRef = useRef(dxLocked);
  const pinnedPopupRef = useRef({ marker: null, timer: null });
  const isTouchDeviceRef = useRef(
    typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0),
  );
  // Tracks which marker is waiting for a second tap on touch devices
  const touchPendingRef = useRef(null);
  const rotatorLineRef = useRef(null);
  const rotatorGlowRef = useRef(null);
  const rotatorTargetRef = useRef(null);
  const rotatorTurnRef = useRef(onRotatorTurnRequest);
  const rotatorEnabledRef = useRef(rotatorControlEnabled);
  const deRef = useRef(deLocation);

  // Azimuthal overlay Leaflet map (from AzimuthalMap component)
  const azimuthalMapRef = useRef(null);
  const [azimuthalMapReady, setAzimuthalMapReady] = useState(false);

  // Unified spot-click handler — pointer devices pin popup + tune immediately;
  // touch devices require a second tap to tune (first tap pins the popup only).
  const bindSpotClick = useCallback((marker, onTune) => {
    marker.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      const pinned = pinnedPopupRef.current;

      if (isTouchDeviceRef.current) {
        if (touchPendingRef.current === marker) {
          // Second tap — tune rig and close popup
          if (pinned.marker) {
            pinned.marker.closePopup();
            clearTimeout(pinned.timer);
            pinned.marker = null;
            pinned.timer = null;
          }
          touchPendingRef.current = null;
          onTune();
        } else {
          // First tap — pin popup, wait for second tap
          if (pinned.marker) {
            pinned.marker.closePopup();
            clearTimeout(pinned.timer);
          }
          touchPendingRef.current = marker;
          pinned.marker = marker;
          marker.openPopup();
          pinned.timer = setTimeout(() => {
            marker.closePopup();
            pinned.marker = null;
            pinned.timer = null;
            if (touchPendingRef.current === marker) touchPendingRef.current = null;
          }, POPUP_AUTO_CLOSE_MS);
        }
      } else {
        // Pointer device — pin popup and tune immediately
        if (pinned.marker) {
          pinned.marker.closePopup();
          clearTimeout(pinned.timer);
        }
        pinned.marker = marker;
        marker.openPopup();
        pinned.timer = setTimeout(() => {
          marker.closePopup();
          pinned.marker = null;
          pinned.timer = null;
        }, POPUP_AUTO_CLOSE_MS);
        onTune();
      }
    });
  }, []);

  // On touch devices, visual spot markers are non-interactive; ghost markers with an
  // expanded hit area overlay them and handle all tap events.
  // realMarker + glowColor are optional — when supplied the ghost applies a glow to
  // the visual marker on popupopen and removes it on popupclose.
  const addTouchGhost = useCallback(
    (type, latlng, popupHtml, onTune, markersRef, realMarker, glowColor) => {
      if (!isTouchDeviceRef.current) return;
      const map = mapInstanceRef.current;
      if (!map) return;

      let ghost;
      if (type === 'circle') {
        ghost = L.circleMarker(latlng, {
          radius: 22,
          fillOpacity: 0,
          opacity: 0,
          interactive: true,
        });
      } else {
        ghost = L.marker(latlng, {
          icon: L.divIcon({
            className: '',
            html: '<div style="width:44px;height:44px;background:transparent;"></div>',
            iconSize: [44, 44],
            iconAnchor: [22, 22],
          }),
          interactive: true,
          zIndexOffset: 1000,
        });
      }

      // Apply glow to the real visual marker when the ghost's popup opens/closes
      if (realMarker && glowColor) {
        let glowRing = null;
        ghost.on('popupopen', () => {
          if (realMarker._path) {
            // SVG circleMarker — use a Leaflet glow ring
            glowRing = L.circleMarker(latlng, {
              radius: 16,
              fillColor: glowColor,
              color: glowColor,
              weight: 12,
              opacity: 0.3,
              fillOpacity: 0.2,
              interactive: false,
            }).addTo(map);
            markersRef.current.push(glowRing);
          } else if (realMarker._icon) {
            // divIcon — CSS drop-shadow filter
            realMarker._icon.style.filter = `drop-shadow(0 0 4px ${glowColor}) drop-shadow(0 0 10px ${glowColor}) drop-shadow(0 0 20px ${glowColor})`;
          }
        });
        ghost.on('popupclose', () => {
          if (glowRing) {
            try {
              map.removeLayer(glowRing);
            } catch (_) {}
            const idx = markersRef.current.indexOf(glowRing);
            if (idx !== -1) markersRef.current.splice(idx, 1);
            glowRing = null;
          }
          if (realMarker._icon) realMarker._icon.style.filter = '';
        });
      }

      ghost.bindPopup(popupHtml).addTo(map);
      if (onTune) bindSpotClick(ghost, onTune);
      markersRef.current.push(ghost);
    },
    [bindSpotClick],
  );

  // Attaches mouseover/mouseout popup + glow behaviour to any spot marker.
  // For SVG circleMarkers (this._path) a Leaflet glow ring is used; for divIcon
  // markers (this._icon) a CSS drop-shadow filter is applied instead.
  const bindHoverGlow = useCallback((marker, latlng, color, markersRef) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    let glowRing = null;
    marker
      .on('mouseover', function () {
        if (pinnedPopupRef.current.marker !== this) this.openPopup();
        if (this._path) {
          glowRing = L.circleMarker(latlng, {
            radius: 16,
            fillColor: color,
            color,
            weight: 12,
            opacity: 0.3,
            fillOpacity: 0.2,
            interactive: false,
          }).addTo(map);
          markersRef.current.push(glowRing);
        } else if (this._icon) {
          this._icon.style.filter = `drop-shadow(0 0 4px ${color}) drop-shadow(0 0 10px ${color}) drop-shadow(0 0 20px ${color})`;
        }
      })
      .on('mouseout', function () {
        if (pinnedPopupRef.current.marker !== this) this.closePopup();
        if (glowRing) {
          map.removeLayer(glowRing);
          const idx = markersRef.current.indexOf(glowRing);
          if (idx !== -1) markersRef.current.splice(idx, 1);
          glowRing = null;
        }
        if (this._icon) this._icon.style.filter = '';
      });
  }, []);

  const handleAzimuthalMapReady = useCallback((map) => {
    azimuthalMapRef.current = map;
    setAzimuthalMapReady(!!map);
  }, []);

  // DX highlight state (style existing polylines via refs; no layer rebuilds)
  const dxLineIndexRef = useRef(new Map());
  const dxHighlightKeyRef = useRef('');

  // Calculate grid locator from DE location for plugins
  const deLocator = useMemo(() => {
    if (deLocation?.lat == null || deLocation?.lon == null) return '';
    return latLonToMaidenhead({ lat: deLocation.lat, lon: deLocation.lon });
  }, [deLocation?.lat, deLocation?.lon]);

  const selectedMapBands = useMemo(() => {
    if (!Array.isArray(mapBandFilter)) return new Set();
    const normalized = mapBandFilter.map((b) => normalizeBandKey(b)).filter(Boolean);
    return new Set(normalized);
  }, [mapBandFilter]);

  const hasMapBandFilter = selectedMapBands.size > 0;

  const bandPassesMapFilter = useCallback(
    (band) => {
      if (!hasMapBandFilter) return true;
      const key = normalizeBandKey(band);
      return !!key && selectedMapBands.has(key);
    },
    [hasMapBandFilter, selectedMapBands],
  );

  const writeMapBandFilter = useCallback(
    (bands) => {
      if (typeof onMapBandFilterChange !== 'function') return;
      const normalized = Array.from(new Set((bands || []).map((b) => normalizeBandKey(b)).filter(Boolean)));
      onMapBandFilterChange(normalized);
    },
    [onMapBandFilterChange],
  );

  const toggleMapBand = useCallback(
    (band) => {
      if (typeof onMapBandFilterChange !== 'function') return;
      const key = normalizeBandKey(band);
      if (!key) return;
      const next = new Set(selectedMapBands);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeMapBandFilter(Array.from(next));
    },
    [onMapBandFilterChange, selectedMapBands, writeMapBandFilter],
  );

  const clearMapBandFilter = useCallback(() => {
    writeMapBandFilter([]);
  }, [writeMapBandFilter]);

  useEffect(() => {
    if (band630mEnabled || !selectedMapBands.has('630m')) return;
    writeMapBandFilter(Array.from(selectedMapBands).filter((band) => band !== '630m'));
  }, [band630mEnabled, selectedMapBands, writeMapBandFilter]);

  // Expose DE location to window for plugins (e.g., RBN)
  useEffect(() => {
    if (deLocation?.lat != null && deLocation?.lon != null) {
      window.deLocation = {
        lat: deLocation.lat,
        lon: deLocation.lon,
      };
    }
    return () => {
      // Cleanup on unmount
      delete window.deLocation;
    };
  }, [deLocation?.lat, deLocation?.lon]);

  // Keep dxLockedRef in sync with prop
  useEffect(() => {
    dxLockedRef.current = dxLocked;
  }, [dxLocked]);

  useEffect(() => {
    const onBandColorsChange = () => {
      setBandColorOverrides(loadBandColorOverrides());
      setBandColorVersion((v) => v + 1);
    };
    window.addEventListener('openhamclock-band-colors-change', onBandColorsChange);
    return () => window.removeEventListener('openhamclock-band-colors-change', onBandColorsChange);
  }, []);

  // Plugin system refs and state
  const [pluginLayerStates, setPluginLayerStates] = useState({});

  const [integrationsRev, setIntegrationsRev] = useState(0);

  // Re-evaluate feature-gated integrations when toggles change in Settings
  useEffect(() => {
    const bump = () => setIntegrationsRev((v) => v + 1);
    try {
      window.addEventListener('ohc-n3fjp-config-changed', bump);
      window.addEventListener('ohc-rotator-config-changed', bump);
      window.addEventListener('ohc-dx-weather-config-changed', bump);
    } catch {}
    return () => {
      try {
        window.removeEventListener('ohc-n3fjp-config-changed', bump);
        window.removeEventListener('ohc-rotator-config-changed', bump);
        window.removeEventListener('ohc-dx-weather-config-changed', bump);
      } catch {}
    };
  }, []);

  // Filter out localOnly layers on hosted version
  const getAvailableLayers = () => {
    // Reference integrationsRev so changes trigger a re-render pass.
    void integrationsRev;
    let n3fjpEnabled = false;
    try {
      n3fjpEnabled = localStorage.getItem('ohc_n3fjp_enabled') === '1';
    } catch {}

    return getAllLayers().filter((l) => {
      if (l.localOnly && !isLocalInstall) return false;
      // N3FJP is local-only + feature-gated (so hosted never shows it and local users must opt-in)
      if (l.id === 'n3fjp_logged_qsos' && !n3fjpEnabled) return false;
      return true;
    });
  };

  // --- DX Weather local-only gate ---
  const [dxWeatherEnabled, setDxWeatherEnabled] = useState(() => {
    try {
      return localStorage.getItem('ohc_dx_weather_enabled') === '1';
    } catch {
      return false;
    }
  });
  const dxWeatherAllowed = isLocalInstall && dxWeatherEnabled;
  const dxWeatherAllowedRef = useRef(dxWeatherAllowed);
  useEffect(() => {
    dxWeatherAllowedRef.current = !!dxWeatherAllowed;
  }, [dxWeatherAllowed]);

  // Sync DX weather toggle when config changes
  useEffect(() => {
    const sync = () => {
      try {
        setDxWeatherEnabled(localStorage.getItem('ohc_dx_weather_enabled') === '1');
      } catch {}
    };
    window.addEventListener('ohc-dx-weather-config-changed', sync);
    return () => window.removeEventListener('ohc-dx-weather-config-changed', sync);
  }, []);

  // --- Weather cache for popup injection ---
  const wxCacheRef = useRef(new Map());
  const WX_TTL_MS = 10 * 60 * 1000;

  const withTimeout = (p, ms = 7000) =>
    Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`WX timeout after ${ms}ms`)), ms))]);

  const getWxCached = async (lat, lon) => {
    if (!dxWeatherAllowedRef.current) throw new Error('DX weather disabled');
    const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
    const now = Date.now();
    const hit = wxCacheRef.current.get(key);
    if (hit && now - hit.t < WX_TTL_MS) return hit.wx;
    const wx = await withTimeout(getCallsignWeather(lat, lon), 7000);
    wxCacheRef.current.set(key, { t: now, wx });
    return wx;
  };

  const fmtWxHtml = (wx) => {
    if (!wx?.current) return `<div style="margin-top:6px;color:#888">Weather unavailable</div>`;
    const c = wx.current;
    let temp = c.temperature_2m;
    let wind = c.wind_speed_10m;
    const windDir = c.wind_direction_10m;
    const humidity = c.relative_humidity_2m;
    const pressure = c.pressure_msl;
    const precipProb = wx?.hourly?.precipitation_probability?.[0];
    if (allUnits.temp === 'imperial') {
      temp = (temp * 9) / 5 + 32;
    }
    if (allUnits.dist === 'imperial') {
      wind = wind * 0.621371;
    }
    return `
      <div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.12)">
        <div style="font-weight:800;margin-bottom:4px">Weather</div>
        <div style="display:flex;flex-direction:column;gap:3px;font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif;font-size:12px">
          <div style="display:flex;align-items:center;gap:8px"><span style="width:18px;text-align:center">🌡</span><span>${Math.round(temp)}°${allUnits.temp === 'imperial' ? 'F' : 'C'}</span></div>
          <div style="display:flex;align-items:center;gap:8px"><span style="width:18px;text-align:center">💨</span><span>${Math.round(wind)} ${allUnits.dist === 'imperial' ? 'mph' : 'km/h'} ${windArrow(windDir)}</span></div>
          <div style="display:flex;align-items:center;gap:8px"><span style="width:18px;text-align:center">💧</span><span>${humidity != null ? `${Math.round(humidity)}%` : '—'}</span><span style="width:18px;text-align:center;margin-left:6px">🧭</span><span>${pressure != null ? `${Math.round(pressure)} hPa` : '—'}</span></div>
          <div style="display:flex;align-items:center;gap:8px"><span style="width:18px;text-align:center">🌧</span><span>${precipProb != null ? `${Math.round(precipProb)}%` : '—'}</span></div>
        </div>
      </div>`;
  };

  const attachPopupWeather = (layer, lat, lon, baseHtml) => {
    layer.bindPopup(baseHtml);
    layer.on('popupopen', async (e) => {
      const target = e?.target || layer;
      if (!dxWeatherAllowedRef.current) {
        target.setPopupContent(
          baseHtml +
            `<div style="margin-top:6px;color:#888;line-height:1.2;">Enable DX Weather<br/><span style="opacity:0.85;">(Local mode)</span></div>`,
        );
        return;
      }
      target.setPopupContent(baseHtml + `<div style="margin-top:6px;color:#888">Weather: loading...</div>`);
      try {
        const wx = await getWxCached(lat, lon);
        target.setPopupContent(baseHtml + fmtWxHtml(wx));
      } catch {
        target.setPopupContent(baseHtml + `<div style="margin-top:6px;color:#888">Weather unavailable</div>`);
      }
    });
  };

  // Load map style from localStorage
  const getStoredMapSettings = () => {
    try {
      const stored = localStorage.getItem('openhamclock_mapSettings');
      return stored ? JSON.parse(stored) : {};
    } catch (e) {
      return {};
    }
  };
  const storedSettings = getStoredMapSettings();

  // Migration: saved isAzimuthal → split into projection + style
  // Also validate that saved mapStyle still exists in MAP_STYLES to prevent stale references
  // darkEsri/political were folded into dark/streets when CARTO tiles went
  // key-only (#1162) — the aliases keep those saved configs on the same tiles.
  const STYLE_ALIASES = { darkEsri: 'dark', political: 'streets' };
  const savedStyle = STYLE_ALIASES[storedSettings.mapStyle] || storedSettings.mapStyle;
  const migratedStyle = storedSettings.isAzimuthal ? 'dark' : savedStyle || 'dark';
  // Validate style exists and isn't the legacy 'azimuthal' canvas entry
  const initialStyle = MAP_STYLES[migratedStyle] && !MAP_STYLES[migratedStyle].legacy ? migratedStyle : 'dark';
  const initialProjection = storedSettings.isAzimuthal ? 'azimuthal' : storedSettings.mapProjection || 'mercator';
  const [mapStyle, setMapStyle] = useState(initialStyle);
  const stylesVersion = useMapStylesVersion();
  // The operator removed their tile source while the map showed it.
  useEffect(() => {
    if (!MAP_STYLES[mapStyle]) setMapStyle('dark');
  }, [stylesVersion, mapStyle]);
  const [mapRotationConfig, setMapRotationConfig] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('ohc_main_map_rotator_v1') || '{}');
      // Regional (national-agency / own-server) basemaps stay out of the default
      // rotation — they are blank outside their country.
      const allStyleIds = Object.keys(MAP_STYLES).filter(
        (id) => MAP_STYLES[id] && !MAP_STYLES[id].legacy && !MAP_STYLES[id].regional,
      );
      return {
        enabled: saved.enabled === true,
        intervalSeconds: Number(saved.intervalSeconds) || 60,
        selectedIds: Array.isArray(saved.selectedIds) && saved.selectedIds.length ? saved.selectedIds : allStyleIds,
      };
    } catch {
      // Regional (national-agency / own-server) basemaps stay out of the default
      // rotation — they are blank outside their country.
      const allStyleIds = Object.keys(MAP_STYLES).filter(
        (id) => MAP_STYLES[id] && !MAP_STYLES[id].legacy && !MAP_STYLES[id].regional,
      );
      return { enabled: false, intervalSeconds: 60, selectedIds: allStyleIds };
    }
  });
  const [showMapRotationMenu, setShowMapRotationMenu] = useState(false);
  const [mapRotationMenuActivity, setMapRotationMenuActivity] = useState(0);
  const [mapProjectionState, setMapProjection] = useState(initialProjection);
  const mapProjection = projectionOverride || mapProjectionState;
  // The Leaflet path applies mode/continent/watchlist filters at render time;
  // the globe consumes paths as data, so hand it the already-filtered list or
  // those filters silently stop working in 3D.
  const globeDxPaths = useMemo(
    () =>
      // filterDXPaths covers mode/continent/watchlist; the Leaflet path also
      // drops entries with no dxCall at render time, so match that here.
      filterDXPaths(dxPaths, dxFilters).filter((p) => String(p?.dxCall || '').trim()),
    [dxPaths, dxFilters],
  );
  // Enabled plugin layers the globe cannot draw: everything Leaflet-bound
  // except satellites (3D renders them natively) and the globe-capable
  // overlay subset (Maidenhead/zones/D-RAP/aurora — painted onto the globe's
  // overlay shell, unless low-memory mode disabled that shell). Used for a
  // visible note so toggling e.g. Lightning in Settings does not look like a
  // silent no-op.
  const suppressed2DLayers = useMemo(() => {
    if (mapProjection !== 'globe3d') return [];
    return getAllLayers().filter(
      (l) =>
        l.id !== 'satellites' &&
        l.id !== 'time-shift' &&
        !(!lowMemoryMode && GLOBE_OVERLAY_LAYER_IDS.includes(l.id)) &&
        (pluginLayerStates[l.id]?.enabled ?? l.defaultEnabled),
    );
  }, [mapProjection, pluginLayerStates, lowMemoryMode]);
  // Enabled/opacity for the layers the globe draws itself — same states the
  // Leaflet path uses, narrowed so unrelated layer churn doesn't repaint the
  // globe's overlay canvas.
  const globeOverlayStates = useMemo(() => {
    if (mapProjection !== 'globe3d') return null;
    const out = {};
    getAllLayers().forEach((l) => {
      if (!GLOBE_OVERLAY_LAYER_IDS.includes(l.id)) return;
      out[l.id] = {
        enabled: pluginLayerStates[l.id]?.enabled ?? l.defaultEnabled,
        opacity: pluginLayerStates[l.id]?.opacity ?? l.defaultOpacity,
      };
    });
    // APRS is not a plugin layer; its map toggle drives the globe painter (#1210).
    out.aprs = { enabled: !!showAPRS, opacity: 1 };
    return out;
  }, [mapProjection, pluginLayerStates, showAPRS]);
  // Set when a crash or chunk-load failure forces the session back to
  // Mercator: the switch must not overwrite the user's saved projection.
  // Cleared the next time they pick a projection themselves.
  const projectionPersistBlockedRef = useRef(false);
  const isAzimuthal = mapProjection === 'azimuthal';
  const isGlobe3D = mapProjection === 'globe3d';
  // Both non-Leaflet projections hide the Mercator map and its dock.
  const isLeafletHidden = isAzimuthal || isGlobe3D;

  // stylesVersion: the operator tile source can be added/removed live
  const availableBaseMapIds = useMemo(
    () => Object.keys(MAP_STYLES).filter((id) => MAP_STYLES[id] && !MAP_STYLES[id].legacy),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- MAP_STYLES is mutated in place; the version is the signal
    [stylesVersion],
  );

  useEffect(() => {
    try {
      localStorage.setItem('ohc_main_map_rotator_v1', JSON.stringify(mapRotationConfig));
    } catch {}
  }, [mapRotationConfig]);

  useEffect(() => {
    if (!mapRotationConfig.enabled) return;
    // On the globe each tick rebuilds the full sphere texture — the same cost
    // as picking that style from the dropdown by hand, and Globe3D aborts the
    // previous build's tile fetches when the style changes, so ticks never
    // stack up. Styles the globe cannot build (MODIS — its GIBS URL is
    // generated dynamically by the 2D projections, so its MAP_STYLES url is
    // empty and Globe3D would silently fall back to 'dark') are skipped in 3D,
    // matching the dropdown disabling MODIS there.
    const eligibleIds = isGlobe3D ? availableBaseMapIds.filter((id) => MAP_STYLES[id]?.url) : availableBaseMapIds;

    const selected = (mapRotationConfig.selectedIds || []).filter((id) => eligibleIds.includes(id));
    if (selected.length < 2) return;

    // The globe's floor matches the menu's smallest interval: a full-sphere
    // rebuild can take several seconds on slow links, and sub-15 s cycling
    // (only reachable via hand-edited localStorage) risks tile-provider
    // throttling, which leaves permanent holes in the texture.
    const seconds = Math.max(isGlobe3D ? 15 : 5, Number(mapRotationConfig.intervalSeconds) || 60);

    const timer = setInterval(() => {
      setMapStyle((current) => {
        const selectedNow = (mapRotationConfig.selectedIds || []).filter((id) => eligibleIds.includes(id));
        if (selectedNow.length < 2) return current;

        const currentIndex = selectedNow.indexOf(current);
        const nextStyle = selectedNow[(currentIndex + 1 + selectedNow.length) % selectedNow.length];

        try {
          const stored = JSON.parse(localStorage.getItem('openhamclock_mapSettings') || '{}');
          // Only mapStyle belongs to the rotator. Writing mapProjection here
          // would bypass projectionPersistBlockedRef and discard a saved 3D
          // preference after a fallback — the save effect owns that key.
          localStorage.setItem('openhamclock_mapSettings', JSON.stringify({ ...stored, mapStyle: nextStyle }));
        } catch {}

        return nextStyle;
      });
    }, seconds * 1000);

    return () => clearInterval(timer);
  }, [
    mapRotationConfig.enabled,
    mapRotationConfig.intervalSeconds,
    mapRotationConfig.selectedIds,
    availableBaseMapIds,
    isGlobe3D,
  ]);

  const setMainMapRotation = useCallback((next) => {
    setMapRotationConfig((prev) => ({ ...prev, ...next }));
  }, []);

  const toggleMainMapRotationStyle = useCallback(
    (styleId) => {
      setMapRotationConfig((prev) => {
        const current = new Set(prev.selectedIds || []);

        if (current.has(styleId)) current.delete(styleId);
        else current.add(styleId);

        const selectedIds = Array.from(current).filter((id) => availableBaseMapIds.includes(id));

        return { ...prev, selectedIds };
      });
    },
    [availableBaseMapIds],
  );

  const resetMapRotationMenuAutoClose = useCallback(() => {
    setMapRotationMenuActivity((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!showMapRotationMenu) return;

    const timer = setTimeout(() => {
      setShowMapRotationMenu(false);
    }, 25000);

    return () => clearTimeout(timer);
  }, [showMapRotationMenu, mapRotationMenuActivity]);

  const mainMapRotationSelected = useMemo(
    () => new Set((mapRotationConfig.selectedIds || []).filter((id) => availableBaseMapIds.includes(id))),
    [mapRotationConfig.selectedIds, availableBaseMapIds],
  );
  const [bandColorVersion, setBandColorVersion] = useState(0);
  const [editingBand, setEditingBand] = useState(null);
  const [editingColor, setEditingColor] = useState('#ff6666');
  const [bandColorOverrides, setBandColorOverrides] = useState(() => loadBandColorOverrides());
  // Tracks whether window.L (Leaflet, loaded via <script> in index.html) is ready.
  // Leaflet is NOT bundled by Vite — it's a self-hosted vendor file. If it hasn't
  // loaded by the time this component mounts, we poll and flip this flag to retry.
  const [leafletReady, setLeafletReady] = useState(() => typeof window.L !== 'undefined');
  const effectiveBandColors = useMemo(() => getEffectiveBandColors(bandColorOverrides), [bandColorOverrides]);
  const visibleBandLegendOrder = useMemo(
    () => (band630mEnabled ? BAND_LEGEND_ORDER : BAND_LEGEND_ORDER.filter((band) => band !== '630m')),
    [band630mEnabled],
  );

  const getScaledZoomLevel = (inverseMultiplier) => {
    // Ensure the input stays within 1–100
    const clamped = Math.min(Math.max(inverseMultiplier, 1), 100);

    // Normalize the input value
    const normalized = (100 - clamped) / 99;

    // Scale to range 50–250. Leaflet's default is 60. Smaller numbers zoom faster.
    return Math.round(50 + normalized * 200);
  };

  // GIBS MODIS CODE
  const [gibsOffset, setGibsOffset] = useState(0);

  // Night overlay darkness (0-100 → fillOpacity 0.0-1.0)
  const [nightDarkness, setNightDarkness] = useState(() => {
    try {
      return parseInt(localStorage.getItem('ohc_nightDarkness')) || 60;
    } catch {
      return 60;
    }
  });

  // Remote control / demo mode: `ohc:set-mapview` {projection?, basemap?, night?}
  // (hooks/app/useRemoteControl.js, useDemoMode.js). Same setters the on-map
  // buttons use, so persistence and fallbacks behave identically.
  useEffect(() => {
    const onSetMapView = (e) => {
      const d = e.detail || {};
      if (d.projection && ['mercator', 'azimuthal', 'globe3d'].includes(d.projection)) {
        projectionPersistBlockedRef.current = false;
        setMapProjection(d.projection);
      }
      if (d.basemap && MAP_STYLES[d.basemap] && !MAP_STYLES[d.basemap].legacy) setMapStyle(d.basemap);
      if (typeof d.night === 'boolean') {
        const next = d.night ? parseInt(localStorage.getItem('ohc_nightDarkness')) || 60 : 0;
        setNightDarkness(next);
      }
    };
    window.addEventListener('ohc:set-mapview', onSetMapView);
    return () => window.removeEventListener('ohc:set-mapview', onSetMapView);
  }, []);

  const getGibsUrl = (days) => {
    const date = new Date(Date.now() - (days * 24 + 12) * 60 * 60 * 1000);
    const dateStr = date.toISOString().split('T')[0];
    return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/${dateStr}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`;
  };
  // End GIBS MODIS CODE

  const [mapView, setMapView] = useState({
    center: storedSettings.center || [20, 0],
    zoom: storedSettings.zoom || 2.5,
  });

  // Map lock — prevents accidental panning/zooming (useful on touch devices)
  const [mapLocked, setMapLocked] = useState(() => {
    try {
      return localStorage.getItem('openhamclock_mapLocked') === 'true';
    } catch {
      return false;
    }
  });

  const [mapUiHidden, setMapUiHidden] = useState(() => {
    try {
      return localStorage.getItem('openhamclock_mapUiHidden') === 'true';
    } catch {
      return false;
    }
  });
  // Shared by the flat map's eye button and the globe's (Globe3D renders its
  // own copy at the top of its control column, since the Leaflet dock below
  // does not exist in 3D). Both drive the same state + persisted key.
  const toggleMapUiHidden = useCallback(() => setMapUiHidden((prev) => !prev), []);

  // Legend visibility toggle (persisted)
  const [showLegend, setShowLegend] = useState(() => {
    try {
      return localStorage.getItem('openhamclock_showLegend') !== 'false';
    } catch {
      return true;
    }
  });
  const toggleLegend = useCallback(() => {
    setShowLegend((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('openhamclock_showLegend', String(next));
      } catch {}
      return next;
    });
  }, []);

  // Compact controls (phones): one open popover at a time ('menu' | 'night'),
  // and a band legend that starts collapsed to a chip. Kept apart from the
  // persisted desktop legend setting so a phone never changes the desktop.
  // The map's root element: its width drives compact mode (a small Dockable
  // map panel goes compact even on a desktop screen).
  const mapRootRef = useRef(null);
  const mapSize = useElementSize(mapRootRef, compactControls !== false);
  const compact = useCompactMapControls(compactControls, mapSize, controlsBottomInset);
  const [compactPopover, setCompactPopover] = useState(null);
  const [compactLegendOpen, setCompactLegendOpen] = useState(false);
  const compactOverlayOpen = compact && (compactPopover !== null || compactLegendOpen);
  // A map too short even for the compact column folds its lower controls
  // into a "⋯" popover (lock, labels toggle when shown, zoom ±, night).
  const dockItems = 4 + (onToggleDXLabels && showDXPaths && Array.isArray(dxPaths) && dxPaths.length > 0 ? 1 : 0);
  const dockOverflow = compact && shouldOverflowCompactDock(mapSize.height, controlsBottomInset, dockItems);

  // An open compact popover or legend closes on any tap outside it and on
  // Escape. A tap on the map that closes one is consumed whole — it never
  // sets DX, opens a popup or starts a pan (hooks/useCompactOverlayDismiss).
  useCompactOverlayDismiss({
    enabled: compact,
    open: compactOverlayOpen,
    rootRef: mapRootRef,
    onClose: () => {
      setCompactPopover(null);
      setCompactLegendOpen(false);
    },
  });

  // Leaving compact mode (map panel resized wider) drops any open popover
  useEffect(() => {
    if (!compact) {
      setCompactPopover(null);
      setCompactLegendOpen(false);
    }
  }, [compact]);
  const toggleCompactPopover = useCallback((id) => {
    setCompactLegendOpen(false);
    setCompactPopover((cur) => (cur === id ? null : id));
  }, []);
  const legendOpen = compact ? compactLegendOpen : showLegend;
  const onLegendToggle = compact
    ? () => {
        setCompactPopover(null);
        setCompactLegendOpen((v) => !v);
      }
    : toggleLegend;

  const destinationPoint = (latDeg, lonDeg, bearingDeg, distanceDeg) => {
    const toRad = (d) => (d * Math.PI) / 180;
    const toDeg = (r) => (r * 180) / Math.PI;

    const φ1 = toRad(latDeg);
    const λ1 = toRad(lonDeg);
    const θ = toRad(bearingDeg);
    const δ = toRad(distanceDeg);

    const sinφ1 = Math.sin(φ1),
      cosφ1 = Math.cos(φ1);
    const sinδ = Math.sin(δ),
      cosδ = Math.cos(δ);

    const sinφ2 = sinφ1 * cosδ + cosφ1 * sinδ * Math.cos(θ);
    const φ2 = Math.asin(sinφ2);

    const y = Math.sin(θ) * sinδ * cosφ1;
    const x = cosδ - sinφ1 * sinφ2;
    const λ2 = λ1 + Math.atan2(y, x);

    let lon2 = ((toDeg(λ2) + 540) % 360) - 180;
    let lat2 = toDeg(φ2);

    return { lat: lat2, lon: lon2 };
  };

  const buildBearingPoints = (lat, lon, azDeg, maxDeg = 90, stepDeg = 2) => {
    const pts = [];
    for (let d = 0; d <= maxDeg; d += stepDeg) {
      const p = destinationPoint(lat, lon, azDeg, d);
      pts.push([p.lat, p.lon]);
    }
    return pts;
  };

  const initialBearingDeg = (lat1, lon1, lat2, lon2) => {
    const toRad = (d) => (d * Math.PI) / 180;
    const toDeg = (r) => (r * 180) / Math.PI;

    const φ1 = toRad(lat1);
    const φ2 = toRad(lat2);
    const Δλ = toRad(lon2 - lon1);

    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);

    const θ = Math.atan2(y, x);
    return (toDeg(θ) + 360) % 360;
  };

  useEffect(() => {
    rotatorTurnRef.current = onRotatorTurnRequest;
  }, [onRotatorTurnRequest]);

  useEffect(() => {
    rotatorEnabledRef.current = rotatorControlEnabled;
  }, [rotatorControlEnabled]);

  useEffect(() => {
    deRef.current = deLocation;
  }, [deLocation]);

  // Save map settings to localStorage when changed (merge, don't overwrite)
  useEffect(() => {
    try {
      const existing = getStoredMapSettings();
      localStorage.setItem(
        'openhamclock_mapSettings',
        JSON.stringify({
          ...existing,
          mapStyle,
          mapProjection: projectionPersistBlockedRef.current
            ? (existing.mapProjection ?? mapProjectionState)
            : mapProjectionState,
          center: mapView.center,
          zoom: mapView.zoom,
          wheelPxPerZoomLevel: getScaledZoomLevel(mouseZoom),
        }),
      );
    } catch (e) {
      console.error('Failed to save map settings:', e);
    }
  }, [mapStyle, mapProjectionState, mapView, mouseZoom]);

  // Initialize map
  useEffect(() => {
    // If map is already initialized, don't do it again
    if (!mapRef.current || mapInstanceRef.current) return;

    // Leaflet is loaded via a <script> tag in index.html (self-hosted vendor file).
    // On slow connections or if the file 404s, window.L may not be ready yet.
    // Poll for up to 5 seconds before giving up with an actionable error.
    if (typeof window.L === 'undefined') {
      let attempts = 0;
      const maxAttempts = 50; // 50 × 100ms = 5 seconds
      const poll = setInterval(() => {
        attempts++;
        if (typeof window.L !== 'undefined') {
          clearInterval(poll);
          setLeafletReady(true); // triggers a re-render → re-runs this effect with L defined
        } else if (attempts >= maxAttempts) {
          clearInterval(poll);
          console.error(
            'Leaflet failed to load after 5s. ' +
              'Check that /vendor/leaflet/leaflet.js is accessible. ' +
              'Run: bash scripts/vendor-download.sh',
          );
        }
      }, 100);
      return () => clearInterval(poll);
    }

    const L = window.L;

    const map = L.map(mapRef.current, {
      center: mapView.center,
      zoom: mapView.zoom,
      minZoom: 1,
      maxZoom: 18,
      worldCopyJump: true,
      zoomControl: false,
      zoomSnap: 0.1,
      zoomDelta: 0.25,
      wheelPxPerZoomLevel: getScaledZoomLevel(mouseZoom),
      maxBounds: [
        [-90, -Infinity],
        [90, Infinity],
      ],
      maxBoundsViscosity: 0.8,
    });

    // --- night pane ---
    map.createPane('nightPane');
    const nightPane = map.getPane('nightPane');
    nightPane.style.zIndex = 650;
    nightPane.style.pointerEvents = 'none';
    nightPane.id = 'night-lights-pane';

    // Initial tile layer (Base Day Map)
    tileLayerRef.current = L.tileLayer(MAP_STYLES[mapStyle].url.replace('{lang}', mapLang), {
      attribution: MAP_STYLES[mapStyle].attribution,
      noWrap: false,
      crossOrigin: 'anonymous',
      ...tileSourceOptions(MAP_STYLES[mapStyle]),
    }).addTo(map);

    // Day/night terminator
    terminatorRef.current = createTerminator({
      resolution: 2,
      fillOpacity: nightDarkness / 100,
      fillColor: '#000010',
      color: '#ffaa00',
      weight: 2,
      dashArray: '5, 5',
      wrap: false,
    }).addTo(map);

    // Refresh terminator immediately to set initial position. The night
    // polygon follows the display time (utils/displayTime.js), so a time
    // shift moves it at once rather than on the next minute tick.
    const refreshTerminator = () => {
      if (terminatorRef.current) {
        terminatorRef.current.setTime(displayNow());
        const path = terminatorRef.current.getElement();
        if (path) {
          path.classList.add('terminator-path');
        }
      }
    };
    setTimeout(refreshTerminator, 100);

    const terminatorInterval = setInterval(refreshTerminator, 60000);
    const unsubTerminatorShift = subscribeDisplayTime(refreshTerminator);

    map.on('moveend', () => {
      try {
        const center = map.getCenter();
        const zoom = map.getZoom();
        setMapView({ center: [center.lat, center.lng], zoom });
        // Offline area packs: "download the current map view"
        publishMapViewport({ bounds: map.getBounds(), zoom });
      } catch {
        // Leaflet may throw if map panes are gone during resize/unmount
      }
    });

    // Click handler:
    // - Shift+click => turn rotator toward clicked point (if enabled)
    // - Normal click => set DX (only if not locked)
    map.on('click', (e) => {
      // Normalize longitude to -180..180
      let lon = e.latlng.lng;
      while (lon > 180) lon -= 360;
      while (lon < -180) lon += 360;

      const oe = e?.originalEvent;
      const isShift = !!oe?.shiftKey || (typeof oe?.getModifierState === 'function' && oe.getModifierState('Shift'));

      // SHIFT+click => turn rotator (do NOT move DX)
      if (isShift && rotatorEnabledRef.current && typeof rotatorTurnRef.current === 'function') {
        const de = deRef.current;
        if (de?.lat != null && de?.lon != null) {
          const az = initialBearingDeg(de.lat, de.lon, e.latlng.lat, lon);
          // Never allow an async failure here to create an unhandled rejection.
          Promise.resolve(rotatorTurnRef.current(az)).catch(() => {});
          return;
        }
      }

      // Normal click => move DX (only if not locked)
      if (onDXChange && !dxLockedRef.current) {
        onDXChange({ lat: e.latlng.lat, lon });
      }
    });

    mapInstanceRef.current = map;
    if (onMapReady) onMapReady(map);
    try {
      publishMapViewport({ bounds: map.getBounds(), zoom: map.getZoom() });
    } catch {
      // Bounds are unavailable until the container has a size — moveend
      // publishes them once it does.
    }

    // Apply initial map lock state if saved
    if (mapLocked) {
      [map.dragging, map.touchZoom, map.doubleClickZoom, map.scrollWheelZoom, map.boxZoom, map.keyboard].forEach(
        (h) => {
          if (h) h.disable();
        },
      );
    }
    if (mapUiHidden) {
      const controlContainer = map._controlContainer;
      if (controlContainer) controlContainer.style.display = 'none';
      const zc = map.zoomControl?.getContainer();
      if (zc) zc.style.display = 'none';
    }

    const resizeObserver = new ResizeObserver(() => {
      try {
        if (mapInstanceRef.current && mapRef.current && mapRef.current.isConnected) {
          mapInstanceRef.current.invalidateSize();
        }
      } catch {
        // Leaflet may throw if the container was removed mid-resize
      }
    });
    resizeObserver.observe(mapRef.current);

    // Click handler for callsigns in map popups — delegated from map container.
    // Catches clicks on [data-map-call] elements inside .leaflet-popup-content
    // and shows the callsign info popup instead of opening a new tab.
    const handlePopupCallsignClick = (e) => {
      const popupContent = e.target.closest('.leaflet-popup-content');
      if (!popupContent) return;
      const hist = e.target.closest('[data-aprs-history]');
      if (hist) {
        e.stopPropagation();
        requestAprsHistory(hist.getAttribute('data-aprs-history'));
        return;
      }
      const replyBtn = e.target.closest('[data-wsjtx-reply]');
      if (replyBtn) {
        e.stopPropagation();
        e.preventDefault();
        requestWsjtxReply(replyBtn.getAttribute('data-wsjtx-reply'));
        return;
      }
      const el = e.target.closest('[data-map-call]');
      if (!el) return;
      e.stopPropagation();
      const call = el.getAttribute('data-map-call');
      if (!call) return;
      const lat = el.getAttribute('data-loc-lat');
      const lon = el.getAttribute('data-loc-lon');
      const location = lat != null && lon != null ? { lat: parseFloat(lat), lon: parseFloat(lon) } : undefined;
      showPopup(call, el, location);
    };
    mapRef.current.addEventListener('click', handlePopupCallsignClick);

    return () => {
      clearInterval(terminatorInterval);
      unsubTerminatorShift();
      resizeObserver.disconnect();
      mapRef.current?.removeEventListener('click', handlePopupCallsignClick);
      mapInstanceRef.current = null;
      try {
        map.remove();
      } catch {
        // Leaflet may throw during teardown if DOM was already removed
      }
    };
  }, [leafletReady]); // leafletReady flips to true once window.L is confirmed available

  // Unpin a pinned spot popup when the user clicks anywhere on the map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const handleMapClick = () => {
      touchPendingRef.current = null;
      const pinned = pinnedPopupRef.current;
      if (pinned.marker) {
        pinned.marker.closePopup();
        clearTimeout(pinned.timer);
        pinned.marker = null;
        pinned.timer = null;
      }
    };
    map.on('click', handleMapClick);
    return () => map.off('click', handleMapClick);
  }, [leafletReady]);

  // "Bring this station into view" requests from panel rows (#1182). Pans only
  // when the target is off-screen (or the request is forced), then drops a
  // self-removing pulse ring so the eye finds the target in a busy view.
  // Under the azimuthal projection the pulse goes on its transparent Leaflet
  // overlay. Bounds are not meaningful, so ordinary focus requests do not pan;
  // a forced request (Follow on map) does. The 3D globe answers the same
  // event itself (#1210).
  const focusPulseRef = useRef(null);
  useEffect(() => {
    if (isGlobe3D) return;
    const handleFocus = (e) => {
      const map = isAzimuthal ? azimuthalMapRef.current : mapInstanceRef.current;
      const d = e.detail;
      if (!map || !d || !Number.isFinite(d.lat) || !Number.isFinite(d.lon)) return;
      const lon = isAzimuthal ? d.lon : nearestWrappedLon(map.getCenter().lng, d.lon);
      const target = [d.lat, lon];
      const inView = isAzimuthal ? false : isInView(map.getBounds(), d.lat, d.lon);
      if (shouldPanToFocus({ isAzimuthal, force: d.force, inView })) {
        // Azimuthal zoom is a disc radius, not a Mercator level: keep the
        // current zoom so Follow does not shrink the map to a speck.
        const zoom = isAzimuthal ? map.getZoom() : d.zoom;
        if (Number.isFinite(zoom)) map.setView(target, zoom, { animate: true });
        else map.panTo(target, { animate: true });
      }
      const prev = focusPulseRef.current;
      if (prev) {
        clearTimeout(prev.timer);
        try {
          map.removeLayer(prev.marker);
        } catch {
          /* already gone */
        }
      }
      const { state: santaFocus } = readSantaOverlay();
      const focusLonDelta = Math.abs(((((santaFocus.lon - d.lon) % 360) + 540) % 360) - 180);
      const focusingSanta = santaFocus.visible && Math.abs(santaFocus.lat - d.lat) < 2 && focusLonDelta < 2;
      // Follow-on-map targets Santa. The pulse rings would cover the sleigh,
      // and the team is already the thing the eye should find.
      if (focusingSanta) {
        focusPulseRef.current = null;
        return;
      }
      const marker = L.marker(target, {
        icon: L.divIcon({
          className: 'map-focus-pulse',
          html: '<span></span><span></span><span></span>',
          iconSize: [0, 0],
        }),
        interactive: false,
        keyboard: false,
        zIndexOffset: 25000,
      }).addTo(map);
      const timer = setTimeout(() => {
        try {
          map.removeLayer(marker);
        } catch {
          /* map torn down */
        }
        if (focusPulseRef.current?.marker === marker) focusPulseRef.current = null;
      }, MAP_FOCUS_PULSE_MS);
      focusPulseRef.current = { marker, timer };
      const { state: santaState } = readSantaOverlay();
      if (santaState.visible) {
        const santaPts = santaMarkerOffsets(isAzimuthal ? 'azimuthal' : 'mercator').map((offset) =>
          map.latLngToContainerPoint([santaState.lat, santaState.lon + offset]),
        );
        const pulsePt = map.latLngToContainerPoint(marker.getLatLng());
        if (santaPts.some((santa) => santaMarkerOverlapsPoint(santa.x, santa.y, pulsePt.x, pulsePt.y, 28))) {
          marker.setOpacity(0);
          const el = marker.getElement?.();
          if (el) {
            el.style.visibility = 'hidden';
            el.style.pointerEvents = 'none';
          }
        }
      }
    };
    window.addEventListener(MAP_FOCUS_EVENT, handleFocus);
    return () => {
      window.removeEventListener(MAP_FOCUS_EVENT, handleFocus);
      const prev = focusPulseRef.current;
      if (prev) {
        clearTimeout(prev.timer);
        try {
          mapInstanceRef.current?.removeLayer(prev.marker);
        } catch {
          /* map torn down */
        }
        focusPulseRef.current = null;
      }
    };
  }, [leafletReady, isAzimuthal, isGlobe3D, azimuthalMapReady]);

  // Update the value for how many scroll pixels count as a zoom level
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    mapInstanceRef.current.options.wheelPxPerZoomLevel = getScaledZoomLevel(mouseZoom);
  }, [mouseZoom]);

  // Apply map lock — disable all navigation interactions while keeping click-through
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const handlers = [map.dragging, map.touchZoom, map.doubleClickZoom, map.scrollWheelZoom, map.boxZoom, map.keyboard];

    handlers.forEach((h) => {
      if (h) mapLocked ? h.disable() : h.enable();
    });

    // Hide/show zoom control
    const zoomControl = map.zoomControl;
    if (zoomControl) {
      const el = zoomControl.getContainer();
      if (el) el.style.display = mapLocked ? 'none' : '';
    }

    // Persist to localStorage
    try {
      localStorage.setItem('openhamclock_mapLocked', mapLocked ? 'true' : 'false');
    } catch {}
  }, [mapLocked]);

  // Persist global map UI visibility toggle
  useEffect(() => {
    try {
      localStorage.setItem('openhamclock_mapUiHidden', mapUiHidden ? 'true' : 'false');
    } catch {}
  }, [mapUiHidden]);

  // Hide/show Leaflet controls and plugin widgets created outside React
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const display = mapUiHidden ? 'none' : '';
    const controlContainer = map._controlContainer;
    if (controlContainer) controlContainer.style.display = display;

    const externalWidgetSelectors = [
      '.grayline-control',
      '.muf-map-control',
      '.voacap-heatmap-control',
      '.rbn-control',
      '.lightning-stats',
      '.lightning-proximity',
      '.wspr-filter-control',
      '.wspr-stats',
      '.wspr-legend',
      '.wspr-chart',
    ];
    externalWidgetSelectors.forEach((selector) => {
      document.querySelectorAll(selector).forEach((el) => {
        el.style.display = display;
      });
    });
  }, [mapUiHidden, pluginLayerStates]);

  // Update tile layer and handle night light clipping
  useEffect(() => {
    if (!mapInstanceRef.current || !tileLayerRef.current) return;
    if (!MAP_STYLES[mapStyle]) return; // removed own tile source — the fallback effect switches style
    const map = mapInstanceRef.current;

    // Remove old tile layer completely — setUrl() doesn't flush the tile cache,
    // leaving stale "Map data not yet available" tiles visible until zoom/pan.
    map.removeLayer(tileLayerRef.current);

    // Determine the URL: Use the dynamic GIBS generator if 'MODIS' is selected
    let url = MAP_STYLES[mapStyle].url.replace('{lang}', mapLang);
    if (mapStyle === 'MODIS') {
      url = getGibsUrl(gibsOffset);
    }

    // Create fresh tile layer with correct attribution and options
    tileLayerRef.current = L.tileLayer(url, {
      attribution: MAP_STYLES[mapStyle].attribution,
      noWrap: false,
      crossOrigin: 'anonymous',
      ...tileSourceOptions(MAP_STYLES[mapStyle]),
      // NASA GIBS tiles only cover -180..180; other tile providers wrap naturally
      ...(mapStyle === 'MODIS'
        ? {
            bounds: [
              [-85, -180],
              [85, 180],
            ],
          }
        : {}),
    }).addTo(map);

    // 3. Terminator Shadow (Gray Line) Set Color to transparent to hide terminator vertical lines at 180° and -180°
    if (terminatorRef.current) {
      terminatorRef.current.setStyle({
        fillOpacity: nightDarkness / 100,
        fillColor: '#000008',
        color: 'transparent',
        weight: 2,
      });

      if (typeof terminatorRef.current.bringToFront === 'function') {
        terminatorRef.current.bringToFront();
      }
    }

    // If you have a countries overlay, ensure it stays visible
    if (countriesLayerRef.current?.length) {
      countriesLayerRef.current.forEach((l) => {
        try {
          l.bringToFront();
        } catch (e) {}
      });
    }

    // 4. Handle Clipping Mask
    const updateMask = () => {
      const nightPane = document.getElementById('night-lights-pane');
      const terminatorPath = document.querySelector('.terminator-path');

      if (nightPane && terminatorPath) {
        const pathData = terminatorPath.getAttribute('d');
        if (pathData) {
          nightPane.style.clipPath = `path('${pathData}')`;
          nightPane.style.webkitClipPath = `path('${pathData}')`;
        }
      }
    };

    updateMask();
    const maskInterval = setInterval(updateMask, 3000);

    return () => clearInterval(maskInterval);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stylesVersion: an edited own tile source reloads the layer
  }, [mapStyle, gibsOffset, stylesVersion]);

  // Offline area packs read the current basemap (which style to download,
  // and whether the map is on the style a pack was saved for).
  useEffect(() => {
    publishMapViewport({ styleId: mapStyle });
  }, [mapStyle]);

  // Live-update night overlay darkness when slider changes
  useEffect(() => {
    if (terminatorRef.current) {
      terminatorRef.current.setStyle({ fillOpacity: nightDarkness / 100 });
    }
    try {
      localStorage.setItem('ohc_nightDarkness', String(nightDarkness));
    } catch {}
  }, [nightDarkness]);

  // End code dynamic GIBS generator if 'MODIS' is selected

  // Countries overlay for "Countries" map style
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    // Remove existing countries layers (all world copies)
    countriesLayerRef.current.forEach((layer) => {
      try {
        map.removeLayer(layer);
      } catch (e) {}
    });
    countriesLayerRef.current = [];

    // Only add overlay for countries style
    if (!MAP_STYLES[mapStyle]?.countriesOverlay) return;

    // Palette + hash live in utils/countriesBasemap.js, shared with the 3D
    // globe's texture builder so both projections color countries identically.
    const hashColor = countryColor;

    // Deep-shift all coordinates in a GeoJSON geometry by a longitude offset
    const shiftCoords = (coords, offset) => {
      if (typeof coords[0] === 'number') {
        // [lon, lat] point
        return [coords[0] + offset, coords[1]];
      }
      return coords.map((c) => shiftCoords(c, offset));
    };

    const shiftGeoJSON = (geojson, offset) => {
      if (offset === 0) return geojson;
      return {
        ...geojson,
        features: geojson.features.map((f) => ({
          ...f,
          geometry: {
            ...f.geometry,
            coordinates: shiftCoords(f.geometry.coordinates, offset),
          },
        })),
      };
    };

    // Fetch world countries GeoJSON (Natural Earth 110m simplified, ~240KB;
    // session-cached, shared with the globe texture builder)
    fetchCountriesGeojson()
      .then((geojson) => {
        if (!mapInstanceRef.current) return;

        const styleFunc = (feature) => {
          const name = feature.properties?.name || feature.id || 'Unknown';
          return {
            fillColor: hashColor(name),
            fillOpacity: 0.65,
            color: '#fff',
            weight: 1,
            opacity: 0.8,
          };
        };

        // Create 3 world copies: left (-360), center (0), right (+360)
        for (const offset of [-360, 0, 360]) {
          const shifted = shiftGeoJSON(geojson, offset);
          const layer = L.geoJSON(shifted, {
            style: styleFunc,
            // Only add tooltips to center copy to avoid duplicates
            onEachFeature:
              offset === 0
                ? (feature, layer) => {
                    const name = feature.properties?.name || 'Unknown';
                    layer.bindTooltip(name, {
                      sticky: true,
                      className: 'country-tooltip',
                      direction: 'top',
                      offset: [0, -5],
                    });
                  }
                : undefined,
          }).addTo(map);

          countriesLayerRef.current.push(layer);
        }

        // Ensure countries layers are below markers but above tiles
        countriesLayerRef.current.forEach((l) => l.bringToBack());
        // Put tile layer behind countries
        if (tileLayerRef.current) tileLayerRef.current.bringToBack();
        // Terminator on top
        if (terminatorRef.current) terminatorRef.current.bringToFront();
      })
      .catch((err) => {
        console.warn('Could not load countries GeoJSON:', err);
      });

    return () => {
      try {
        if (rotatorLineRef.current) {
          map.removeLayer(rotatorLineRef.current);
          rotatorLineRef.current = null;
        }
        if (rotatorTargetRef.current) {
          map.removeLayer(rotatorTargetRef.current);
          rotatorTargetRef.current = null;
        }
        if (rotatorGlowRef.current) {
          map.removeLayer(rotatorGlowRef.current);
          rotatorGlowRef.current = null;
        }
      } catch {}
    };
  }, [mapStyle]);

  const syncSantaStationOverlap = useCallback(() => {
    const map = isAzimuthal ? azimuthalMapRef.current : mapInstanceRef.current;
    if (!map) return;
    const { state } = readSantaOverlay();
    const stationMarkers = [...deMarkerRef.current, ...dxMarkerRef.current];
    const pulseMarker = focusPulseRef.current?.marker;
    const setHidden = (marker, hidden) => {
      marker.setOpacity(hidden ? 0 : 1);
      const el = marker.getElement?.();
      if (!el) return;
      el.style.visibility = hidden ? 'hidden' : '';
      el.style.pointerEvents = hidden ? 'none' : '';
    };
    if (!state.visible) {
      stationMarkers.forEach((marker) => setHidden(marker, false));
      if (pulseMarker) setHidden(pulseMarker, false);
      return;
    }
    const santaPts = santaMarkerOffsets(isAzimuthal ? 'azimuthal' : 'mercator').map((offset) =>
      map.latLngToContainerPoint([state.lat, state.lon + offset]),
    );
    const overlapsSanta = (marker) => {
      const point = map.latLngToContainerPoint(marker.getLatLng());
      return santaPts.some((santa) => santaMarkerOverlapsPoint(santa.x, santa.y, point.x, point.y, 28));
    };
    // Azimuthal DE/DX are painted on the canvas and skipped there when they
    // overlap Santa. The Leaflet copies belong to the flat map.
    if (!isAzimuthal) stationMarkers.forEach((marker) => setHidden(marker, overlapsSanta(marker)));
    if (pulseMarker) setHidden(pulseMarker, overlapsSanta(pulseMarker));
  }, [isAzimuthal]);

  // Update DE/DX markers
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    // Remove old markers
    deMarkerRef.current.forEach((m) => map.removeLayer(m));
    deMarkerRef.current = [];
    dxMarkerRef.current.forEach((m) => map.removeLayer(m));
    dxMarkerRef.current = [];

    if (!showDeDxMarkers) return;

    // DE Marker — replicate across world copies
    replicatePoint(deLocation.lat, deLocation.lon).forEach(([lat, lon]) => {
      const deIcon = L.divIcon({
        className: 'custom-marker de-marker',
        html: 'DE',
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      const html = `<b>DE - Your Location</b><br>${esc(latLonToMaidenhead({ lat: deLocation.lat, lon: deLocation.lon }))}<br>${deLocation.lat.toFixed(4)}°, ${deLocation.lon.toFixed(4)}°`;
      const m = L.marker([lat, lon], { icon: deIcon, zIndexOffset: 20000 }).addTo(map);
      attachPopupWeather(m, lat, lon, html);
      deMarkerRef.current.push(m);
    });

    // DX Marker — replicate across world copies
    replicatePoint(dxLocation.lat, dxLocation.lon).forEach(([lat, lon]) => {
      const dxIcon = L.divIcon({
        className: 'custom-marker dx-marker',
        html: 'DX',
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      const baseHtml = `<b>DX - Target</b><br>${esc(latLonToMaidenhead({ lat: dxLocation.lat, lon: dxLocation.lon }))}<br>${dxLocation.lat.toFixed(4)}°, ${dxLocation.lon.toFixed(4)}°`;
      const m = L.marker([lat, lon], { icon: dxIcon, zIndexOffset: 19000 }).addTo(map);
      attachPopupWeather(m, lat, lon, baseHtml);
      dxMarkerRef.current.push(m);
    });
    syncSantaStationOverlap();
  }, [deLocation, dxLocation, allUnits, dxWeatherAllowed, showDeDxMarkers]);

  // ── Christmas easter egg: Santa on the flat map ──
  // Companion to the 3D globe's sleigh (see Globe3D + src/utils/santa.js):
  // the approved side-view sleigh team at Santa's current position on
  // 24–25 December, refreshed every 30 s. The art faces right and flips so
  // Rudolph leads in the direction of travel. getSantaState is not visible
  // on any other day, so the effect costs one cheap call per tick the rest
  // of the year.
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;
    const leaflet = window.L;
    if (!leaflet) return;
    const clear = () => {
      santaMarkerRef.current.forEach((m) => {
        try {
          map.removeLayer(m);
        } catch (e) {}
      });
      santaMarkerRef.current = [];
      syncSantaStationOverlap();
    };
    const update = () => {
      const { clock, state: st } = readSantaOverlay();
      if (!st.visible) {
        clear();
        return;
      }
      const popup = santaPopupHtml(st, clock.simulated);
      const offsets = santaMarkerOffsets('mercator');
      if (santaMarkerRef.current.length !== offsets.length) clear();
      offsets.forEach((offset, i) => {
        const lon = st.lon + offset;
        const heading = santaScreenHeading(map, st.lat, lon, st.heading);
        const icon = santaMarkerIcon(leaflet, heading);
        const existing = santaMarkerRef.current[i];
        if (existing) {
          existing.setLatLng([st.lat, lon]);
          existing.setIcon(icon);
          existing.setZIndexOffset(SANTA_MARKER_Z_INDEX);
          existing.setPopupContent(popup);
          return;
        }
        const m = L.marker([st.lat, lon], { icon, zIndexOffset: SANTA_MARKER_Z_INDEX })
          .bindPopup(popup, { autoPan: true })
          .addTo(map);
        santaMarkerRef.current[i] = m;
      });
      syncSantaStationOverlap();
    };
    update();
    map.on('zoomend moveend', update);
    const interval = setInterval(update, 30_000);
    return () => {
      map.off('zoomend moveend', update);
      clearInterval(interval);
      clear();
    };
  }, [leafletReady, syncSantaStationOverlap]);

  // Update sun/moon markers every 60 seconds (matches terminator refresh)
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    const updateCelestial = () => {
      // Remove previous markers
      sunMarkerRef.current.forEach((m) => {
        try {
          map.removeLayer(m);
        } catch (e) {}
      });
      moonMarkerRef.current.forEach((m) => {
        try {
          map.removeLayer(m);
        } catch (e) {}
      });
      sunMarkerRef.current = [];
      moonMarkerRef.current = [];

      const now = displayNow();
      // World copy offsets so sun/moon appear on all visible map copies
      const worldOffsets = [-360, 0, 360];

      // Sun marker — SVG sun with rays
      const sunPos = getSunPosition(now);
      const sunSvg = `<svg width="28" height="28" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="sg"><stop offset="0%" stop-color="#fff8a0"/><stop offset="50%" stop-color="#ffdd00"/><stop offset="100%" stop-color="#ff9900"/></radialGradient></defs>
        <g stroke="#ffaa00" stroke-width="1.5" stroke-linecap="round">
          <line x1="14" y1="1" x2="14" y2="5"/><line x1="14" y1="23" x2="14" y2="27"/>
          <line x1="1" y1="14" x2="5" y2="14"/><line x1="23" y1="14" x2="27" y2="14"/>
          <line x1="4.8" y1="4.8" x2="7.6" y2="7.6"/><line x1="20.4" y1="20.4" x2="23.2" y2="23.2"/>
          <line x1="23.2" y1="4.8" x2="20.4" y2="7.6"/><line x1="4.8" y1="23.2" x2="7.6" y2="20.4"/>
        </g>
        <circle cx="14" cy="14" r="7" fill="url(#sg)" stroke="#ffaa00" stroke-width="1"/>
      </svg>`;
      for (const offset of worldOffsets) {
        const sunIcon = L.divIcon({
          className: 'sun-marker-icon',
          html: sunSvg,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });
        const m = L.marker([sunPos.lat, sunPos.lon + offset], { icon: sunIcon })
          .bindPopup(`<b>Subsolar Point</b><br>${sunPos.lat.toFixed(1)}°, ${sunPos.lon.toFixed(1)}°`)
          .addTo(map);
        sunMarkerRef.current.push(m);
      }

      // Moon marker — SVG crescent moon
      const moonPos = getMoonPosition(now);
      const moonSvg = `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="mg" cx="40%" cy="40%"><stop offset="0%" stop-color="#f0f0ff"/><stop offset="100%" stop-color="#b0b0cc"/></radialGradient></defs>
        <circle cx="12" cy="12" r="9" fill="url(#mg)" stroke="#aaaacc" stroke-width="1"/>
        <circle cx="16" cy="10" r="7" fill="rgba(0,0,20,0.85)"/>
      </svg>`;
      for (const offset of worldOffsets) {
        const moonIcon = L.divIcon({
          className: 'moon-marker-icon',
          html: moonSvg,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });
        const m = L.marker([moonPos.lat, moonPos.lon + offset], { icon: moonIcon })
          .bindPopup(`<b>Sublunar Point</b><br>${moonPos.lat.toFixed(1)}°, ${moonPos.lon.toFixed(1)}°`)
          .addTo(map);
        moonMarkerRef.current.push(m);
      }
    };

    // Initial render
    updateCelestial();

    // Update every 60 seconds to match terminator, and at once on a time shift
    const interval = setInterval(updateCelestial, 60000);
    const unsubShift = subscribeDisplayTime(updateCelestial);
    return () => {
      clearInterval(interval);
      unsubShift();
      sunMarkerRef.current.forEach((m) => {
        try {
          map.removeLayer(m);
        } catch (e) {}
      });
      moonMarkerRef.current.forEach((m) => {
        try {
          map.removeLayer(m);
        } catch (e) {}
      });
    };
  }, []);

  // Update DX paths
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    // Remove old DX paths
    dxPathsLinesRef.current.forEach((l) => map.removeLayer(l));
    dxPathsLinesRef.current = [];
    dxPathsMarkersRef.current.forEach((m) => map.removeLayer(m));
    dxPathsMarkersRef.current = [];

    // Add new DX paths if enabled (and not replaying history)
    if (showDXPaths && !historyScrubbing && dxPaths && dxPaths.length > 0) {
      const filteredPaths = filterDXPaths(dxPaths, dxFilters);

      filteredPaths.forEach((path) => {
        const dxCall = String(path.dxCall || '').trim();
        if (!dxCall) return;
        const band = bandFromAnyFrequency(path.freq);
        if (!bandPassesMapFilter(band)) return;

        try {
          if (
            !Number.isFinite(path.spotterLat) ||
            !Number.isFinite(path.spotterLon) ||
            !Number.isFinite(path.dxLat) ||
            !Number.isFinite(path.dxLon)
          )
            return;

          const pathPoints = getGreatCirclePoints(path.spotterLat, path.spotterLon, path.dxLat, path.dxLon);

          if (!pathPoints || !Array.isArray(pathPoints) || pathPoints.length === 0) return;

          const freq = parseFloat(path.freq);
          const color = getBandColor(freq);

          const isHovered = hoveredSpot && hoveredSpot.call?.toUpperCase() === path.dxCall?.toUpperCase();

          // Render polyline on all 3 world copies so it's visible across the dateline
          replicatePath(pathPoints).forEach((copy) => {
            const line = L.polyline(copy, {
              color: isHovered ? '#ffffff' : color,
              weight: isHovered ? 4 : 1.5,
              opacity: isHovered ? 1 : 0.5,
            }).addTo(map);
            if (isHovered) line.bringToFront();
            dxPathsLinesRef.current.push(line);
          });

          // Render circleMarker on all 3 world copies
          // IOTA reference from the comment → "IOTA EU-005 · Great Britain" line in the popup
          const pathIota = extractIota(path.comment);
          const iotaHtml = pathIota
            ? `<br><span style="color: var(--accent-cyan); font-size: 11px">IOTA ${esc(pathIota)}${iotaName(pathIota) ? ' · ' + esc(iotaName(pathIota)) : ''}</span>`
            : '';
          const dxPopupHtml = `<b data-map-call="${esc(dxCall)}" data-loc-lat="${path.dxLat}" data-loc-lon="${path.dxLon}" style="color: ${color}" onmouseenter="this.style.color='var(--accent-white)';this.style.fontWeight='bold'" onmouseleave="this.style.color='${color}';this.style.fontWeight=''">${esc(dxCall)}</b><br>${esc(path.freq)} MHz<br>by <span data-map-call="${esc(path.spotter)}" data-loc-lat="${path.spotterLat}" data-loc-lon="${path.spotterLon}">${esc(path.spotter)}</span>${iotaHtml}`;
          replicatePoint(path.dxLat, path.dxLon).forEach(([lat, lon]) => {
            const dxCircle = L.circleMarker([lat, lon], {
              radius: isHovered ? 12 : 6,
              fillColor: isHovered ? '#ffffff' : color,
              color: isHovered ? color : '#fff',
              weight: isHovered ? 3 : 1.5,
              opacity: 1,
              fillOpacity: isHovered ? 1 : 0.9,
              interactive: !isTouchDeviceRef.current,
            })
              .bindPopup(dxPopupHtml)
              .addTo(map);

            bindHoverGlow(dxCircle, [lat, lon], color, dxPathsMarkersRef);

            if (onSpotClick) {
              if (!isTouchDeviceRef.current) {
                bindSpotClick(dxCircle, () => onSpotClick(path));
              } else {
                addTouchGhost(
                  'circle',
                  [lat, lon],
                  dxPopupHtml,
                  () => onSpotClick(path),
                  dxPathsMarkersRef,
                  dxCircle,
                  color,
                );
              }
            }

            if (isHovered) dxCircle.bringToFront();
            dxPathsMarkersRef.current.push(dxCircle);
          });

          // Add label if enabled — replicate across world copies. The text
          // follows the Map Layers "Spot labels" mode (call / prefix / freq);
          // labels within "Min label dist" of DE are suppressed unless hovered.
          const dxLabelText = isHovered
            ? dxCall
            : showDXLabels && !spotLabelSuppressed(deLocation, path.dxLat, path.dxLon, spotLabelMinKm)
              ? spotLabelText(spotLabelMode, { call: dxCall, freq: path.freq })
              : null;
          if (dxLabelText) {
            const labelIcon = L.divIcon({
              className: '',
              html: `<span style="display:inline-block;background:${isHovered ? '#fff' : color};color:${isHovered ? color : '#000'};padding:${isHovered ? '3px 6px' : '2px 5px'};border-radius:3px;font-family:var(--font-mono);font-size:${isHovered ? '12px' : '11px'};font-weight:700;white-space:nowrap;border:1px solid ${isHovered ? color : 'rgba(0,0,0,0.5)'};box-shadow:0 1px ${isHovered ? '4px' : '2px'} rgba(0,0,0,${isHovered ? '0.5' : '0.3'});line-height:1.1;">${esc(dxLabelText)}</span>`,
              iconSize: [0, 0],
              iconAnchor: [0, 0],
            });
            replicatePoint(path.dxLat, path.dxLon).forEach(([lat, lon]) => {
              const label = L.marker([lat, lon], {
                icon: labelIcon,
                interactive: !isTouchDeviceRef.current,
                zIndexOffset: isHovered ? 10000 : 0,
              })
                .bindPopup(dxPopupHtml)
                .addTo(map);

              bindHoverGlow(label, [lat, lon], color, dxPathsMarkersRef);

              if (onSpotClick) {
                if (!isTouchDeviceRef.current) {
                  bindSpotClick(label, () => onSpotClick(path));
                } else {
                  addTouchGhost(
                    'icon',
                    [lat, lon],
                    dxPopupHtml,
                    () => onSpotClick(path),
                    dxPathsMarkersRef,
                    label,
                    color,
                  );
                }
              }

              dxPathsMarkersRef.current.push(label);
            });
          }
        } catch (err) {
          console.error('Error rendering DX path:', err);
        }
      });
    }
  }, [
    dxPaths,
    dxFilters,
    showDXPaths,
    historyScrubbing,
    showDXLabels,
    hoveredSpot,
    bandColorVersion,
    bandPassesMapFilter,
    spotLabelMode,
    spotLabelMinKm,
    deLocation,
  ]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || typeof L === 'undefined') return;

    const lat = deLocation?.lat;
    const lon = deLocation?.lon;

    const aRaw = rotatorAzimuth ?? rotatorLastGoodAzimuth;
    const az = Number.isFinite(aRaw) ? ((aRaw % 360) + 360) % 360 : null;

    // If disabled or no DE/azimuth, remove layer if it exists
    if (!showRotatorBearing || !Number.isFinite(lat) || !Number.isFinite(lon) || az == null) {
      if (rotatorLineRef.current) {
        map.removeLayer(rotatorLineRef.current);
        rotatorLineRef.current = null;
      }
      if (rotatorGlowRef.current) {
        map.removeLayer(rotatorGlowRef.current);
        rotatorGlowRef.current = null;
      }
      return;
    }

    let points = buildBearingPoints(lat, lon, az, 95, 2);
    points = unwrapLonPath(points);

    // Create if missing
    if (!rotatorGlowRef.current) {
      rotatorGlowRef.current = L.polyline(points, {
        color: 'rgba(0,255,255,0.20)',
        weight: 8,
        opacity: 1,
        dashArray: '10 10',
        className: 'ohc-rotator-bearing-glow',
        interactive: false,
      }).addTo(map);
    } else {
      rotatorGlowRef.current.setLatLngs(points);
    }

    if (!rotatorLineRef.current) {
      rotatorLineRef.current = L.polyline(points, {
        color: 'rgba(0,255,255,0.78)',
        weight: 2.4,
        opacity: rotatorIsStale ? 0.55 : 1,
        dashArray: '10 10',
        className: 'ohc-rotator-bearing',
        interactive: false,
      }).addTo(map);
    } else {
      rotatorLineRef.current.setLatLngs(points);
      rotatorLineRef.current.setStyle({ opacity: rotatorIsStale ? 0.55 : 1 });
    }
  }, [showRotatorBearing, deLocation?.lat, deLocation?.lon, rotatorAzimuth, rotatorLastGoodAzimuth, rotatorIsStale]);

  // Commanded azimuth (auto-track) — same bearing geometry as the live beam,
  // amber, only while it differs from where the rotator actually points.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || typeof L === 'undefined') return;
    const lat = deLocation?.lat;
    const lon = deLocation?.lon;
    const target = Number.isFinite(rotatorTargetAzimuth) ? ((rotatorTargetAzimuth % 360) + 360) % 360 : null;
    const actualRaw = rotatorAzimuth ?? rotatorLastGoodAzimuth;
    const actual = Number.isFinite(actualRaw) ? ((actualRaw % 360) + 360) % 360 : null;
    const delta = target != null && actual != null ? Math.abs(((target - actual + 540) % 360) - 180) : 999;

    if (!showRotatorBearing || target == null || !Number.isFinite(lat) || !Number.isFinite(lon) || delta < 1) {
      if (rotatorTargetRef.current) {
        map.removeLayer(rotatorTargetRef.current);
        rotatorTargetRef.current = null;
      }
      return;
    }
    const points = unwrapLonPath(buildBearingPoints(lat, lon, target, 95, 2));
    if (!rotatorTargetRef.current) {
      rotatorTargetRef.current = L.polyline(points, {
        color: 'rgba(255, 191, 0, 0.8)',
        weight: 1.6,
        opacity: 1,
        dashArray: '4 8',
        className: 'ohc-rotator-target',
        interactive: false,
      }).addTo(map);
    } else {
      rotatorTargetRef.current.setLatLngs(points);
    }
  }, [
    showRotatorBearing,
    deLocation?.lat,
    deLocation?.lon,
    rotatorTargetAzimuth,
    rotatorAzimuth,
    rotatorLastGoodAzimuth,
  ]);

  const unwrapLonPath = (latlngs) => {
    if (!Array.isArray(latlngs) || latlngs.length < 2) return latlngs;

    const out = [];
    let prevLon = latlngs[0][1];
    out.push(latlngs[0]);

    for (let i = 1; i < latlngs.length; i++) {
      const [lat, lon] = latlngs[i];
      let adjLon = lon;

      // shift lon by +/- 360 to minimize jump from previous
      while (adjLon - prevLon > 180) adjLon -= 360;
      while (adjLon - prevLon < -180) adjLon += 360;

      out.push([lat, adjLon]);
      prevLon = adjLon;
    }
    return out;
  };

  function placeSpots(mapDefaults, spots, show, showLabels, markersRef) {
    // common code to place spots for ActivatePanel type spots
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    markersRef.current.forEach((m) => map.removeLayer(m));
    markersRef.current = [];

    if (show && spots) {
      spots.forEach((spot) => {
        if (Number.isFinite(spot.lat) && Number.isFinite(spot.lon)) {
          const band = normalizeBandKey(spot.band) || bandFromAnyFrequency(spot.freq);
          if (!bandPassesMapFilter(band)) return;

          const grid = spot.grid6 ? spot.grid6 : spot.grid ? spot.grid : null;
          const spotPopupHtml = `<span style="color:${mapDefaults.color};background:#000">
                    ${mapDefaults.shape} ${mapDefaults.name} - </span>
                  <b data-map-call="${esc(spot.call)}" data-loc-lat="${spot.lat}" data-loc-lon="${spot.lon}" style="color:${mapDefaults.color}" onmouseenter="this.style.color='var(--accent-white)';this.style.fontWeight='bold'" onmouseleave="this.style.color='${mapDefaults.color}';this.style.fontWeight=''">${esc(spot.call)}</b><br/>
                  ${grid ? `${esc(grid)}<br/>` : ''}
                  <span style="color:#888">${esc(spot.ref)}</span> ${esc(spot.locationDesc || '')}<br/>
                  ${spot.name ? `<i>${esc(spot.name)}</i><br/>` : ''}${esc(spot.freq)} ${esc(spot.mode || '')} <span style="color:#888">${esc(spot.time || '')}</span>
                  ${spot.comments?.length > 0 ? `<br/><i>(${esc(spot.comments)})</i>` : ''}`;

          replicatePoint(spot.lat, spot.lon).forEach(([lat, lon]) => {
            const marker = L.marker([lat, lon], { icon: mapDefaults.icon, interactive: !isTouchDeviceRef.current })
              .bindPopup(spotPopupHtml)
              .addTo(map);

            bindHoverGlow(marker, [lat, lon], mapDefaults.color, markersRef);

            if (onSpotClick) {
              if (!isTouchDeviceRef.current) {
                bindSpotClick(marker, () => onSpotClick(spot));
              } else {
                addTouchGhost(
                  'icon',
                  [lat, lon],
                  spotPopupHtml,
                  () => onSpotClick(spot),
                  markersRef,
                  marker,
                  mapDefaults.color,
                );
              }
            }

            markersRef.current.push(marker);
          });

          const activationLabel =
            showLabels && !spotLabelSuppressed(deLocation, spot.lat, spot.lon, spotLabelMinKm)
              ? spotLabelText(spotLabelMode, { call: spot.call, freq: spot.freq })
              : null;
          if (activationLabel) {
            const labelIcon = L.divIcon({
              className: '',
              html: `<span style="display:inline-block;background:${mapDefaults.color};color:#000;padding:2px 5px;border-radius:3px;font-size:11px;font-family:var(--font-mono);font-weight:700;white-space:nowrap;border:1px solid rgba(0,0,0,0.5);box-shadow:0 1px 2px rgba(0,0,0,0.3);line-height:1.1;">${esc(activationLabel)}</span>`,
              iconSize: [0, 0],
              iconAnchor: [0, -2],
            });
            replicatePoint(spot.lat, spot.lon).forEach(([lat, lon]) => {
              const label = L.marker([lat, lon], {
                icon: labelIcon,
                interactive: !isTouchDeviceRef.current,
              })
                .bindPopup(spotPopupHtml)
                .addTo(map);

              bindHoverGlow(label, [lat, lon], mapDefaults.color, markersRef);

              if (onSpotClick) {
                if (!isTouchDeviceRef.current) {
                  bindSpotClick(label, () => onSpotClick(spot));
                } else {
                  addTouchGhost(
                    'icon',
                    [lat, lon],
                    spotPopupHtml,
                    () => onSpotClick(spot),
                    markersRef,
                    label,
                    mapDefaults.color,
                  );
                }
              }

              markersRef.current.push(label);
            });
          }
        }
      });
    }
  }

  // Update POTA markers
  useEffect(() => {
    placeSpots(POTADefs, potaSpots, showPOTA, showPOTALabels, potaMarkersRef, mapInstanceRef);
  }, [potaSpots, showPOTA, showPOTALabels, bandPassesMapFilter, spotLabelMode, spotLabelMinKm, deLocation]);

  // Update WWFF markers
  useEffect(() => {
    placeSpots(WWFFDefs, wwffSpots, showWWFF, showWWFFLabels, wwffMarkersRef, mapInstanceRef);
  }, [wwffSpots, showWWFF, showWWFFLabels, bandPassesMapFilter, spotLabelMode, spotLabelMinKm, deLocation]);

  // Update SOTA markers
  useEffect(() => {
    placeSpots(SOTADefs, sotaSpots, showSOTA, showSOTALabels, sotaMarkersRef, mapInstanceRef);
  }, [sotaSpots, showSOTA, showSOTALabels, bandPassesMapFilter, spotLabelMode, spotLabelMinKm, deLocation]);

  // Update WWBOTA markers
  useEffect(() => {
    placeSpots(WWBOTADefs, wwbotaSpots, showWWBOTA, showWWBOTALabels, wwbotaMarkersRef, mapInstanceRef);
  }, [wwbotaSpots, showWWBOTA, showWWBOTALabels, bandPassesMapFilter, spotLabelMode, spotLabelMinKm, deLocation]);

  // Plugin layer system - properly load saved states
  useEffect(() => {
    if (!mapInstanceRef.current) return;

    try {
      const availableLayers = getAvailableLayers();
      const settings = getStoredMapSettings();
      const savedLayers = settings.layers || {};

      // Build initial states from localStorage
      const initialStates = {};
      availableLayers.forEach((layerDef) => {
        // Use saved state if it exists, otherwise use defaults
        if (savedLayers[layerDef.id]) {
          initialStates[layerDef.id] = savedLayers[layerDef.id];
        } else {
          initialStates[layerDef.id] = {
            enabled: layerDef.defaultEnabled,
            opacity: layerDef.defaultOpacity,
          };
        }
      });

      // Initialize state ONLY on first mount (when empty)
      if (Object.keys(pluginLayerStates).length === 0) {
        console.debug('Loading saved layer states:', initialStates);
        setPluginLayerStates(initialStates);
      }

      // Expose controls for SettingsPanel
      window.hamclockLayerControls = {
        layers: availableLayers.map((l) => ({
          ...l,
          enabled: pluginLayerStates[l.id]?.enabled ?? initialStates[l.id]?.enabled ?? l.defaultEnabled,
          opacity: pluginLayerStates[l.id]?.opacity ?? initialStates[l.id]?.opacity ?? l.defaultOpacity,
          config: pluginLayerStates[l.id]?.config ?? initialStates[l.id]?.config ?? l.config,
        })),

        toggleLayer: (id, enabled) => {
          const settings = getStoredMapSettings();
          const layers = settings.layers || {};
          layers[id] = { ...(layers[id] || {}), enabled };
          localStorage.setItem('openhamclock_mapSettings', JSON.stringify({ ...settings, layers }));
          setPluginLayerStates((prev) => ({
            ...prev,
            [id]: { ...prev[id], enabled },
          }));
          // Lets panels that mirror a layer (e.g. the Logbook's map button)
          // follow toggles made in Settings, the command palette or shortcuts.
          window.dispatchEvent(new CustomEvent('openhamclock-layer-toggle', { detail: { id, enabled } }));
        },

        setOpacity: (id, opacity) => {
          const settings = getStoredMapSettings();
          const layers = settings.layers || {};
          layers[id] = { ...(layers[id] || {}), opacity };
          localStorage.setItem('openhamclock_mapSettings', JSON.stringify({ ...settings, layers }));
          setPluginLayerStates((prev) => ({
            ...prev,
            [id]: { ...prev[id], opacity },
          }));
        },

        updateLayerConfig: (id, configDelta) => {
          const settings = getStoredMapSettings();
          const layers = settings.layers || {};
          const currentLayer = layers[id] || {};

          layers[id] = {
            ...currentLayer,
            config: { ...(currentLayer.config || {}), ...configDelta },
          };

          localStorage.setItem('openhamclock_mapSettings', JSON.stringify({ ...settings, layers }));

          setPluginLayerStates((prev) => ({
            ...prev,
            [id]: {
              ...prev[id],
              config: { ...(prev[id]?.config || {}), ...configDelta },
            },
          }));
        },
      };
    } catch (err) {
      console.error('Plugin system error:', err);
    }
  }, [pluginLayerStates, integrationsRev]);

  // Mutual reception lookup: callsigns that appear in BOTH TX and RX reports (same band)
  const pskMutualCalls = useMemo(() => {
    if (!showMutualReception || !pskReporterSpots || pskReporterSpots.length === 0) return new Set();
    const txCalls = new Set();
    const rxCalls = new Set();
    for (const spot of pskReporterSpots) {
      if (spot.direction === 'tx') txCalls.add(`${spot.receiver?.toUpperCase()}|${spot.band}`);
      else if (spot.direction === 'rx') rxCalls.add(`${spot.sender?.toUpperCase()}|${spot.band}`);
    }
    const mutual = new Set();
    for (const key of txCalls) {
      if (rxCalls.has(key)) mutual.add(key);
    }
    return mutual;
  }, [pskReporterSpots]);

  // Update PSKReporter markers
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    pskMarkersRef.current.forEach((m) => map.removeLayer(m));
    pskMarkersRef.current = [];

    // Validate deLocation exists and has valid coordinates
    const hasValidDE =
      deLocation &&
      typeof deLocation.lat === 'number' &&
      !isNaN(deLocation.lat) &&
      typeof deLocation.lon === 'number' &&
      !isNaN(deLocation.lon);

    if (showPSKReporter && pskReporterSpots && pskReporterSpots.length > 0 && hasValidDE) {
      pskReporterSpots.forEach((spot) => {
        // Validate spot coordinates are valid numbers
        let spotLat = parseFloat(spot.lat);
        let spotLon = parseFloat(spot.lon);

        if (!isNaN(spotLat) && !isNaN(spotLon)) {
          // For TX spots (you transmitted → someone received): show the receiver (remote station)
          // For RX spots (someone transmitted → you received): show the sender (remote station)
          const displayCall = spot.direction === 'rx' ? spot.sender : spot.receiver || spot.sender;
          const dirLabel = spot.direction === 'rx' ? 'RX' : 'TX';
          const isRx = spot.direction === 'rx';
          const freqMHzRaw = spot.freqMHz || (spot.freq ? spot.freq / 1000000 : null);
          const band = normalizeBandKey(spot.band) || bandFromAnyFrequency(freqMHzRaw || spot.freq);
          if (!bandPassesMapFilter(band)) return;

          const freqMHz = Number.isFinite(parseFloat(freqMHzRaw)) ? parseFloat(freqMHzRaw).toFixed(3) : '?';
          const bandColor = getBandColor(parseFloat(freqMHzRaw));
          const mutual = pskMutualCalls.has(`${displayCall?.toUpperCase()}|${spot.band}`);

          try {
            // Draw line from DE to spot location (only if paths enabled)
            // TX = solid line (my signal going out), RX = dashed line (signals coming in)
            if (showPSKPaths) {
              const points = getGreatCirclePoints(deLocation.lat, deLocation.lon, spotLat, spotLon, 50);

              if (
                points &&
                Array.isArray(points) &&
                points.length > 1 &&
                points.every((p) => Array.isArray(p) && !isNaN(p[0]) && !isNaN(p[1]))
              ) {
                replicatePath(points).forEach((copy) => {
                  const line = L.polyline(copy, {
                    color: bandColor,
                    weight: isRx ? 1.5 : 2,
                    opacity: isRx ? 0.4 : 0.6,
                    dashArray: isRx ? '4, 6' : null,
                  }).addTo(map);
                  pskMarkersRef.current.push(line);
                });
              }
            }

            // TX = circle marker, RX = diamond marker (colorblind-friendly shape distinction)
            // Mutual reception spots get a gold border ring
            const pskPopupHtml = `
                <b data-map-call="${esc(displayCall)}" data-loc-lat="${spotLat}" data-loc-lon="${spotLon}">${esc(displayCall)}</b> <span style="color:#888;font-size:10px">${dirLabel}</span>${mutual ? ' <span style="color:#fbbf24" title="Mutual reception — QSO possible">★</span>' : ''}<br>
                ${esc(spot.mode)} @ ${esc(freqMHz)} MHz<br>
                ${spot.snr !== null ? `SNR: ${spot.snr > 0 ? '+' : ''}${spot.snr} dB` : ''}
              `;
            replicatePoint(spotLat, spotLon).forEach(([rLat, rLon]) => {
              let marker;

              if (isRx) {
                // Diamond marker for RX
                marker = L.marker([rLat, rLon], {
                  icon: L.divIcon({
                    className: '',
                    html: `<div style="
                      width: ${mutual ? '10px' : '8px'}; height: ${mutual ? '10px' : '8px'};
                      background: ${bandColor};
                      border: ${mutual ? '2px solid #fbbf24' : '1px solid #fff'};
                      transform: rotate(45deg);
                      opacity: 0.9;
                    "></div>`,
                    iconSize: [mutual ? 10 : 8, mutual ? 10 : 8],
                    iconAnchor: [mutual ? 5 : 4, mutual ? 5 : 4],
                  }),
                  interactive: !isTouchDeviceRef.current,
                });
              } else {
                // Circle marker for TX
                marker = L.circleMarker([rLat, rLon], {
                  radius: mutual ? 5 : 4,
                  fillColor: bandColor,
                  color: mutual ? '#fbbf24' : '#fff',
                  weight: mutual ? 2 : 1,
                  opacity: 0.9,
                  fillOpacity: 0.8,
                  interactive: !isTouchDeviceRef.current,
                });
              }

              marker.bindPopup(pskPopupHtml).addTo(map);

              bindHoverGlow(marker, [rLat, rLon], bandColor, pskMarkersRef);

              if (onSpotClick) {
                if (!isTouchDeviceRef.current) {
                  bindSpotClick(marker, () => onSpotClick(spot));
                } else {
                  const ghostType = isRx ? 'icon' : 'circle';
                  addTouchGhost(
                    ghostType,
                    [rLat, rLon],
                    pskPopupHtml,
                    () => onSpotClick(spot),
                    pskMarkersRef,
                    marker,
                    bandColor,
                  );
                }
              }

              pskMarkersRef.current.push(marker);
            });
          } catch (err) {
            console.warn('Error rendering PSKReporter spot:', err);
          }
        }
      });
    }
  }, [
    pskReporterSpots,
    showPSKReporter,
    showPSKPaths,
    deLocation,
    bandColorVersion,
    bandPassesMapFilter,
    pskMutualCalls,
  ]);

  // Update WSJT-X markers (CQ callers with grid locators)
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    wsjtxMarkersRef.current.forEach((m) => map.removeLayer(m));
    wsjtxMarkersRef.current = [];

    const hasValidDE =
      deLocation &&
      typeof deLocation.lat === 'number' &&
      !isNaN(deLocation.lat) &&
      typeof deLocation.lon === 'number' &&
      !isNaN(deLocation.lon);

    if (showWSJTX && wsjtxSpots && wsjtxSpots.length > 0 && hasValidDE) {
      // Deduplicate by callsign - keep most recent
      // For CQ: caller is the station. If deCall is us (i.e. callsign), then it's a QSO and the call is dxCall,
      // otherwise the call is deCall
      const seen = new Map();
      wsjtxSpots.forEach((spot) => {
        const call = spot.caller || (spot.deCall == callsign ? spot.dxCall : spot.deCall) || '';
        if (call && (!seen.has(call) || spot.timestamp > seen.get(call).timestamp)) {
          seen.set(call, spot);
        }
      });

      seen.forEach((spot, call) => {
        let spotLat = parseFloat(spot.lat);
        let spotLon = parseFloat(spot.lon);

        if (!isNaN(spotLat) && !isNaN(spotLon)) {
          const freqMHz = spot.dialFrequency ? spot.dialFrequency / 1000000 : 0;
          const band = normalizeBandKey(spot.band) || bandFromAnyFrequency(freqMHz);
          if (!bandPassesMapFilter(band)) return;

          const bandColor = freqMHz ? getBandColor(freqMHz) : '#a78bfa';
          // Prefix-estimated locations get reduced opacity
          const isEstimated = spot.gridSource === 'prefix';

          try {
            // Draw line from DE to decoded station
            const points = getGreatCirclePoints(deLocation.lat, deLocation.lon, spotLat, spotLon, 50);

            if (
              points &&
              Array.isArray(points) &&
              points.length > 1 &&
              points.every((p) => Array.isArray(p) && !isNaN(p[0]) && !isNaN(p[1]))
            ) {
              // Render polyline on all 3 world copies
              replicatePath(points).forEach((copy) => {
                const line = L.polyline(copy, {
                  color: '#a78bfa',
                  weight: 1.5,
                  opacity: isEstimated ? 0.15 : 0.4,
                  dashArray: '2, 6',
                }).addTo(map);
                wsjtxMarkersRef.current.push(line);
              });
            }

            // Diamond-shaped marker — replicate across world copies
            const replyBtn =
              wsjtxReplyOffered() && canReplyToDecode(spot) && spot.id
                ? `<br><button type="button" data-wsjtx-reply="${esc(spot.id)}" style="margin-top:4px;padding:2px 8px;font-size:11px;cursor:pointer;background:var(--accent-amber);color:#000;border:none;border-radius:3px;font-weight:700;">Reply in WSJT-X</button>`
                : '';
            const wsjtxPopupHtml = `
                <b data-map-call="${esc(call)}" data-loc-lat="${spotLat}" data-loc-lon="${spotLon}">${esc(call)}</b> ${spot.type === 'CQ' ? 'CQ' : ''}<br>
                ${esc(spot.grid || '')} ${esc(spot.band || '')}${spot.gridSource === 'prefix' ? ' <i>(est)</i>' : spot.gridSource === 'cache' ? ' <i>(prev)</i>' : ''}<br>
                ${esc(spot.mode === '~' ? 'FT8' : spot.mode === '+' ? 'FT4' : spot.mode || '')} SNR: ${spot.snr != null ? (spot.snr >= 0 ? '+' : '') + spot.snr : '?'} dB
                ${replyBtn}
              `;
            replicatePoint(spotLat, spotLon).forEach(([rLat, rLon]) => {
              const diamond = L.marker([rLat, rLon], {
                icon: L.divIcon({
                  className: '',
                  html: `<div style="
                    width: 8px; height: 8px;
                    background: ${bandColor};
                    border: 1px solid ${isEstimated ? '#888' : '#fff'};
                    transform: rotate(45deg);
                    opacity: ${isEstimated ? 0.5 : 0.9};
                  "></div>`,
                  iconSize: [8, 8],
                  iconAnchor: [4, 4],
                }),
                interactive: !isTouchDeviceRef.current,
              })
                .bindPopup(wsjtxPopupHtml)
                .addTo(map);

              bindHoverGlow(diamond, [rLat, rLon], bandColor, wsjtxMarkersRef);

              if (onSpotClick) {
                if (!isTouchDeviceRef.current) {
                  bindSpotClick(diamond, () => onSpotClick(spot));
                } else {
                  addTouchGhost(
                    'icon',
                    [rLat, rLon],
                    wsjtxPopupHtml,
                    () => onSpotClick(spot),
                    wsjtxMarkersRef,
                    diamond,
                    bandColor,
                  );
                }
              }

              wsjtxMarkersRef.current.push(diamond);
            });
          } catch (err) {
            // skip bad spots
          }
        }
      });
    }
  }, [wsjtxSpots, showWSJTX, deLocation, bandColorVersion, bandPassesMapFilter]);

  // Public-service mode redraws APRS when the course, roster, or snap
  // threshold changes. The list itself is unchanged while the mode is off.
  const [publicServiceRev, setPublicServiceRev] = useState(0);
  useEffect(() => subscribePublicService(() => setPublicServiceRev((n) => n + 1)), []);
  const shownAprs = useMemo(
    () => presentAprsStations(aprsStations),
    // publicServiceRev is the subscription tick; presentAprsStations reads the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [aprsStations, publicServiceRev],
  );

  // Update APRS markers
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    aprsMarkersRef.current.forEach((m) => map.removeLayer(m));
    aprsMarkersRef.current = [];

    if (showAPRS && shownAprs && shownAprs.length > 0) {
      const watchSet = aprsWatchlistCalls || new Set();

      shownAprs.forEach((station) => {
        const lat = parseFloat(station.lat);
        const lon = parseFloat(station.lon);
        if (isNaN(lat) || isNaN(lon)) return;

        const isWatched = watchSet.has?.(station.call) || watchSet.has?.(station.ssid);
        const isRF = station.source === 'local-tnc';
        // amber for watched, green for local RF, cyan for internet
        const color = isWatched ? '#f59e0b' : isRF ? '#4ade80' : '#22d3ee';
        const scale = Number(aprsIconScale) > 0 ? Number(aprsIconScale) : 1; // #1214
        const iconSize = Math.round((isWatched ? 20 : 16) * scale);

        try {
          replicatePoint(lat, lon).forEach(([rLat, rLon]) => {
            // Use APRS symbol sprite when available, fall back to triangle
            const symbolDesc = getAprsSymbolIcon(station.symbol, { size: iconSize, borderColor: color });
            const iconOpts = symbolDesc
              ? { className: '', ...symbolDesc }
              : (() => {
                  const s = isWatched ? 7 : 5;
                  return {
                    className: '',
                    html: `<div style="width:0;height:0;border-left:${s}px solid transparent;border-right:${s}px solid transparent;border-bottom:${s * 1.6}px solid ${color};filter:drop-shadow(0 0 2px rgba(0,0,0,0.5));opacity:0.9"></div>`,
                    iconSize: [s * 2, s * 1.6],
                    iconAnchor: [s, s * 1.6],
                  };
                })();

            const marker = L.marker([rLat, rLon], {
              icon: L.divIcon(iconOpts),
              zIndexOffset: isWatched ? 5000 : 1000,
            });

            const ageMin =
              station.age ?? (station.timestamp != null ? Math.floor((Date.now() - station.timestamp) / 60000) : null);
            const ageStr =
              ageMin == null
                ? ''
                : ageMin < 1
                  ? 'now'
                  : ageMin < 60
                    ? `${ageMin}m ago`
                    : `${Math.floor(ageMin / 60)}h ago`;

            const callText = station.ssid || station.call;
            const label = station.mapLabel || callText;
            const snap = station.courseSnap;
            const snapLine = snap
              ? `<br><span style="color:var(--accent-amber)">On course · ${esc(formatProgress(snap.distM, snap.totalM, allUnits?.dist))}${
                  snap.offRouteM ? ` · GPS ${esc(formatOffset(snap.offRouteM, allUnits?.dist))} off` : ''
                }</span>`
              : '';
            const title = station.tacticalName
              ? `<b>${esc(station.tacticalName)}</b> <span style="font-weight:400">${esc(callText)}</span>`
              : `<b>${esc(callText)}</b>`;
            const popupHtml = `
                <span data-map-call="${esc(callText)}" data-loc-lat="${station.lat}" data-loc-lon="${station.lon}">${title}</span>
                ${isWatched ? ' <span style="color:#f59e0b">★</span>' : ''}
                ${isRF ? ' <span style="color:#4ade80;font-size:10px">RF</span>' : ''}<br>
                <span style="color:#888;font-size:11px">${ageStr}</span><br>
                ${station.device ? `<span style="color:#aaa;font-size:11px">${esc(formatAprsDevice(station.device))}</span><br>` : ''}
                <span data-aprs-history="${esc(callText)}" style="color:#22d3ee;font-size:11px;cursor:pointer" title="Messages exchanged with this station (EmComm layout)">Messages ↗</span><br>
                ${station.speed > 0 ? `Speed: ${station.speed} kt<br>` : ''}
                ${station.altitude ? `Alt: ${station.altitude} ft<br>` : ''}
                ${station.comment ? `<span style="font-size:11px;color:#aaa">${esc(station.comment.substring(0, 80))}</span>` : ''}
                ${snapLine}
              `;
            // APRS clicks open the popup and bring the station's row into view
            // in the APRS panel (#1210) — intentionally do not set DX location.
            const selectInList = () => requestAprsSelect({ ssid: station.ssid, call: station.call });

            marker.bindPopup(popupHtml).addTo(map);
            marker.on('click', selectInList);
            aprsMarkersRef.current.push(marker);

            // Optional callsign tag beside the symbol, same treatment as the
            // POTA/SOTA labels (#1209); tinted with the station's colour.
            // Tactical names stay visible even when callsign tags are off.
            if (showAPRSLabels || station.mapLabel) {
              const tag = L.marker([rLat, rLon], {
                icon: L.divIcon({
                  className: '',
                  html: `<span style="display:inline-block;background:${color};color:#000;padding:${Math.round(2 * scale)}px ${Math.round(5 * scale)}px;border-radius:3px;font-size:${Math.round(11 * scale)}px;font-family:var(--font-mono);font-weight:700;white-space:nowrap;border:1px solid rgba(0,0,0,0.5);box-shadow:0 1px 2px rgba(0,0,0,0.3);line-height:1.1;">${esc(label)}</span>`,
                  iconSize: [0, 0],
                  iconAnchor: [-(iconSize / 2 + 2), iconSize / 2],
                }),
                zIndexOffset: isWatched ? 4999 : 999,
              })
                .bindPopup(popupHtml)
                .addTo(map);
              tag.on('click', selectInList);
              aprsMarkersRef.current.push(tag);
            }
          });
        } catch (err) {
          // skip bad station
        }
      });
    }
  }, [shownAprs, showAPRS, aprsWatchlistCalls, showAPRSLabels, aprsIconScale, allUnits]);

  // Update MeshCom node markers
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    meshcomMarkersRef.current.forEach((m) => map.removeLayer(m));
    meshcomMarkersRef.current = [];

    if (showMeshCom && meshcomNodes && meshcomNodes.length > 0) {
      meshcomNodes.forEach((node) => {
        // Coordinates must be finite numbers — 0 is a valid position
        if (!Number.isFinite(node.lat) || !Number.isFinite(node.lon)) return;

        // Compute age at render time so SSE-delivered nodes age correctly in
        // local/direct mode where polling returns no server-side ageMin.
        const ageMin = Math.max(0, Math.floor((Date.now() - (node.timestamp ?? 0)) / 60_000));
        const isAged = ageMin > 30;
        // Brand crimson when fresh, grey when aged >30 min
        const nodeColor = isAged ? '#6b7280' : '#8B1A2A';

        // MeshCom logo — mesh network icon matching the official brand mark.
        // White disc background ensures visibility on any map tile colour.
        // Centre: (12,12), outer radius 7.5, outer node r 2.2, centre node r 3.8
        const iconHtml = `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
          <circle cx="12" cy="12" r="11.5" fill="white" fill-opacity="0.88" stroke="${nodeColor}" stroke-width="0.6"/>
          <line x1="12" y1="4.5"  x2="18.5" y2="8.25"  stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="18.5" y1="8.25"  x2="18.5" y2="15.75" stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="18.5" y1="15.75" x2="12"   y2="19.5"  stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="12"   y1="19.5"  x2="5.5"  y2="15.75" stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="5.5"  y1="15.75" x2="5.5"  y2="8.25"  stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="5.5"  y1="8.25"  x2="12"   y2="4.5"   stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="12" y1="12" x2="12"   y2="4.5"   stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="12" y1="12" x2="18.5" y2="8.25"  stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="12" y1="12" x2="18.5" y2="15.75" stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="12" y1="12" x2="12"   y2="19.5"  stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="12" y1="12" x2="5.5"  y2="15.75" stroke="${nodeColor}" stroke-width="1.3"/>
          <line x1="12" y1="12" x2="5.5"  y2="8.25"  stroke="${nodeColor}" stroke-width="1.3"/>
          <circle cx="12"  cy="4.5"  r="2.2" fill="white" stroke="${nodeColor}" stroke-width="1.3"/>
          <circle cx="18.5" cy="8.25"  r="2.2" fill="white" stroke="${nodeColor}" stroke-width="1.3"/>
          <circle cx="18.5" cy="15.75" r="2.2" fill="white" stroke="${nodeColor}" stroke-width="1.3"/>
          <circle cx="12"  cy="19.5" r="2.2" fill="white" stroke="${nodeColor}" stroke-width="1.3"/>
          <circle cx="5.5" cy="15.75" r="2.2" fill="white" stroke="${nodeColor}" stroke-width="1.3"/>
          <circle cx="5.5" cy="8.25"  r="2.2" fill="white" stroke="${nodeColor}" stroke-width="1.3"/>
          <circle cx="12" cy="12" r="3.8" fill="${nodeColor}"/>
        </svg>`;

        const ageStr = ageMin < 1 ? 'now' : ageMin < 60 ? `${ageMin}m ago` : `${Math.floor(ageMin / 60)}h ago`;

        const battLine = node.batt != null ? `${t('meshcomPanel.mapPopupBattery')} ${Math.round(node.batt)}%<br>` : '';
        const altLine = node.alt != null ? `${t('meshcomPanel.mapPopupAlt')} ${Math.round(node.alt)}m<br>` : '';
        const wxLine =
          node.weather?.tempC != null
            ? `${node.weather.tempC.toFixed(1)}°C ${node.weather.humidity != null ? node.weather.humidity.toFixed(0) + '% ' : ''}${node.weather.pressureHpa != null ? node.weather.pressureHpa.toFixed(0) + 'hPa' : ''}<br>`
            : '';

        try {
          replicatePoint(node.lat, node.lon).forEach(([rLat, rLon]) => {
            const marker = L.marker([rLat, rLon], {
              icon: L.divIcon({
                className: '',
                html: iconHtml,
                iconSize: [24, 24],
                iconAnchor: [12, 12],
              }),
              zIndexOffset: 1200,
            });

            marker
              .bindPopup(
                `<b data-map-call="${esc(primaryCall(node.call))}" data-loc-lat="${node.lat}" data-loc-lon="${node.lon}" style="color:var(--accent-green);font-weight:bold" onmouseenter="this.style.color='var(--accent-white)';this.style.fontWeight='bold'" onmouseleave="this.style.color='var(--accent-green)';this.style.fontWeight='bold'">${esc(primaryCall(node.call))}</b><br>
                <span style="color:var(--text-muted);font-size:11px">${t('meshcomPanel.mapPopupAge', { age: ageStr })}</span><br>
                ${battLine}${altLine}${wxLine}
                ${node.firmware ? `<span style="font-size:10px;color:var(--text-muted)">${t('meshcomPanel.mapPopupFirmware')} ${esc(node.firmware)}</span>` : ''}`,
              )
              .addTo(map);

            meshcomMarkersRef.current.push(marker);
          });
        } catch {
          // skip bad node
        }
      });
    }
  }, [meshcomNodes, showMeshCom, t]);

  const openBandColorEditor = (band) => {
    setEditingBand(band);
    setEditingColor(getBandColorForBand(band, effectiveBandColors));
  };

  const saveBandColor = () => {
    if (!editingBand) return;
    const next = { ...bandColorOverrides, [editingBand]: editingColor };
    setBandColorOverrides(next);
    saveBandColorOverrides(next);
  };

  const resetBandColor = () => {
    if (!editingBand) return;
    const next = { ...bandColorOverrides };
    delete next[editingBand];
    setBandColorOverrides(next);
    setEditingColor(getBandColorForBand(editingBand));
    saveBandColorOverrides(next);
  };

  const resetAllBandColors = () => {
    setBandColorOverrides({});
    setEditingBand(null);
    saveBandColorOverrides({});
  };

  const adjustMapZoom = useCallback(
    (delta) => {
      if (mapLocked) return;
      const map = mapInstanceRef.current;
      if (!map) return;
      const current = map.getZoom();
      const min = map.getMinZoom();
      const max = map.getMaxZoom();
      const next = Math.max(min, Math.min(max, current + delta));
      map.setZoom(next);
    },
    [mapLocked],
  );

  return (
    <div ref={mapRootRef} data-map-surface="" style={{ position: 'relative', height: '100%', minHeight: '200px' }}>
      {/* Azimuthal equidistant projection (canvas-based) */}
      {isAzimuthal && (
        <AzimuthalErrorBoundary
          onFallback={() => {
            projectionPersistBlockedRef.current = true;
            setMapProjection('mercator');
          }}
        >
          <AzimuthalMap
            leafletReady={leafletReady}
            deLocation={deLocation}
            dxLocation={dxLocation}
            onDXChange={onDXChange}
            dxLocked={dxLocked}
            potaSpots={potaSpots}
            wwffSpots={wwffSpots}
            sotaSpots={sotaSpots}
            wwbotaSpots={wwbotaSpots}
            dxPaths={dxPaths}
            dxFilters={dxFilters}
            mapBandFilter={mapBandFilter}
            pskReporterSpots={pskReporterSpots}
            wsjtxSpots={wsjtxSpots}
            showDXPaths={showDXPaths}
            showPOTA={showPOTA}
            showWWFF={showWWFF}
            showSOTA={showSOTA}
            showWWBOTA={showWWBOTA}
            showPSKReporter={showPSKReporter}
            showPSKPaths={showPSKPaths}
            showMutualReception={showMutualReception}
            showWSJTX={showWSJTX}
            showAPRS={showAPRS}
            aprsStations={shownAprs}
            aprsWatchlistCalls={aprsWatchlistCalls}
            showAPRSLabels={showAPRSLabels}
            aprsIconScale={aprsIconScale}
            onSpotClick={onSpotClick}
            hoveredSpot={hoveredSpot}
            callsign={callsign}
            hideOverlays={hideOverlays}
            hideUi={mapUiHidden}
            tileStyle={mapStyle}
            gibsOffset={gibsOffset}
            lowMemoryMode={lowMemoryMode}
            onMapReady={handleAzimuthalMapReady}
          />
        </AzimuthalErrorBoundary>
      )}

      {/* 3D globe (three.js / WebGL) */}
      {isGlobe3D && (
        <AzimuthalErrorBoundary
          label="Globe3D"
          onFallback={() => {
            projectionPersistBlockedRef.current = true;
            setMapProjection('mercator');
          }}
        >
          <React.Suspense
            fallback={
              <div
                style={{
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-secondary)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '11px',
                  // Matches Globe3D's own backdrop so the handover is seamless.
                  background:
                    'radial-gradient(circle at 50% 45%, rgba(255,255,255,0.05) 0%, rgba(0,0,0,0.12) 75%), var(--bg-panel)',
                  borderRadius: '8px',
                }}
              >
                Loading 3D engine…
              </div>
            }
          >
            <Globe3D
              deLocation={deLocation}
              dxLocation={dxLocation}
              onDXChange={onDXChange}
              dxLocked={dxLocked}
              potaSpots={potaSpots}
              wwffSpots={wwffSpots}
              sotaSpots={sotaSpots}
              wwbotaSpots={wwbotaSpots}
              dxPaths={globeDxPaths}
              mapBandFilter={mapBandFilter}
              pskReporterSpots={pskReporterSpots}
              wsjtxSpots={wsjtxSpots}
              showDXPaths={showDXPaths}
              showPOTA={showPOTA}
              showWWFF={showWWFF}
              showSOTA={showSOTA}
              showWWBOTA={showWWBOTA}
              showPSKReporter={showPSKReporter}
              showWSJTX={showWSJTX}
              aprsStations={showAPRS ? shownAprs : null}
              aprsWatchlistCalls={aprsWatchlistCalls}
              showAPRSLabels={showAPRSLabels}
              aprsIconScale={aprsIconScale}
              onSpotClick={onSpotClick}
              callsign={callsign}
              showDeDxMarkers={showDeDxMarkers}
              satellites={satellites}
              satellitesEnabled={!!relaySatName || (pluginLayerStates.satellites?.enabled ?? true)}
              showSatelliteFootprints={pluginLayerStates.satellites?.config?.showFootprints !== false}
              suppressedLayers={suppressed2DLayers.map((l) => t(l.name))}
              overlayLayerStates={globeOverlayStates}
              allUnits={allUnits}
              config={config}
              hideUi={mapUiHidden}
              onToggleHideUi={toggleMapUiHidden}
              tileStyle={mapStyle}
              lowMemoryMode={lowMemoryMode}
              nightDarkness={nightDarkness}
              onNightDarknessChange={setNightDarkness}
              emeMode={emeMode}
              emeFrameKey={emeFrameKey}
              relaySatName={relaySatName}
              relayTarget={relayTarget}
              emeActivityPaths={emeActivityPaths}
            />
          </React.Suspense>
        </AzimuthalErrorBoundary>
      )}

      <div
        ref={mapRef}
        style={{
          height: '100%',
          width: '100%',
          borderRadius: '8px',
          background: mapStyle === 'countries' ? '#4a90d9' : undefined,
          display: isLeafletHidden ? 'none' : undefined,
        }}
      />

      {/* Render plugin layers on active map (Mercator or Azimuthal) */}
      {/* Key includes projection so hooks fully remount when map instance changes.
          This resets internal refs (layerGroupRef, controlRef) that are bound to a
          specific Leaflet map — without this, layers stay on the hidden old map. */}
      {/* Plugin layers attach to a Leaflet map instance, so they cannot render on
          the 3D globe — skip them entirely rather than binding to a hidden map.
          The globe draws its own subset (satellites natively; Maidenhead, zones,
          D-RAP and aurora via its overlay shell — see utils/globeOverlays.js);
          everything else shows up in the suppressed-layers note instead. */}
      {!isGlobe3D &&
        getAllLayers().map((layerDef) => {
          // Merge location config into satellite layer to keep config access consistent
          const layerConfig = pluginLayerStates[layerDef.id]?.config ?? layerDef.config;
          const finalConfig =
            layerDef.id === 'satellites' && deLocation
              ? {
                  ...layerConfig,
                  location: {
                    lat: deLocation.lat,
                    lon: deLocation.lon,
                    stationAlt: parseInt(deLocation.stationAlt) || 100,
                  },
                  satellite: {
                    minElev: config?.satellite?.minElev ?? layerConfig?.satellite?.minElev ?? 5,
                  },
                }
              : layerConfig;

          return (
            <PluginLayer
              key={`${layerDef.id}-${isAzimuthal ? 'az' : 'merc'}`}
              plugin={layerDef}
              enabled={pluginLayerStates[layerDef.id]?.enabled ?? layerDef.defaultEnabled}
              opacity={pluginLayerStates[layerDef.id]?.opacity ?? layerDef.defaultOpacity}
              onDXChange={onDXChange}
              mapBandFilter={mapBandFilter}
              config={finalConfig}
              showLabels={showDXLabels}
              map={isAzimuthal ? azimuthalMapRef.current : mapInstanceRef.current}
              satellites={satellites}
              allUnits={allUnits}
              callsign={callsign}
              locator={deLocator}
              deLat={deLocation?.lat ?? null}
              deLon={deLocation?.lon ?? null}
              lowMemoryMode={lowMemoryMode}
            />
          );
        })}

      {/* Subtle "offline tiles" badge while an offline area pack is drawing the basemap */}
      {!isLeafletHidden && !mapUiHidden && <OfflineTilesBadge />}

      {/* Cursor readout: lat/lon, grid, DE distance/bearing, nearest city (flat map) */}
      {!isLeafletHidden && leafletReady && (
        <MapCursorReadout
          map={mapInstanceRef.current}
          deLocation={deLocation}
          units={allUnits?.dist}
          hidden={mapUiHidden || hideOverlays}
        />
      )}

      {/* Unified map control dock */}
      {!isLeafletHidden && (
        <div
          style={{
            position: 'absolute',
            top: '10px',
            left: '10px',
            zIndex: 1100,
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            alignItems: 'center',
          }}
        >
          <button
            onClick={toggleMapUiHidden}
            title={mapUiHidden ? t('app.mapUi.show') : t('app.mapUi.hide')}
            style={{
              width: '42px',
              background: 'rgba(0, 0, 0, 0.85)',
              border: `1px solid ${mapUiHidden ? '#00ffcc' : '#444'}`,
              color: mapUiHidden ? '#00ffcc' : '#aaa',
              padding: '6px 8px',
              borderRadius: '4px',
              minHeight: '42px',
              fontFamily: 'var(--font-mono)',
              cursor: 'pointer',
              lineHeight: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {mapUiHidden ? (
              <LiEye size={22} style={{ flexShrink: 0 }} />
            ) : (
              <LiEyeOff size={22} style={{ flexShrink: 0 }} />
            )}
          </button>

          {!mapUiHidden && (
            <div
              style={{
                // width: '52px',
                background: 'rgba(0, 0, 0, 0.8)',
                border: '1px solid #444',
                borderRadius: '6px',
                padding: '5px',
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
              }}
            >
              <button
                onClick={() => setMapLocked((prev) => !prev)}
                title={mapLocked ? t('app.mapControls.unlock') : t('app.mapControls.lock')}
                style={{
                  width: compact ? '36px' : '30px',
                  minHeight: compact ? '36px' : '30px',
                  background: mapLocked ? 'rgba(255, 80, 80, 0.25)' : 'rgba(0, 0, 0, 0.65)',
                  border: `1px solid ${mapLocked ? 'rgba(255, 80, 80, 0.7)' : '#444'}`,
                  borderRadius: '4px',
                  color: mapLocked ? '#ff5050' : '#ccc',
                  fontFamily: 'var(--font-mono)',
                  cursor: 'pointer',
                  lineHeight: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {mapLocked ? (
                  <LiLock size={22} style={{ flexShrink: 0 }} />
                ) : (
                  <LiUnlock size={22} style={{ flexShrink: 0 }} />
                )}
              </button>

              <DockOverflowWrap
                overflow={dockOverflow}
                open={compactPopover === 'more'}
                onToggle={() => toggleCompactPopover('more')}
                label="More map controls"
              >
                {onToggleDXLabels && showDXPaths && Array.isArray(dxPaths) && dxPaths.length > 0 && (
                  <button
                    onClick={onToggleDXLabels}
                    title={showDXLabels ? t('app.mapControls.calls.hide') : t('app.mapControls.calls.show')}
                    style={{
                      width: '30px',
                      background: showDXLabels ? 'rgba(255, 170, 0, 0.2)' : 'rgba(0, 0, 0, 0.65)',
                      border: `1px solid ${showDXLabels ? '#ffaa00' : '#444'}`,
                      color: showDXLabels ? '#ffaa00' : '#888',
                      padding: '6px 8px',
                      borderRadius: '4px',
                      fontFamily: 'var(--font-mono)',
                      cursor: 'pointer',
                      textAlign: 'center',
                      minHeight: '30px',
                    }}
                  >
                    ⊞
                  </button>
                )}

                <button
                  onClick={() => adjustMapZoom(0.25)}
                  disabled={mapLocked}
                  title="Zoom in"
                  style={{
                    width: compact ? '36px' : '30px',
                    minHeight: compact ? '36px' : '30px',
                    background: 'rgba(0, 0, 0, 0.65)',
                    border: '1px solid #444',
                    borderRadius: '4px',
                    color: '#ccc',
                    fontFamily: 'var(--font-mono)',
                    cursor: mapLocked ? 'not-allowed' : 'pointer',
                    opacity: mapLocked ? 0.45 : 1,
                    padding: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <LiPlus size={22} style={{ flexShrink: 0 }} />
                </button>

                <button
                  onClick={() => adjustMapZoom(-0.25)}
                  disabled={mapLocked}
                  title="Zoom out"
                  style={{
                    width: compact ? '36px' : '30px',
                    minHeight: compact ? '36px' : '30px',
                    background: 'rgba(0, 0, 0, 0.65)',
                    border: '1px solid #444',
                    borderRadius: '4px',
                    color: '#ccc',
                    fontFamily: 'var(--font-mono)',
                    cursor: mapLocked ? 'not-allowed' : 'pointer',
                    opacity: mapLocked ? 0.45 : 1,
                    padding: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <LiMinus size={22} style={{ flexShrink: 0 }} />
                </button>

                {compact && dockOverflow ? (
                  // Inside the "⋯" row: the night slider sits inline
                  <label
                    title="Adjust night overlay darkness"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      color: '#ccc',
                      fontSize: '12px',
                      fontFamily: 'var(--font-mono)',
                    }}
                  >
                    <LiMoon size={18} style={{ flexShrink: 0 }} />
                    <input
                      type="range"
                      min="0"
                      max="90"
                      value={nightDarkness}
                      aria-label="Night overlay darkness"
                      onChange={(e) => setNightDarkness(parseInt(e.target.value, 10))}
                      style={{ width: '90px', margin: 0, cursor: 'pointer' }}
                    />
                    <span style={{ minWidth: '3ch', textAlign: 'right' }}>{nightDarkness}%</span>
                  </label>
                ) : compact ? (
                  <div data-compact-pop="night" style={{ position: 'relative' }}>
                    <button
                      type="button"
                      onClick={() => toggleCompactPopover('night')}
                      title="Adjust night overlay darkness"
                      aria-label="Adjust night overlay darkness"
                      aria-expanded={compactPopover === 'night'}
                      style={{
                        width: '36px',
                        minHeight: '36px',
                        background: compactPopover === 'night' ? 'rgba(0, 255, 204, 0.18)' : 'rgba(0, 0, 0, 0.65)',
                        border: `1px solid ${compactPopover === 'night' ? '#00ffcc' : '#444'}`,
                        borderRadius: '4px',
                        color: '#ccc',
                        padding: 0,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <LiMoon size={20} style={{ flexShrink: 0 }} />
                    </button>
                    {compactPopover === 'night' && (
                      <div
                        style={{
                          position: 'absolute',
                          left: '44px',
                          top: 0,
                          zIndex: 1200,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '8px 10px',
                          borderRadius: '6px',
                          border: '1px solid #444',
                          background: 'rgba(0, 0, 0, 0.92)',
                          color: '#ccc',
                          fontSize: '12px',
                          fontFamily: 'var(--font-mono)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <input
                          type="range"
                          min="0"
                          max="90"
                          value={nightDarkness}
                          aria-label="Night overlay darkness"
                          onChange={(e) => setNightDarkness(parseInt(e.target.value, 10))}
                          style={{ width: '140px', margin: 0, cursor: 'pointer' }}
                        />
                        <span style={{ minWidth: '3ch', textAlign: 'right' }}>{nightDarkness}%</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    title="Adjust night overlay darkness"
                    style={{
                      width: '30px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '5px',
                      color: '#999',
                      fontSize: '12px',
                      fontFamily: 'var(--font-mono)',
                      textAlign: 'center',
                    }}
                  >
                    <span>{nightDarkness}%</span>
                    <input
                      type="range"
                      min="0"
                      max="90"
                      value={nightDarkness}
                      onChange={(e) => setNightDarkness(parseInt(e.target.value, 10))}
                      style={{
                        cursor: 'pointer',
                        margin: 0,
                        writingMode: 'vertical-lr',
                        WebkitAppearance: 'slider-vertical',
                        transform: 'rotate(180deg)',
                      }}
                    />
                  </div>
                )}
              </DockOverflowWrap>
            </div>
          )}
        </div>
      )}

      {mapStyle === 'MODIS' && !mapUiHidden && !isGlobe3D && (
        <div
          style={{
            position: 'absolute',
            top: '50px',
            right: '10px',
            background: 'rgba(0, 0, 0, 0.8)',
            border: '1px solid #444',
            padding: '8px',
            borderRadius: '4px',
            zIndex: 1000,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div
            style={{
              color: '#00ffcc',
              fontSize: '10px',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {gibsOffset === 0 ? 'LATEST IMAGERY' : `${gibsOffset} DAYS AGO`}
          </div>
          <input
            type="range"
            min="0"
            max="7"
            value={gibsOffset}
            onChange={(e) => setGibsOffset(parseInt(e.target.value))}
            style={{ cursor: 'pointer', width: '100px' }}
          />
        </div>
      )}

      {/* Map style dropdown + projection toggle */}
      {!mapUiHidden && (
        <div
          style={{
            position: 'absolute',
            top: '10px',
            right: '10px',
            zIndex: 1000,
            display: 'flex',
            gap: '6px',
            alignItems: 'center',
          }}
        >
          {compact && (
            <button
              type="button"
              data-compact-pop="menu"
              onClick={() => toggleCompactPopover('menu')}
              title="Map projection and style"
              aria-label="Map projection and style"
              aria-expanded={compactPopover === 'menu'}
              style={{
                width: '36px',
                height: '36px',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '4px',
                border: `1px solid ${compactPopover === 'menu' ? '#00ffcc' : '#444'}`,
                background: compactPopover === 'menu' ? 'rgba(0, 255, 204, 0.18)' : 'rgba(0, 0, 0, 0.8)',
                color: '#00ffcc',
                cursor: 'pointer',
              }}
            >
              <LiLayers size={20} style={{ flexShrink: 0 }} />
            </button>
          )}
          <CompactMenuWrap compact={compact} open={compactPopover === 'menu'}>
            {/* Projection toggle */}
            <div
              style={{
                display: projectionOverride ? 'none' : 'flex',
                background: 'rgba(0, 0, 0, 0.8)',
                border: '1px solid #444',
                borderRadius: '4px',
                overflow: 'hidden',
                position: 'relative',
              }}
            >
              {[
                { key: 'mercator', label: 'Flat' },
                { key: 'azimuthal', label: 'Azimuthal' },
                { key: 'globe3d', label: '3D' },
              ].map(({ key, label }) => (
                <button
                  key={key}
                  onClick={() => {
                    const wasBlocked = projectionPersistBlockedRef.current;
                    projectionPersistBlockedRef.current = false;
                    setMapProjection(key);
                    // Re-selecting the projection the session already fell back
                    // to is a no-op state change, so the save effect never runs
                    // and the cleared block would not persist. Write it here.
                    if (wasBlocked && key === mapProjection) {
                      try {
                        const existing = getStoredMapSettings();
                        localStorage.setItem(
                          'openhamclock_mapSettings',
                          JSON.stringify({ ...existing, mapProjection: key }),
                        );
                      } catch (e) {
                        console.error('Failed to save map settings:', e);
                      }
                    }
                  }}
                  style={{
                    background: mapProjection === key ? '#00ffcc' : 'transparent',
                    color: mapProjection === key ? '#000' : '#888',
                    border: 'none',
                    padding: '5px 8px',
                    fontSize: '10px',
                    fontFamily: 'var(--font-mono)',
                    cursor: 'pointer',
                    fontWeight: mapProjection === key ? 'bold' : 'normal',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Style dropdown */}
            <select
              // The globe cannot build MODIS (its GIBS URL is generated
              // dynamically by the 2D projections). The option stays present but
              // disabled in 3D: aliasing the controlled value to 'dark' instead
              // made picking Dark a no-op, since the DOM value never changed.
              value={mapStyle}
              id="mapStyle"
              onChange={(e) => {
                setMapStyle(e.target.value);
                if (mapRotationConfig.enabled) {
                  setMainMapRotation({ enabled: false });
                }
              }}
              style={{
                background: 'rgba(0, 0, 0, 0.8)',
                border: '1px solid #444',
                color: '#00ffcc',
                padding: '6px 10px',
                borderRadius: '4px',
                fontSize: '11px',
                fontFamily: 'var(--font-mono)',
                cursor: 'pointer',
                outline: 'none',
              }}
            >
              {Object.entries(MAP_STYLES)
                .filter(([, style]) => !style.legacy)
                .map(([key, style]) => (
                  <option key={key} value={key} disabled={isGlobe3D && key === 'MODIS'}>
                    {style.name}
                    {isGlobe3D && key === 'MODIS' ? ' (2D only)' : ''}
                  </option>
                ))}
            </select>
          </CompactMenuWrap>
          <button
            type="button"
            onClick={() => {
              setShowMapRotationMenu((v) => {
                const next = !v;
                if (next) resetMapRotationMenuAutoClose();
                return next;
              });
            }}
            title="Map rotation controls"
            aria-label="Map rotation controls"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: compact ? '36px' : '32px',
              height: compact ? '36px' : '26px',
              fontSize: '12px',
              fontWeight: 700,
              padding: '0',
              borderRadius: '4px',
              border: showMapRotationMenu ? '1px solid rgba(0, 255, 170, 0.95)' : '1px solid rgba(0, 255, 170, 0.35)',
              background: showMapRotationMenu ? 'var(--accent-color)' : 'var(--bg-tertiary)',
              color: 'var(--text-primary)',
              textShadow: 'none',
              boxShadow: 'none',
              cursor: 'pointer',
            }}
          >
            <LiRotate size={18} style={{ flexShrink: 0 }} />
          </button>
          {showMapRotationMenu && (
            <div
              style={{
                position: 'absolute',
                top: '28px',
                right: 0,
                zIndex: 1200,
                minWidth: '240px',
                maxHeight: '330px',
                overflowY: 'auto',
                padding: '8px',
                borderRadius: '6px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
              }}
              onMouseMove={resetMapRotationMenuAutoClose}
              onClick={resetMapRotationMenuAutoClose}
              onChange={resetMapRotationMenuAutoClose}
              onKeyDown={resetMapRotationMenuAutoClose}
            >
              <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '6px' }}>Map Rotation</div>

              <div
                style={{
                  display: 'flex',
                  gap: '6px',
                  alignItems: 'center',
                  marginBottom: '8px',
                  paddingBottom: '8px',
                  borderBottom: '1px solid var(--border-color)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setMainMapRotation({ enabled: !mapRotationConfig.enabled })}
                  title={mapRotationConfig.enabled ? 'Turn map rotation off' : 'Turn map rotation on'}
                  style={{
                    fontSize: '11px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: '1px solid var(--border-color)',
                    background: mapRotationConfig.enabled ? 'var(--accent-color)' : 'var(--bg-tertiary)',
                    color: 'var(--text-primary)',
                    fontWeight: 700,
                    textShadow: 'none',
                    boxShadow: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {mapRotationConfig.enabled ? 'Rotation On' : 'Rotation Off'}
                </button>

                <select
                  value={mapRotationConfig.intervalSeconds}
                  onChange={(e) => setMainMapRotation({ intervalSeconds: Number(e.target.value) || 60 })}
                  title="Main map rotation interval"
                  disabled={!mapRotationConfig.enabled}
                  style={{
                    fontSize: '11px',
                    padding: '3px 6px',
                    borderRadius: '4px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-tertiary)',
                    color: 'var(--text-primary)',
                    cursor: mapRotationConfig.enabled ? 'pointer' : 'not-allowed',
                    opacity: mapRotationConfig.enabled ? 1 : 0.8,
                  }}
                >
                  <option value={15}>15s</option>
                  <option value={30}>30s</option>
                  <option value={60}>1m</option>
                  <option value={120}>2m</option>
                  <option value={300}>5m</option>
                  <option value={600}>10m</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
                <button
                  type="button"
                  onClick={() => setMainMapRotation({ selectedIds: availableBaseMapIds })}
                  style={{
                    fontSize: '10px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--accent-color)',
                    color: 'var(--text-primary)',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setMainMapRotation({ selectedIds: [], enabled: false })}
                  style={{
                    fontSize: '10px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-tertiary)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                  }}
                >
                  None
                </button>
              </div>

              <div style={{ fontSize: '10px', opacity: 0.9, marginBottom: '6px', color: 'var(--text-secondary)' }}>
                {mainMapRotationSelected.size} of {availableBaseMapIds.length} main maps selected for rotation.
              </div>

              <div
                style={{
                  maxHeight: '210px',
                  overflowY: 'auto',
                  border: '1px solid var(--border-color)',
                  borderRadius: '4px',
                  padding: '4px 6px',
                  background: 'rgba(0,0,0,0.18)',
                }}
              >
                {availableBaseMapIds.map((styleId) => (
                  <label
                    key={styleId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '11px',
                      margin: '3px 0',
                      cursor: 'pointer',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={mainMapRotationSelected.has(styleId)}
                      onChange={() => toggleMainMapRotationStyle(styleId)}
                      style={{
                        accentColor: 'var(--accent-color)',
                        cursor: 'pointer',
                      }}
                    />
                    <span>
                      {styleId === mapStyle ? '★ ' : ''}
                      {MAP_STYLES[styleId]?.name || styleId}
                      {/* Same predicate the rotation timer uses to skip
                          globe-incompatible styles (empty url ⇒ MODIS). */}
                      {isGlobe3D && !MAP_STYLES[styleId]?.url ? ' (2D only)' : ''}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Satellite toggle */}

      {/* DX weather hover overlay */}

      {!hideOverlays && !mapUiHidden && (
        <CallsignWeatherOverlay hoveredSpot={hoveredSpot} enabled={dxWeatherAllowed} allUnits={allUnits} />
      )}

      {/* VOACAP heatmap settings on the 3D globe — the flat/azimuthal maps use the
          layer's own Leaflet panel. Not in low-memory mode, where the globe draws
          no overlays. */}
      {isGlobe3D && !lowMemoryMode && !hideOverlays && !mapUiHidden && pluginLayerStates['voacap-heatmap']?.enabled && (
        <VoacapGlobeControl onClose={() => window.hamclockLayerControls?.toggleLayer('voacap-heatmap', false)} />
      )}

      {/* Display-time scrubber (Time Shift layer) — floats over every projection */}
      {!hideOverlays && !mapUiHidden && pluginLayerStates['time-shift']?.enabled && (
        <TimeShiftControl onClose={() => window.hamclockLayerControls?.toggleLayer('time-shift', false)} />
      )}

      {/* DX News Ticker - left side of bottom bar (independent of UI hide toggle) */}
      {!hideOverlays && showDXNews && !compact && <DXNewsTicker />}

      {/* Legend toggle button */}
      {!hideOverlays && !mapUiHidden && (
        <button
          onClick={onLegendToggle}
          data-compact-pop={compact ? 'legend' : undefined}
          title={legendOpen ? 'Hide legend' : 'Show legend'}
          aria-expanded={compact ? legendOpen : undefined}
          style={{
            position: 'absolute',
            bottom: compact ? '8px' : showLegend ? '80px' : '44px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(0, 0, 0, 0.85)',
            border: `1px solid ${compact && hasMapBandFilter ? '#00ffcc' : '#444'}`,
            borderRadius: compact ? '999px' : '4px',
            padding: compact ? '6px 12px' : '2px 8px',
            zIndex: 1001,
            cursor: 'pointer',
            fontSize: compact ? '12px' : '10px',
            fontFamily: 'var(--font-mono)',
            color: compact && hasMapBandFilter ? '#00ffcc' : '#888',
            lineHeight: 1.2,
          }}
        >
          {compact
            ? `${legendOpen ? '▼' : '▲'} Bands${hasMapBandFilter ? ` · ${selectedMapBands.size}` : ''}`
            : showLegend
              ? '▼ Legend'
              : '▲ Legend'}
        </button>
      )}

      {/* Legend - centered above news ticker */}
      {!hideOverlays && !mapUiHidden && legendOpen && (
        <div
          data-compact-pop={compact ? 'legend' : undefined}
          style={{
            position: 'absolute',
            bottom: compact ? '46px' : '44px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(0, 0, 0, 0.85)',
            border: '1px solid #444',
            borderRadius: '6px',
            padding: '6px 10px',
            zIndex: 1000,
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
            fontSize: '11px',
            fontFamily: 'var(--font-mono)',
            flexWrap: 'nowrap',
            ...(compact ? { width: 'max-content', maxWidth: 'calc(100% - 20px)', boxSizing: 'border-box' } : {}),
          }}
        >
          <div
            style={{
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              ...(compact ? { flexWrap: 'wrap', justifyContent: 'center', gap: '6px' } : {}),
            }}
          >
            {!compact && <span style={{ color: '#888' }}>Bands:</span>}
            <button
              type="button"
              onClick={() => clearMapBandFilter()}
              title="Show all bands"
              style={{
                background: hasMapBandFilter ? 'rgba(120,120,120,0.35)' : '#00ffcc',
                color: hasMapBandFilter ? '#ccc' : '#001f1a',
                padding: '2px 5px',
                borderRadius: '3px',
                fontWeight: '700',
                border: hasMapBandFilter ? '1px solid #666' : '1px solid rgba(0,0,0,0.35)',
                cursor: 'pointer',
                lineHeight: 1.1,
              }}
            >
              ALL
            </button>
            {visibleBandLegendOrder.map((band) => {
              const bg = getBandColorForBand(band, effectiveBandColors);
              const fg = getBandTextColor(bg);
              const isEditing = editingBand === band;
              const isSelected = selectedMapBands.has(normalizeBandKey(band));
              const isDimmed = hasMapBandFilter && !isSelected;
              return (
                <button
                  key={band}
                  type="button"
                  onClick={(e) => {
                    if (e.shiftKey) {
                      openBandColorEditor(band);
                      return;
                    }
                    toggleMapBand(band);
                  }}
                  title={`Click to filter ${band}; Shift+Click to edit color`}
                  style={{
                    background: bg,
                    color: fg,
                    padding: '2px 5px',
                    borderRadius: '3px',
                    fontWeight: '600',
                    border: isEditing
                      ? '2px solid #ffffff'
                      : isSelected
                        ? '1px solid #00ffcc'
                        : '1px solid rgba(0,0,0,0.35)',
                    cursor: 'pointer',
                    lineHeight: 1.1,
                    opacity: isDimmed ? 0.35 : 1,
                  }}
                >
                  {band}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {!hideOverlays && !mapUiHidden && legendOpen && editingBand && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: '92px',
            transform: 'translateX(-50%)',
            background: 'rgba(0, 0, 0, 0.92)',
            border: '1px solid #555',
            borderRadius: '6px',
            padding: '8px',
            zIndex: 1001,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontFamily: 'var(--font-mono)',
            fontSize: '11px',
          }}
        >
          <span style={{ color: '#bbb' }}>{editingBand}</span>
          <input
            type="color"
            value={editingColor}
            onChange={(e) => setEditingColor(e.target.value)}
            style={{
              width: '26px',
              height: '20px',
              padding: 0,
              border: '1px solid #444',
              background: 'transparent',
              cursor: 'pointer',
            }}
          />
          <span
            style={{
              width: '80px',
              background: '#111',
              color: '#ddd',
              border: '1px solid #444',
              borderRadius: '3px',
              padding: '2px 5px',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {editingColor}
          </span>
          <button
            type="button"
            onClick={saveBandColor}
            style={{
              background: '#1f6d35',
              color: '#d2ffd8',
              border: '1px solid #3da15d',
              borderRadius: '4px',
              padding: '3px 7px',
              cursor: 'pointer',
            }}
          >
            Save
          </button>
          <button
            type="button"
            onClick={resetBandColor}
            style={{
              background: '#6f3f0f',
              color: '#ffd7b0',
              border: '1px solid #a76a2d',
              borderRadius: '4px',
              padding: '3px 7px',
              cursor: 'pointer',
            }}
          >
            Reset
          </button>
          <button
            type="button"
            onClick={resetAllBandColors}
            style={{
              background: '#5b1d1d',
              color: '#ffc1c1',
              border: '1px solid #9a3d3d',
              borderRadius: '4px',
              padding: '3px 7px',
              cursor: 'pointer',
            }}
          >
            Reset All
          </button>
          <button
            type="button"
            onClick={() => setEditingBand(null)}
            style={{
              background: '#222',
              color: '#ddd',
              border: '1px solid #555',
              borderRadius: '4px',
              padding: '3px 7px',
              cursor: 'pointer',
            }}
          >
            Close
          </button>
        </div>
      )}
      <style>{`
        ${mapUiHidden ? '.leaflet-control-container,.grayline-control,.muf-map-control,.voacap-heatmap-control,.rbn-control,.lightning-stats,.lightning-proximity,.wspr-filter-control,.wspr-stats,.wspr-legend,.wspr-chart{display:none !important;}' : ''}
        .ohc-rotator-bearing {
          stroke-dasharray: 10 10;
          animation: ohcRotDash 2.8s linear infinite, ohcRotPulse 3.2s ease-in-out infinite;
          filter: drop-shadow(0 0 4px rgba(0,255,255,0.25));
        }

        .ohc-rotator-bearing-glow {
          stroke-dasharray: 10 10;
          animation: ohcRotDash 2.8s linear infinite, ohcRotGlow 3.2s ease-in-out infinite;
        }

        @keyframes ohcRotDash {
          from { stroke-dashoffset: 0; }
          to   { stroke-dashoffset: -44; }
        }

        @keyframes ohcRotPulse {
          0%,100% { opacity: 0.55; }
          50%     { opacity: 0.95; }
        }

        @keyframes ohcRotGlow {
          0%,100% { opacity: 0.10; }
          50%     { opacity: 0.24; }
        }
      `}</style>
    </div>
  );
};

export default WorldMap;
