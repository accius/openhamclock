/**
 * POTAPanel Component
 * Displays Parks on the Air activations with ON/OFF toggle, plus an
 * Upcoming tab for scheduled activations (does not change the live list).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import ActivatePanel from './ActivatePanel.jsx';
import PotaUpcomingList from './PotaUpcomingList.jsx';
import { usePOTAScheduled } from '../hooks/usePOTAScheduled.js';

const _icon = () =>
  L.divIcon({
    className: '',
    html: `<span style="display:inline-block;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:14px solid #44cc44;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.6));"></span>`,
    iconSize: [14, 14],
    iconAnchor: [7, 14],
  });
export const mapDefs = {
  name: 'POTA',
  get icon() {
    return _icon();
  },
  shape: '▲',
  color: '#44cc44',
};
export const POTAPanel = ({
  data,
  loading,
  lastUpdated,
  lastChecked,
  showOnMap,
  onToggleMap,
  showLabelsOnMap = true,
  onToggleLabelsOnMap,
  onSpotClick,
  onHoverSpot,
  filters,
  onOpenFilters,
  filteredData,
}) => {
  const { t } = useTranslation();
  const [view, setView] = useState('live');
  const scheduled = usePOTAScheduled();

  const tabBtn = (id, label) => (
    <button
      type="button"
      onClick={() => setView(id)}
      aria-pressed={view === id}
      style={{
        flex: 1,
        padding: '3px 0',
        background: view === id ? 'rgba(68, 204, 68, 0.15)' : 'transparent',
        border: 'none',
        borderBottom: view === id ? '2px solid #44cc44' : '2px solid transparent',
        color: view === id ? '#44cc44' : 'var(--text-muted)',
        fontSize: '10px',
        fontFamily: 'var(--font-mono)',
        fontWeight: view === id ? '700' : '400',
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  );

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div
        role="tablist"
        aria-label={t('pota.viewTabs', { defaultValue: 'POTA live and upcoming' })}
        style={{ display: 'flex', borderBottom: '1px solid var(--border-color)', flexShrink: 0 }}
      >
        {tabBtn('live', t('pota.tab.live', { defaultValue: 'Live' }))}
        {tabBtn(
          'upcoming',
          t('pota.tab.upcoming', {
            defaultValue: scheduled.data.length ? `Upcoming (${scheduled.data.length})` : 'Upcoming',
          }),
        )}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: view === 'upcoming' ? 'auto' : 'hidden' }}>
        {view === 'live' ? (
          <ActivatePanel
            mapDefs={mapDefs}
            data={data}
            loading={loading}
            lastUpdated={lastUpdated}
            lastChecked={lastChecked}
            showOnMap={showOnMap}
            onToggleMap={onToggleMap}
            showLabelsOnMap={showLabelsOnMap}
            onToggleLabelsOnMap={onToggleLabelsOnMap}
            onSpotClick={onSpotClick}
            onHoverSpot={onHoverSpot}
            filters={filters}
            onOpenFilters={onOpenFilters}
            filteredData={filteredData}
          />
        ) : (
          <div style={{ padding: '6px' }}>
            <PotaUpcomingList items={scheduled.data} loading={scheduled.loading} />
          </div>
        )}
      </div>
    </div>
  );
};

export default POTAPanel;
