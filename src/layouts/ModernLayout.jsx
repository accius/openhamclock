/**
 * Modern layout — fully responsive.
 *
 * Desktop (>1024px):  Header | Left sidebar | Map | Right sidebar
 *                     Sidebars scale proportionally with viewport width:
 *                       Left:  clamp(260px, 18vw, 480px)
 *                       Right: clamp(280px, 20vw, 500px)
 *                     e.g. at 1440px → 260/288px; 1920px → 345/384px; 2560px → 460/500px
 * Tablet (768–1024):  Header | Map (full width) | Panels in 2-col grid
 * Mobile (<768):      Compact header | Map | Panels stacked one per row, scroll
 */
import { useState, useRef } from 'react';
import {
  Header,
  WorldMap,
  PublicServicePanel,
  DXClusterPanel,
  PotaSotaPanel,
  ContestPanel,
  SpecialEventStationsPanel,
  SolarPanel,
  PropagationPanel,
  DXpeditionPanel,
  PSKReporterPanel,
  WeatherPanel,
  AnalogClockPanel,
  DXLocalTime,
} from '../components';
import { useRig } from '../contexts/RigContext.jsx';
import { calculateDistance, formatDistance } from '../utils/geo.js';
import { findDXPathForSpot } from '../utils/dxClusterSpotMatcher';
import { DXGridInput } from '../components/DXGridInput.jsx';
import { DXCallsignInput } from '../components/DXCallsignInput.jsx';
import { DXFavorites } from '../components/DXFavorites.jsx';
import DXCCSelect from '../components/DXCCSelect.jsx';
import useBreakpoint from '../hooks/app/useBreakpoint';
import { useCallsignPopup } from '../components/CallsignPopupManager.jsx';
import { usePublicServiceEvent } from '../hooks/usePublicServiceEvent.js';

export default function ModernLayout(props) {
  const {
    config,
    t,
    utcTime,
    utcDate,
    localTime,
    localDate,
    localWeather,
    dxWeather,
    localAlerts,
    dxAlerts,
    spaceWeather,
    solarIndices,
    use12Hour,
    handleTimeFormatToggle,
    setShowSettings,
    handleUpdateClick,
    handleFullscreenToggle,
    isFullscreen,
    updateInProgress,
    isLocalInstall,
    leftSidebarVisible,
    rightSidebarVisible,
    scale,
    deGrid,
    dxGrid,
    dxLocation,
    dxCallsign,
    dxLocked,
    handleDXChange,
    handleToggleDxLock,
    deSunTimes,
    dxSunTimes,
    dxTimezone,
    dxSolarFallback,
    showDxWeather,
    currentTime,
    classicAnalogClock,
    bandConditions,
    propagation,
    dxClusterData,
    potaSpots,
    filteredPotaSpots,
    wwffSpots,
    filteredWwffSpots,
    sotaSpots,
    filteredSotaSpots,
    wwbotaSpots,
    filteredWwbotaSpots,
    mySpots,
    dxpeditions,
    contests,
    specialEvents,
    pskReporter,
    wsjtx,
    filteredPskSpots,
    wsjtxMapSpots,
    dxFilters,
    setDxFilters,
    mapBandFilter,
    setMapBandFilter,
    pskFilters,
    setShowDXFilters,
    setShowPSKFilters,
    potaFilters,
    setShowPotaFilters,
    sotaFilters,
    setShowSotaFilters,
    wwffFilters,
    setShowWwffFilters,
    wwbotaFilters,
    setShowWwbotaFilters,
    mapLayers,
    toggleDXPaths,
    toggleDXLabels,
    togglePOTA,
    togglePOTALabels,
    toggleWWFF,
    toggleWWFFLabels,
    toggleSOTA,
    toggleSOTALabels,
    toggleWWBOTA,
    toggleWWBOTALabels,
    toggleSatellites,
    togglePSKReporter,
    togglePSKPaths,
    toggleWSJTX,
    hoveredSpot,
    setHoveredSpot,
    filteredSatellites,
    aprsData,
  } = props;

  const { tuneTo } = useRig();
  const publicService = usePublicServiceEvent();
  const { breakpoint } = useBreakpoint();
  const [showDxccSelect, setShowDxccSelect] = useState(false);
  const { showPopup } = useCallsignPopup();
  const callsignInfoRef = useRef(null);
  const isMobile = breakpoint === 'mobile';
  const isTablet = breakpoint === 'tablet';

  const handleParkSpotClick = (spot) => {
    tuneTo(spot);
    if (spot.lat != null && spot.lon != null) {
      handleDXChange({ lat: spot.lat, lon: spot.lon, callsign: spot.call ?? null });
    }
  };
  const handleDXSpotClick = (spot) => {
    tuneTo(spot);
    const path = findDXPathForSpot(dxClusterData.paths || [], spot);
    if (path && path.dxLat != null && path.dxLon != null) {
      handleDXChange({ lat: path.dxLat, lon: path.dxLon, callsign: spot.call ?? spot.dxCall ?? null });
    }
  };

  // ─── Shared map component ───
  const mapComponent = (style) => (
    <div style={{ position: 'relative', borderRadius: '6px', overflow: 'hidden', ...style }}>
      <WorldMap
        config={config}
        isLocalInstall={isLocalInstall}
        deLocation={config.location}
        dxLocation={dxLocation}
        onDXChange={handleDXChange}
        dxLocked={dxLocked}
        potaSpots={filteredPotaSpots ? filteredPotaSpots : potaSpots.data}
        wwffSpots={filteredWwffSpots ? filteredWwffSpots : wwffSpots.data}
        sotaSpots={filteredSotaSpots ? filteredSotaSpots : sotaSpots.data}
        wwbotaSpots={filteredWwbotaSpots ? filteredWwbotaSpots : wwbotaSpots.data}
        mySpots={mySpots.data}
        dxPaths={dxClusterData.paths}
        dxFilters={dxFilters}
        mapBandFilter={mapBandFilter}
        onMapBandFilterChange={setMapBandFilter}
        satellites={filteredSatellites}
        pskReporterSpots={filteredPskSpots}
        showDeDxMarkers={mapLayers.showDeDxMarkers}
        showDXPaths={mapLayers.showDXPaths}
        showDXLabels={mapLayers.showDXLabels}
        onToggleDXLabels={toggleDXLabels}
        showPOTA={mapLayers.showPOTA}
        showPOTALabels={mapLayers.showPOTALabels}
        showWWFF={mapLayers.showWWFF}
        showWWFFLabels={mapLayers.showWWFFLabels}
        showSOTA={mapLayers.showSOTA}
        showSOTALabels={mapLayers.showSOTALabels}
        showWWBOTA={mapLayers.showWWBOTA}
        showWWBOTALabels={mapLayers.showWWBOTALabels}
        showSatellites={mapLayers.showSatellites}
        showPSKReporter={mapLayers.showPSKReporter}
        showPSKPaths={mapLayers.showPSKPaths}
        showMutualReception={config.showMutualReception !== false}
        wsjtxSpots={wsjtxMapSpots}
        showWSJTX={mapLayers.showWSJTX}
        showDXNews={mapLayers.showDXNews}
        onToggleSatellites={toggleSatellites}
        hoveredSpot={hoveredSpot}
        callsign={config.callsign}
        lowMemoryMode={config.lowMemoryMode}
        allUnits={config.allUnits}
        mouseZoom={config.mouseZoom}
        onSpotClick={tuneTo}
        {...(publicService.enabled
          ? { showAPRS: true, aprsStations: aprsData?.filteredStations, showAPRSLabels: true }
          : {})}
      />
      <div
        style={{
          position: 'absolute',
          bottom: '8px',
          left: '50%',
          transform: 'translateX(-50%)',
          fontSize: '13px',
          color: 'var(--text-muted)',
          background: 'rgba(0,0,0,0.7)',
          padding: '2px 8px',
          borderRadius: '4px',
        }}
      >
        {t('app.callsign', { callsign: config.callsign })}
      </div>
    </div>
  );

  // ─── Shared panel: DE location + weather ───
  const deLocationPanel = (
    <div className="panel" style={{ padding: isMobile ? '10px' : '14px', flex: '0 0 auto' }}>
      <div style={{ fontSize: '14px', color: 'var(--accent-cyan)', fontWeight: '700', marginBottom: '10px' }}>
        {t('app.dxLocation.deTitle')}
      </div>
      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '14px' }}>
        <div style={{ color: 'var(--accent-amber)', fontSize: '22px', fontWeight: '700', letterSpacing: '1px' }}>
          {deGrid}
        </div>
        <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '4px' }}>
          {config.location.lat.toFixed(4)}°, {config.location.lon.toFixed(4)}°
        </div>
        <div style={{ marginTop: '8px', fontSize: '13px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>☀ </span>
          <span style={{ color: 'var(--accent-amber)', fontWeight: '600' }}>{deSunTimes.local.sunrise}</span>
          {deSunTimes.local.sunset !== '' && (
            <>
              <span style={{ color: 'var(--text-secondary)' }}> → </span>
              <span style={{ color: 'var(--accent-purple)', fontWeight: '600' }}>
                {deSunTimes.local?.sunset ?? deSunTimes.sunset}
              </span>
              <span> {config.timezone}</span>
            </>
          )}
        </div>
      </div>
      <WeatherPanel weatherData={localWeather} allUnits={config.allUnits} alerts={localAlerts} />
    </div>
  );

  // ─── Shared panel: DX location ───
  const dxLocationPanel = (
    <div className="panel" style={{ padding: isMobile ? '10px' : '14px', flex: '0 0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
        <div style={{ fontSize: '14px', color: 'var(--accent-green)', fontWeight: '700' }}>
          {t('app.dxLocation.dxTitle')}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            onClick={() => setShowDxccSelect((prev) => !prev)}
            title={t('app.dxLocation.dxccToggleTitle')}
            aria-label={t('app.dxLocation.dxccToggleTitle')}
            style={{
              background: showDxccSelect ? 'var(--accent-amber)' : 'var(--bg-tertiary)',
              color: showDxccSelect ? '#000' : 'var(--text-secondary)',
              border: '1px solid ' + (showDxccSelect ? 'var(--accent-amber)' : 'var(--border-color)'),
              borderRadius: '4px',
              padding: '2px 6px',
              fontSize: '10px',
              cursor: 'pointer',
            }}
          >
            DXCC
          </button>
          <DXFavorites dxLocation={dxLocation} dxGrid={dxGrid} onDXChange={handleDXChange} dxLocked={dxLocked} />
          <button
            onClick={handleToggleDxLock}
            title={dxLocked ? t('app.dxLock.unlockTooltip') : t('app.dxLock.lockTooltip')}
            aria-label={dxLocked ? t('app.dxLock.unlockTooltip') : t('app.dxLock.lockTooltip')}
            style={{
              background: dxLocked ? 'var(--accent-amber)' : 'var(--bg-tertiary)',
              color: dxLocked ? '#000' : 'var(--text-secondary)',
              border: '1px solid ' + (dxLocked ? 'var(--accent-amber)' : 'var(--border-color)'),
              borderRadius: '4px',
              padding: '2px 6px',
              fontSize: '10px',
              cursor: 'pointer',
            }}
          >
            {dxLocked ? '🔒' : '🔓'}
          </button>
        </div>
      </div>
      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <DXGridInput
            dxGrid={dxGrid}
            onDXChange={handleDXChange}
            dxLocked={dxLocked}
            style={{
              color: 'var(--accent-green)',
              fontSize: '22px',
              fontWeight: '700',
            }}
          />
          <DXCallsignInput
            dxCallsign={dxCallsign}
            onDXChange={handleDXChange}
            dxLocked={dxLocked}
            style={{
              color: 'var(--accent-amber)',
              fontSize: '22px',
              fontWeight: '700',
            }}
          />
          <button
            ref={callsignInfoRef}
            onClick={() => dxCallsign && showPopup(dxCallsign, callsignInfoRef.current)}
            title={
              dxCallsign
                ? t('app.dxLocation.callsignLookupTitle', { callsign: dxCallsign })
                : t('app.dxLocation.callsignLookupEmptyTitle')
            }
            aria-label={t('app.dxLocation.callsignLookupAriaLabel')}
            aria-disabled={!dxCallsign}
            disabled={!dxCallsign}
            style={{
              background: dxCallsign ? 'var(--bg-tertiary)' : 'var(--bg-secondary)',
              color: dxCallsign ? 'var(--text-secondary)' : 'var(--text-muted)',
              border: '1px solid ' + (dxCallsign ? 'var(--border-color)' : 'transparent'),
              borderRadius: '4px',
              padding: '2px 6px',
              fontSize: '12px',
              cursor: dxCallsign ? 'pointer' : 'not-allowed',
              opacity: dxCallsign ? 1 : 0.5,
              maxWidth: '20px',
              flex: '0 0 auto',
            }}
          >
            i
          </button>
        </div>
        {showDxccSelect && (
          <DXCCSelect dxLocked={dxLocked} onDXChange={handleDXChange} style={{ margin: '5px 0 10px 0' }} />
        )}
        {dxLocation.lat != null && dxLocation.lon != null && (
          <DXLocalTime currentTime={currentTime} timezone={dxTimezone} solarTimezone={dxSolarFallback} />
        )}
        <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '8px' }}>
          {dxLocation.lat.toFixed(4)}°, {dxLocation.lon.toFixed(4)}°
        </div>
        <div style={{ marginTop: '8px', display: 'flex', gap: '16px', fontSize: '13px' }}>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>{t('app.dxLocation.beamDir')} </span>
            <span style={{ color: 'var(--accent-amber)', fontWeight: '600' }}>
              {t('app.dxLocation.sp')}{' '}
              {(() => {
                const dLon = ((dxLocation.lon - config.location.lon) * Math.PI) / 180;
                const dLat1 = (config.location.lat * Math.PI) / 180;
                const dLat2 = (dxLocation.lat * Math.PI) / 180;
                const y = Math.sin(dLon) * Math.cos(dLat2);
                const x = Math.cos(dLat1) * Math.sin(dLat2) - Math.sin(dLat1) * Math.cos(dLat2) * Math.cos(dLon);
                return `${Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360)}°`;
              })()}
            </span>
          </span>
          <span>
            <span style={{ color: 'var(--accent-cyan)', fontWeight: '600' }}>
              {(() => {
                const km = calculateDistance(config.location.lat, config.location.lon, dxLocation.lat, dxLocation.lon);
                return `📏 ${formatDistance(km, config.allUnits.dist)}`;
              })()}
            </span>
          </span>
        </div>
        <div style={{ marginTop: '8px', fontSize: '13px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>☀ </span>
          <span style={{ color: 'var(--accent-amber)', fontWeight: '600' }}>{dxSunTimes.sunrise}</span>
          <span style={{ color: 'var(--text-secondary)' }}> → </span>
          <span style={{ color: 'var(--accent-purple)', fontWeight: '600' }}>{dxSunTimes.sunset}</span>
          <span> UTC</span>
        </div>
      </div>
      {showDxWeather && <WeatherPanel weatherData={dxWeather} allUnits={config.allUnits} alerts={dxAlerts} />}
    </div>
  );

  // ─── Shared DX Cluster panel ───
  const dxCluster = config.panels?.dxCluster?.visible !== false && (
    <DXClusterPanel
      data={dxClusterData.spots}
      loading={dxClusterData.loading}
      error={dxClusterData.error}
      totalSpots={dxClusterData.totalSpots}
      filters={dxFilters}
      onFilterChange={setDxFilters}
      onOpenFilters={() => setShowDXFilters(true)}
      onHoverSpot={setHoveredSpot}
      onSpotClick={handleDXSpotClick}
      hoveredSpot={hoveredSpot}
      showOnMap={mapLayers.showDXPaths}
      onToggleMap={toggleDXPaths}
      userCallsign={config.callsign}
      deLat={config.location?.lat}
      deLon={config.location?.lon}
    />
  );

  const pskPanel = config.panels?.pskReporter?.visible !== false && (
    <PSKReporterPanel
      callsign={config.callsign}
      showMutualReception={config.showMutualReception !== false}
      pskReporter={pskReporter}
      showOnMap={mapLayers.showPSKReporter}
      onToggleMap={togglePSKReporter}
      showPaths={mapLayers.showPSKPaths}
      onTogglePaths={togglePSKPaths}
      filters={pskFilters}
      onOpenFilters={() => setShowPSKFilters(true)}
      onShowOnMap={(r) => {
        if (r.lat != null && r.lon != null) handleDXChange({ lat: r.lat, lon: r.lon });
      }}
      wsjtxDecodes={wsjtx.decodes}
      wsjtxClients={wsjtx.clients}
      wsjtxQsos={wsjtx.qsos}
      wsjtxWspr={wsjtx.wspr}
      wsjtxStats={wsjtx.stats}
      wsjtxLoading={wsjtx.loading}
      wsjtxEnabled={wsjtx.enabled}
      wsjtxPort={wsjtx.port}
      wsjtxRelayEnabled={wsjtx.relayEnabled}
      wsjtxRelayConnected={wsjtx.relayConnected}
      wsjtxSessionId={wsjtx.sessionId}
      showWSJTXOnMap={mapLayers.showWSJTX}
      onToggleWSJTXMap={toggleWSJTX}
      wsjtxRelayMulticast={config.wsjtxRelayMulticast}
    />
  );

  const potaSotaPanel = config.panels?.pota?.visible !== false && (
    <PotaSotaPanel
      potaData={potaSpots.data}
      potaLoading={potaSpots.loading}
      potaLastUpdated={potaSpots.lastUpdated}
      potaLastChecked={potaSpots.lastChecked}
      showPOTA={mapLayers.showPOTA}
      onTogglePOTA={togglePOTA}
      showPOTALabels={mapLayers.showPOTALabels}
      togglePOTALabels={togglePOTALabels}
      onPOTASpotClick={handleParkSpotClick}
      onPOTAHoverSpot={setHoveredSpot}
      potaFilters={potaFilters}
      setShowPotaFilters={setShowPotaFilters}
      filteredPotaSpots={filteredPotaSpots}
      sotaData={sotaSpots.data}
      sotaLoading={sotaSpots.loading}
      sotaLastUpdated={sotaSpots.lastUpdated}
      sotaLastChecked={sotaSpots.lastChecked}
      showSOTA={mapLayers.showSOTA}
      onToggleSOTA={toggleSOTA}
      showSOTALabels={mapLayers.showSOTALabels}
      toggleSOTALabels={toggleSOTALabels}
      onSOTASpotClick={handleParkSpotClick}
      onSOTAHoverSpot={setHoveredSpot}
      sotaFilters={sotaFilters}
      setShowSotaFilters={setShowSotaFilters}
      filteredSotaSpots={filteredSotaSpots}
      wwffData={wwffSpots.data}
      wwffLoading={wwffSpots.loading}
      wwffLastUpdated={wwffSpots.lastUpdated}
      wwffLastChecked={wwffSpots.lastChecked}
      showWWFF={mapLayers.showWWFF}
      onToggleWWFF={toggleWWFF}
      showWWFFLabels={mapLayers.showWWFFLabels}
      toggleWWFFLabels={toggleWWFFLabels}
      onWWFFSpotClick={handleParkSpotClick}
      onWWFFHoverSpot={setHoveredSpot}
      wwffFilters={wwffFilters}
      setShowWwffFilters={setShowWwffFilters}
      filteredWwffSpots={filteredWwffSpots}
      wwbotaData={wwbotaSpots.data}
      wwbotaLoading={wwbotaSpots.loading}
      wwbotaLastUpdated={wwbotaSpots.lastUpdated}
      wwbotaConnected={wwbotaSpots.connected}
      showWWBOTA={mapLayers.showWWBOTA}
      onToggleWWBOTA={toggleWWBOTA}
      showWWBOTALabels={mapLayers.showWWBOTALabels}
      toggleWWBOTALabels={toggleWWBOTALabels}
      onWWBOTASpotClick={handleParkSpotClick}
      onWWBOTAHoverSpot={setHoveredSpot}
      wwbotaFilters={wwbotaFilters}
      setShowWwbotaFilters={setShowWwbotaFilters}
      filteredWwbotaSpots={filteredWwbotaSpots}
    />
  );

  const headerEl = (
    <Header
      config={config}
      utcTime={utcTime}
      utcDate={utcDate}
      localTime={localTime}
      localDate={localDate}
      localWeather={localWeather}
      spaceWeather={spaceWeather}
      solarIndices={solarIndices}
      bandConditions={bandConditions}
      use12Hour={use12Hour}
      onTimeFormatToggle={handleTimeFormatToggle}
      onSettingsClick={() => setShowSettings(true)}
      onUpdateClick={handleUpdateClick}
      onFullscreenToggle={handleFullscreenToggle}
      isFullscreen={isFullscreen}
      updateInProgress={updateInProgress}
      showUpdateButton={isLocalInstall}
      breakpoint={breakpoint}
    />
  );

  /* ═══════════════════════════════════════════════════════════════
     MOBILE (<768px) — stacked modules, one at a time, scroll down
     ═══════════════════════════════════════════════════════════════ */
  if (isMobile) {
    // Each module gets a "card" wrapper for consistent full-width stacking
    const mobileCard = (child, key, opts = {}) => (
      <div key={key} style={{ width: '100%', minHeight: opts.minH || 'auto', flexShrink: 0 }}>
        {child}
      </div>
    );

    return (
      <div style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* Sticky header */}
        <div style={{ flexShrink: 0, padding: '4px' }}>{headerEl}</div>

        {/* Scrollable body — full-width stacked modules */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            overflowX: 'hidden',
            WebkitOverflowScrolling: 'touch',
            scrollSnapType: 'y proximity',
            padding: '4px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {/* Map — full viewport width, 60% of remaining height */}
          {mapComponent({ width: '100%', height: '60vh', minHeight: '240px', flexShrink: 0 })}

          {/* DE Location */}
          {mobileCard(deLocationPanel, 'de')}

          {/* DX Location */}
          {config.panels?.dxLocation?.visible !== false && mobileCard(dxLocationPanel, 'dx')}

          {/* DX Cluster — give it room to show spots */}
          {dxCluster && mobileCard(dxCluster, 'dxc', { minH: '280px' })}

          {/* PSK Reporter */}
          {pskPanel && mobileCard(pskPanel, 'psk', { minH: '250px' })}

          {/* Solar */}
          {config.panels?.solar?.visible !== false &&
            mobileCard(
              <SolarPanel solarIndices={solarIndices} bandConditions={bandConditions} config={config} />,
              'solar',
            )}

          {/* Propagation */}
          {config.panels?.propagation?.visible !== false &&
            mobileCard(
              <PropagationPanel
                propagation={propagation.data}
                loading={propagation.loading}
                bandConditions={bandConditions}
                allUnits={config.allUnits}
                propConfig={config.propagation}
                dxSpots={dxClusterData.spots}
                clusterFilters={dxFilters}
                deSunTimes={deSunTimes}
                currentTime={currentTime}
                timeZone={config.timezone}
              />,
              'prop',
            )}

          {/* DXpeditions */}
          {config.panels?.dxpeditions?.visible !== false &&
            mobileCard(<DXpeditionPanel data={dxpeditions.data} loading={dxpeditions.loading} />, 'dxped')}

          {/* POTA/SOTA/WWFF */}
          {potaSotaPanel && mobileCard(potaSotaPanel, 'pota')}

          {/* Contests */}
          {config.panels?.contests?.visible !== false &&
            mobileCard(<ContestPanel data={contests.data} loading={contests.loading} />, 'contests')}

          {config.panels?.specialEvents?.visible !== false &&
            mobileCard(
              <SpecialEventStationsPanel
                data={specialEvents?.data}
                loading={specialEvents?.loading}
                meta={specialEvents?.meta}
              />,
              'special-events',
            )}

          {config.panels?.publicService?.visible === true &&
            mobileCard(
              <PublicServicePanel stations={aprsData?.filteredStations} units={config.allUnits?.dist} />,
              'public-service',
              { minH: '280px' },
            )}

          {/* Bottom breathing room so last panel can scroll fully into view */}
          <div style={{ height: '20px', flexShrink: 0 }} />
        </div>
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════════
     TABLET (768–1024px) — map on top, panels in 2-col grid below
     ═══════════════════════════════════════════════════════════════ */
  if (isTablet) {
    return (
      <div style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ flexShrink: 0, padding: '4px 6px' }}>{headerEl}</div>

        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            overflowX: 'hidden',
            padding: '4px 6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {/* Map — full width, prominent */}
          {mapComponent({ width: '100%', height: '45vh', minHeight: '280px', flexShrink: 0 })}

          {/* Panels — 2-column grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {deLocationPanel}
              {config.panels?.dxLocation?.visible !== false && dxLocationPanel}
              {config.panels?.solar?.visible !== false && (
                <SolarPanel solarIndices={solarIndices} bandConditions={bandConditions} config={config} />
              )}
              {config.panels?.propagation?.visible !== false && (
                <PropagationPanel
                  propagation={propagation.data}
                  loading={propagation.loading}
                  bandConditions={bandConditions}
                  allUnits={config.allUnits}
                  propConfig={config.propagation}
                  dxSpots={dxClusterData.spots}
                  clusterFilters={dxFilters}
                  deSunTimes={deSunTimes}
                  currentTime={currentTime}
                  timeZone={config.timezone}
                />
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {dxCluster && <div style={{ minHeight: '200px', flex: '2 1 auto', overflow: 'hidden' }}>{dxCluster}</div>}
              {pskPanel && <div style={{ minHeight: '160px', flex: '1 1 auto', overflow: 'hidden' }}>{pskPanel}</div>}
              {config.panels?.dxpeditions?.visible !== false && (
                <DXpeditionPanel data={dxpeditions.data} loading={dxpeditions.loading} />
              )}
              {potaSotaPanel}
              {config.panels?.contests?.visible !== false && (
                <ContestPanel data={contests.data} loading={contests.loading} />
              )}
              {config.panels?.specialEvents?.visible !== false && (
                <SpecialEventStationsPanel
                  data={specialEvents?.data}
                  loading={specialEvents?.loading}
                  meta={specialEvents?.meta}
                />
              )}
              {config.panels?.publicService?.visible === true && (
                <PublicServicePanel stations={aprsData?.filteredStations} units={config.allUnits?.dist} />
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ═══════════════════════════════════════════════════════════════
     DESKTOP (>1024px) — 3-column: left sidebar | map | right sidebar
     Sidebars scale proportionally with viewport width so ultra-wide
     monitors get wider panels instead of an oversized map.
     ═══════════════════════════════════════════════════════════════ */
  // Proportional sidebar widths that grow with viewport
  // clamp(min, preferred, max) — sidebars take ~18-22% of viewport each
  const leftW = leftSidebarVisible ? 'clamp(260px, 18vw, 480px)' : '0px';
  const rightW = rightSidebarVisible ? 'clamp(280px, 20vw, 500px)' : '0px';

  const getGridCols = () => {
    if (!leftSidebarVisible && !rightSidebarVisible) return '1fr';
    if (!leftSidebarVisible) return `1fr ${rightW}`;
    if (!rightSidebarVisible) return `${leftW} 1fr`;
    return `${leftW} 1fr ${rightW}`;
  };

  return (
    <div
      style={{
        width: scale < 1 ? `${100 / scale}vw` : '100vw',
        height: scale < 1 ? `${100 / scale}vh` : '100vh',
        transform: `scale(${scale})`,
        transformOrigin: 'center center',
        display: 'grid',
        gridTemplateColumns: getGridCols(),
        gridTemplateRows: 'auto 1fr',
        gap: leftSidebarVisible || rightSidebarVisible ? '8px' : '0',
        padding: leftSidebarVisible || rightSidebarVisible ? '8px' : '0',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {headerEl}

      {/* LEFT SIDEBAR */}
      {leftSidebarVisible && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto', overflowX: 'hidden' }}>
          {config.panels?.deLocation?.visible !== false && deLocationPanel}
          {config.panels?.dxLocation?.visible !== false && dxLocationPanel}
          {classicAnalogClock && (
            <div className="panel" style={{ flex: '0 0 auto', minHeight: '200px' }}>
              <AnalogClockPanel currentTime={currentTime} sunTimes={deSunTimes} />
            </div>
          )}
          {config.panels?.solar?.visible !== false && (
            <SolarPanel solarIndices={solarIndices} bandConditions={bandConditions} config={config} />
          )}
          {config.panels?.propagation?.visible !== false && (
            <PropagationPanel
              propagation={propagation.data}
              loading={propagation.loading}
              bandConditions={bandConditions}
              allUnits={config.allUnits}
              propConfig={config.propagation}
              dxSpots={dxClusterData.spots}
              clusterFilters={dxFilters}
              deSunTimes={deSunTimes}
              currentTime={currentTime}
              timeZone={config.timezone}
            />
          )}
        </div>
      )}

      {/* CENTER - MAP */}
      {mapComponent({ width: '100%', height: '100%', minWidth: 0 })}

      {/* RIGHT SIDEBAR — panels flex to fill available height evenly */}
      {rightSidebarVisible && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', overflow: 'hidden' }}>
          {config.panels?.publicService?.visible === true && (
            <div style={{ flex: '0 0 280px', minHeight: '220px', overflow: 'auto' }}>
              <PublicServicePanel stations={aprsData?.filteredStations} units={config.allUnits?.dist} />
            </div>
          )}
          {dxCluster && (
            <div style={{ flex: `${config.panels?.dxCluster?.size || 3} 1 0`, minHeight: '140px', overflow: 'hidden' }}>
              {dxCluster}
            </div>
          )}
          {pskPanel && (
            <div
              style={{ flex: `${config.panels?.pskReporter?.size || 2} 1 0`, minHeight: '120px', overflow: 'hidden' }}
            >
              {pskPanel}
            </div>
          )}
          {config.panels?.dxpeditions?.visible !== false && (
            <div
              style={{ flex: `${config.panels?.dxpeditions?.size || 1} 1 0`, minHeight: '60px', overflow: 'hidden' }}
            >
              <DXpeditionPanel data={dxpeditions.data} loading={dxpeditions.loading} />
            </div>
          )}
          {potaSotaPanel && (
            <div style={{ flex: `${config.panels?.pota?.size || 1} 1 0`, minHeight: '60px', overflow: 'hidden' }}>
              {potaSotaPanel}
            </div>
          )}
          {config.panels?.contests?.visible !== false && (
            <div style={{ flex: `${config.panels?.contests?.size || 1} 1 0`, minHeight: '60px', overflow: 'hidden' }}>
              <ContestPanel data={contests.data} loading={contests.loading} />
            </div>
          )}
          {config.panels?.specialEvents?.visible !== false && (
            <div
              style={{ flex: `${config.panels?.specialEvents?.size || 1} 1 0`, minHeight: '60px', overflow: 'hidden' }}
            >
              <SpecialEventStationsPanel
                data={specialEvents?.data}
                loading={specialEvents?.loading}
                meta={specialEvents?.meta}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
