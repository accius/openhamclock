/**
 * Compact list of upcoming POTA activations (schedule, not live spots).
 */
import { useTranslation } from 'react-i18next';
import CallsignLink from './CallsignLink.jsx';
import { useCallsignPopup } from './CallsignPopupManager.jsx';

function formatWhen(startMs) {
  if (!Number.isFinite(startMs)) return '';
  const d = new Date(startMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const mon = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${mon}-${day} ${hh}:${mm}z`;
}

export default function PotaUpcomingList({ items = [], loading = false, limit = 40 }) {
  const { t } = useTranslation();
  const { showPopup } = useCallsignPopup();
  const rows = items.slice(0, limit);

  if (loading && rows.length === 0) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '10px' }}>
        <div className="loading-spinner" />
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '10px', fontSize: '11px' }}>
        {t('pota.upcoming.empty', { defaultValue: 'No upcoming POTA activations in the next 60 days' })}
      </div>
    );
  }

  return (
    <div style={{ fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
      {rows.map((row) => (
        <div
          key={row.id}
          style={{
            padding: '4px 6px',
            marginBottom: '3px',
            background: row.active ? 'rgba(68, 204, 68, 0.12)' : 'var(--bg-tertiary)',
            borderLeft: `2px solid ${row.active ? 'var(--accent-green)' : 'var(--accent-cyan)'}`,
            borderRadius: '3px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
            <CallsignLink call={row.activator} color="var(--accent-amber)" fontWeight="700" onPopup={showPopup} />
            <span style={{ color: row.active ? 'var(--accent-green)' : 'var(--text-muted)', fontSize: '10px' }}>
              {row.active ? t('pota.upcoming.now', { defaultValue: 'NOW' }) : formatWhen(row.startMs)}
            </span>
          </div>
          <div style={{ color: 'var(--text-secondary)', fontSize: '10px' }}>
            {row.reference}
            {row.locationDesc ? ` · ${row.locationDesc}` : ''}
            {row.frequencies ? ` · ${row.frequencies}` : ''}
          </div>
          {row.name && (
            <div
              style={{
                color: 'var(--text-muted)',
                fontSize: '10px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {row.name}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
