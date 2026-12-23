/**
 * Special Event Stations panel — current and upcoming ARRL special-event stations.
 */
import { useTranslation } from 'react-i18next';
import CallsignLink from './CallsignLink.jsx';
import { useCallsignPopup } from './CallsignPopupManager.jsx';

function formatWhen(startMs, endMs, active, t) {
  if (active) return t('specialEvents.now', { defaultValue: 'NOW' });
  if (!Number.isFinite(startMs)) return '';
  const d = new Date(startMs);
  const mon = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const end = Number.isFinite(endMs) ? new Date(endMs) : null;
  const sameDay =
    end &&
    end.getUTCFullYear() === d.getUTCFullYear() &&
    end.getUTCMonth() === d.getUTCMonth() &&
    end.getUTCDate() === d.getUTCDate();
  if (sameDay) return `${mon}-${day} ${hh}:${mm}z`;
  if (!end) return `${mon}-${day} ${hh}:${mm}z`;
  const em = String(end.getUTCMonth() + 1).padStart(2, '0');
  const ed = String(end.getUTCDate()).padStart(2, '0');
  return `${mon}-${day} → ${em}-${ed}`;
}

export function SpecialEventStationsPanel({ data = [], loading = false, meta = null }) {
  const { t } = useTranslation();
  const { showPopup } = useCallsignPopup();
  const rows = Array.isArray(data) ? data : [];
  const activeCount = rows.filter((r) => r.active).length;

  return (
    <div className="panel" style={{ padding: '8px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div
        className="panel-header"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '6px',
          fontSize: '11px',
        }}
      >
        <span>{t('specialEvents.title', { defaultValue: 'SPECIAL EVENT STATIONS' })}</span>
        {activeCount > 0 && (
          <span style={{ fontSize: '9px', color: 'var(--accent-green)' }}>
            {activeCount} {t('specialEvents.active', { defaultValue: 'active' })}
          </span>
        )}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
        {loading && rows.length === 0 ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '10px' }}>
            <div className="loading-spinner" />
          </div>
        ) : rows.length === 0 ? (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '10px' }}>
            {t('specialEvents.empty', { defaultValue: 'No current or upcoming special event stations' })}
          </div>
        ) : (
          rows.slice(0, 40).map((row) => (
            <div
              key={row.id}
              style={{
                padding: '4px 6px',
                marginBottom: '3px',
                background: row.active ? 'var(--bg-tertiary)' : 'var(--bg-tertiary)',
                borderLeft: `2px solid ${row.active ? 'var(--accent-green)' : 'var(--accent-cyan)'}`,
                borderRadius: '3px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                {row.call ? (
                  <CallsignLink call={row.call} color="var(--accent-amber)" fontWeight="700" onPopup={showPopup} />
                ) : (
                  <span style={{ color: 'var(--accent-amber)', fontWeight: 700 }}>—</span>
                )}
                <span style={{ color: row.active ? 'var(--accent-green)' : 'var(--text-muted)', fontSize: '10px' }}>
                  {formatWhen(row.startMs, row.endMs, row.active, t)}
                </span>
              </div>
              <div
                style={{
                  color: 'var(--text-secondary)',
                  fontSize: '10px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {row.title}
              </div>
              <div style={{ color: 'var(--text-muted)', fontSize: '10px' }}>
                {row.location}
                {row.frequencies ? ` · ${row.frequencies}` : ''}
              </div>
            </div>
          ))
        )}
      </div>
      {meta?.limitation && (
        <div style={{ marginTop: '4px', fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.3 }}>
          {t('specialEvents.limitation', {
            defaultValue: 'Source: ARRL HTML listing (no public JSON feed).',
          })}
          {meta.stale ? ` · ${t('specialEvents.stale', { defaultValue: 'stale' })}` : ''}
        </div>
      )}
    </div>
  );
}

export default SpecialEventStationsPanel;
