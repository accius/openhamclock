/**
 * QrzLookupPanel — full QRZ station card with worked-before and logging
 * (dockable panel `qrz-lookup`).
 *
 * The lookup goes through useCallsignLookup → /api/callsign/:call, like the
 * callsign popups. With QRZ credentials the result carries the whole record:
 * name, QTH, license, QSL routes and photo. Without them the panel shows
 * what the fallback sources know and says so.
 *
 * "Log contact" opens a drawer holding the shared QsoForm, filled in from the
 * lookup and the rig, for the operator to check; "Log QSO" there saves it the
 * same way LogbookPanel does (logbookStore.add, then the log-sync hand-off).
 *
 * The street address stays hidden until asked for: these screens are often on
 * public display.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useCallsignLookup from '../hooks/app/useCallsignLookup.js';
import { useLogbook } from '../hooks/useLogbook.js';
import { useWorkedBefore } from '../hooks/useWorkedBefore.js';
import { useRig } from '../contexts/RigContext.jsx';
import { extractBaseCall } from './CallsignLink.jsx';
import QsoForm, { inputStyle, smallBtnStyle } from './QsoForm.jsx';
import { calculateBearing, calculateDistance, formatDistance, maidenheadToLatLon } from '../utils/geo.js';
import { formatBearing } from '../utils/bearing.js';
import { contactHistory } from '../utils/contactHistory.js';
import { onQsoLogged } from '../utils/logsync.js';
import { buildStationProfile } from '../utils/stationProfile.js';
import {
  isValidCallsignQuery,
  normalizeCallsignQuery,
  pushHistory,
  loadCallsignSearchHistory,
  saveCallsignSearchHistory,
} from '../utils/callsignSearchHistory.js';

const LOGGED_FLASH_MS = 4000;

const linkButtonStyle = {
  background: 'none',
  border: 'none',
  padding: 0,
  color: 'var(--accent-cyan)',
  cursor: 'pointer',
  font: 'inherit',
  textAlign: 'left',
};

const Row = ({ label, children }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginBottom: '3px' }}>
    <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{label}</span>
    <span style={{ textAlign: 'right', overflowWrap: 'anywhere', minWidth: 0 }}>{children}</span>
  </div>
);

/** "LoTW ✓" / "LoTW ✗"; nothing when the record doesn't say. */
const QslFlag = ({ name, value }) =>
  value == null ? null : (
    <span
      style={{ color: value ? 'var(--accent-green)' : 'var(--text-muted)', marginLeft: '8px', whiteSpace: 'nowrap' }}
    >
      {name} {value ? '✓' : '✗'}
    </span>
  );

/** Where the station is, from the callbook position or else its grid. */
const locate = (data, grid) => {
  if (Number.isFinite(data?.lat) && Number.isFinite(data?.lon)) return { lat: data.lat, lon: data.lon };
  if (!grid) return null;
  const pos = maidenheadToLatLon(grid);
  return Number.isFinite(pos?.lat) && Number.isFinite(pos?.lon) ? { lat: pos.lat, lon: pos.lon } : null;
};

export const QrzLookupPanel = ({ deLocation, units, onSetDX, dxLocked, userCallsign, myGrid }) => {
  const { t } = useTranslation();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [recent, setRecent] = useState(loadCallsignSearchHistory);
  const [showStreet, setShowStreet] = useState(false);
  const [largePhoto, setLargePhoto] = useState(false);
  const [brokenPhoto, setBrokenPhoto] = useState(''); // URL that failed to load
  const [logging, setLogging] = useState(false);
  const [justLogged, setJustLogged] = useState('');
  const flashTimer = useRef(null);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const { data, loading, error, refetch } = useCallsignLookup(query || null);
  const { qsos, add } = useLogbook();
  const { getStatus } = useWorkedBefore();
  const rig = useRig();
  const rigReady = !!rig?.connected && rig.freq > 0;

  const station = useMemo(() => buildStationProfile(data), [data]);
  const history = useMemo(() => contactHistory(qsos, query), [qsos, query]);
  // Worked according to a connected logger (N3FJP, N1MM), which gives no date here
  const workedElsewhere = !!query && history.count === 0 && getStatus(query) != null;

  const commit = (raw) => {
    const call = normalizeCallsignQuery(raw);
    if (!isValidCallsignQuery(call)) {
      setInvalid(!!call);
      return;
    }
    setInvalid(false);
    setInput(call);
    if (call === query) {
      // Asking again for the same station: retry when the record is incomplete
      if (!loading && !station?.fromQrz) refetch();
      return;
    }
    setQuery(call);
    setShowStreet(false);
    setLargePhoto(false);
    setLogging(false);
    setJustLogged('');
    setRecent((prev) => {
      const next = pushHistory(prev, call);
      saveCallsignSearchHistory(next);
      return next;
    });
  };

  const handleSaved = async (record) => {
    const saved = await add({ ...record, extras: {} });
    onQsoLogged(saved, { myCall: userCallsign });
    setLogging(false);
    setJustLogged(saved.call);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setJustLogged(''), LOGGED_FLASH_MS);
  };

  const position = locate(data, station?.grid);
  const hasDE = Number.isFinite(deLocation?.lat) && Number.isFinite(deLocation?.lon);
  const fromDe =
    position && hasDE
      ? {
          km: calculateDistance(deLocation.lat, deLocation.lon, position.lat, position.lon),
          bearing: Math.round(calculateBearing(deLocation.lat, deLocation.lon, position.lat, position.lon)),
        }
      : null;

  // The callbook grid is the home station's: right for K1ABC, wrong for K1ABC/P
  const isPortable = extractBaseCall(query) !== query;
  const prefill = {
    call: query,
    gridsquare: isPortable ? '' : station?.grid || '',
    name: station?.fullName || '',
    // Without a rig the operator picks the mode; don't let a default slip by
    ...(rigReady ? {} : { mode: '' }),
  };

  const photo = station?.image && station.image !== brokenPhoto ? station.image : '';
  const hasQslFlags = station && [station.lotw, station.eqsl, station.paperQsl].some((v) => v != null);

  const photoButton = photo && (
    <button
      type="button"
      onClick={() => setLargePhoto((v) => !v)}
      aria-expanded={largePhoto}
      aria-label={
        largePhoto
          ? t('qrzLookup.photoSmaller', { defaultValue: 'Shrink photo' })
          : t('qrzLookup.photoLarger', { defaultValue: 'Enlarge photo' })
      }
      style={{
        display: 'block',
        padding: 0,
        background: 'none',
        border: 'none',
        cursor: largePhoto ? 'zoom-out' : 'zoom-in',
        flexShrink: 0,
        alignSelf: 'flex-start',
        width: largePhoto ? '100%' : '92px',
        marginBottom: largePhoto ? '6px' : 0,
      }}
    >
      <img
        src={photo}
        alt={t('qrzLookup.photoAlt', { defaultValue: 'QRZ photo for {{call}}', call: query })}
        referrerPolicy="no-referrer"
        onError={() => setBrokenPhoto(photo)}
        style={{
          display: 'block',
          width: '100%',
          height: largePhoto ? 'auto' : '92px',
          objectFit: 'cover',
          borderRadius: '4px',
          border: '1px solid var(--border-color)',
          boxSizing: 'border-box',
        }}
      />
    </button>
  );

  return (
    <div
      className="panel"
      style={{ padding: '8px', height: '100%', display: 'flex', flexDirection: 'column', color: 'var(--text-primary)' }}
    >
      <div style={{ marginBottom: '6px', fontSize: '11px', color: 'var(--accent-primary)', fontWeight: 700 }}>
        📇 {t('qrzLookup.title', { defaultValue: 'QRZ LOOKUP' })}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          commit(input);
        }}
        style={{ display: 'flex', gap: '4px', marginBottom: '6px' }}
      >
        <input
          style={{
            ...inputStyle,
            fontSize: '12px',
            textTransform: 'uppercase',
            borderColor: invalid ? 'var(--accent-red)' : 'var(--border-color)',
          }}
          value={input}
          maxLength={16}
          onChange={(e) => {
            setInput(e.target.value.toUpperCase());
            setInvalid(false);
          }}
          spellCheck={false}
          autoCapitalize="characters"
          autoCorrect="off"
          placeholder={t('callsignSearch.placeholder', { defaultValue: 'Callsign…' })}
          aria-label={t('callsignSearch.inputAriaLabel', { defaultValue: 'Callsign to look up' })}
          aria-invalid={invalid}
        />
        <button
          type="submit"
          title={t('callsignSearch.searchBtn', { defaultValue: 'Search' })}
          aria-label={t('callsignSearch.searchBtn', { defaultValue: 'Search' })}
          style={{ ...smallBtnStyle(false), color: 'var(--accent-cyan)' }}
        >
          🔎
        </button>
      </form>

      <div style={{ flex: 1, overflowY: 'auto', fontSize: '11px', fontFamily: 'var(--font-mono)', lineHeight: 1.45 }}>
        {invalid && (
          <div role="alert" style={{ color: 'var(--accent-red)', fontSize: '10px', marginBottom: '4px' }}>
            {t('callsignSearch.invalid', { defaultValue: 'That does not look like a callsign' })}
          </div>
        )}

        {!query && !invalid && (
          <div style={{ color: 'var(--text-muted)', fontSize: '10px', marginBottom: '6px' }}>
            {t('qrzLookup.emptyHint', {
              defaultValue:
                'Enter a callsign for its QRZ record. Full details need a QRZ XML subscription, set up in Settings → Integrations.',
            })}
          </div>
        )}

        {query && (
          <>
            {largePhoto && photoButton}
            <div style={{ display: 'flex', gap: '8px', marginBottom: '6px' }}>
              <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <div style={{ color: 'var(--accent-amber)', fontWeight: 700, fontSize: '16px', lineHeight: 1.2 }}>
                  {query}
                </div>
                {station?.fullName && <div style={{ color: 'var(--text-primary)' }}>{station.fullName}</div>}
                {!logging && (
                  <div style={{ color: 'var(--text-secondary)' }}>
                    {station?.street && (
                      <button
                        type="button"
                        onClick={() => setShowStreet((v) => !v)}
                        aria-expanded={showStreet}
                        style={linkButtonStyle}
                      >
                        {showStreet ? station.street : t('qrzLookup.showStreet', { defaultValue: 'Show street' })}
                      </button>
                    )}
                    {station?.cityLine && <div>{station.cityLine}</div>}
                    {station?.regionLine && <div>{station.regionLine}</div>}
                  </div>
                )}
                {station?.grid && <div style={{ color: 'var(--accent-cyan)' }}>{station.grid}</div>}
              </div>
              {!largePhoto && photoButton}
            </div>

            {loading && (
              <div role="status" style={{ color: 'var(--text-secondary)', marginBottom: '4px' }}>
                {t('callsignSearch.loading', { defaultValue: 'Looking up {{call}}…', call: query })}
              </div>
            )}
            {!loading && !station && (
              <div role="alert" style={{ color: 'var(--accent-amber)', fontSize: '10px', marginBottom: '4px' }}>
                {t('qrzLookup.failed', { defaultValue: 'Lookup failed.' })}
                {error ? ` (${error})` : ''}{' '}
                <button type="button" onClick={refetch} style={linkButtonStyle}>
                  {t('qrzLookup.retry', { defaultValue: 'Try again' })}
                </button>
              </div>
            )}
            {!loading && station && !station.fromQrz && (
              <div style={{ color: 'var(--accent-amber)', fontSize: '10px', marginBottom: '4px' }}>
                {t('qrzLookup.noRecord', {
                  defaultValue: 'No QRZ record. Check the callsign, and your QRZ login in Settings → Integrations.',
                })}
              </div>
            )}

            {station && !logging && (
              <>
                {fromDe && (
                  <Row label={t('callsignSearch.fromDe', { defaultValue: 'From DE' })}>
                    {/* ~: a district or country centre, not the station */}
                    {data.estimated || data.source === 'prefix' ? '~' : ''}
                    {formatDistance(fromDe.km, units)} @{' '}
                    {formatBearing(fromDe.bearing, deLocation?.lat, deLocation?.lon)}
                  </Row>
                )}
                {station.licenseClass && (
                  <Row label={t('qrzLookup.license', { defaultValue: 'License' })}>{station.licenseClass}</Row>
                )}
                {station.licenseExpires && (
                  <Row
                    label={
                      station.licenseExpired
                        ? t('qrzLookup.expired', { defaultValue: 'Expired' })
                        : t('qrzLookup.expires', { defaultValue: 'Expires' })
                    }
                  >
                    <span style={{ color: station.licenseExpired ? 'var(--accent-red)' : 'inherit' }}>
                      {station.licenseExpires}
                    </span>
                  </Row>
                )}
                {hasQslFlags && (
                  <Row label={t('qrzLookup.qsl', { defaultValue: 'QSL' })}>
                    <QslFlag name="LoTW" value={station.lotw} />
                    <QslFlag name="eQSL" value={station.eqsl} />
                    <QslFlag name={t('qrzLookup.paper', { defaultValue: 'Paper' })} value={station.paperQsl} />
                  </Row>
                )}
                {station.qslNote && (
                  <Row label={t('qrzLookup.qslVia', { defaultValue: 'QSL via' })}>{station.qslNote}</Row>
                )}
              </>
            )}

            <div
              style={{
                border: `1px solid ${history.count || workedElsewhere ? 'var(--accent-green)' : 'var(--border-color)'}`,
                borderRadius: '4px',
                padding: '4px 6px',
                margin: '6px 0',
              }}
            >
              {history.count > 0 ? (
                <>
                  <div style={{ color: 'var(--accent-green)' }}>
                    ✓ {t('qrzLookup.worked', { defaultValue: 'Worked, QSOs in log: {{n}}', n: history.count })}
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    {t('qrzLookup.last', { defaultValue: 'Last' })}:{' '}
                    {[[history.last.band, history.last.mode].filter(Boolean).join(' '), history.last.when]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </>
              ) : workedElsewhere ? (
                <div style={{ color: 'var(--accent-green)' }}>
                  ✓ {t('qrzLookup.workedElsewhere', { defaultValue: 'Worked, in your connected logger' })}
                </div>
              ) : (
                <div style={{ color: 'var(--text-secondary)' }}>
                  {t('qrzLookup.notWorked', { defaultValue: 'Not in your logbook' })}
                </div>
              )}
            </div>

            {justLogged && (
              <div role="status" style={{ color: 'var(--accent-green)', fontWeight: 700, marginBottom: '6px' }}>
                ✓ {t('logbook.popup.logged', { defaultValue: 'QSO with {{call}} logged', call: justLogged })}
              </div>
            )}

            {logging ? (
              <>
                <div style={{ color: rigReady ? 'var(--accent-green)' : 'var(--accent-amber)', marginBottom: '4px' }}>
                  {rigReady
                    ? t('qrzLookup.fromRig', { defaultValue: 'Frequency and mode from rig' })
                    : t('qrzLookup.noRig', { defaultValue: 'No rig: enter frequency and mode' })}
                </div>
                <QsoForm
                  key={query}
                  prefill={prefill}
                  myGrid={myGrid}
                  onSaved={handleSaved}
                  onCancel={() => setLogging(false)}
                  compact
                  lockCall
                />
              </>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setJustLogged('');
                    setLogging(true);
                  }}
                  disabled={loading}
                  style={{ ...smallBtnStyle(!loading), flex: '1 1 auto', padding: '4px 8px' }}
                >
                  {t('qrzLookup.logContact', { defaultValue: 'Log contact' })}
                </button>
                {position && onSetDX && (
                  <button
                    type="button"
                    onClick={() => onSetDX({ ...position, callsign: query })}
                    disabled={dxLocked}
                    title={
                      dxLocked
                        ? t('callsignSearch.setDxLocked', {
                            defaultValue: 'Unlock the DX position to set a new target',
                          })
                        : t('callsignSearch.setDxTooltip', { defaultValue: 'Set the DX target to this station' })
                    }
                    style={{ ...smallBtnStyle(!dxLocked, 'var(--accent-cyan)'), background: 'transparent' }}
                  >
                    {t('callsignSearch.setDx', { defaultValue: 'Set as DX' })}
                  </button>
                )}
                <a
                  href={`https://www.qrz.com/db/${encodeURIComponent(extractBaseCall(query))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    ...smallBtnStyle(true, 'var(--accent-cyan)'),
                    background: 'transparent',
                    textDecoration: 'none',
                    padding: '4px 8px',
                  }}
                >
                  QRZ ↗
                </a>
              </div>
            )}
          </>
        )}

        {!logging && recent.length > 0 && (
          <div style={{ marginTop: '8px' }}>
            <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginBottom: '3px' }}>
              {t('callsignSearch.recent', { defaultValue: 'RECENT' })}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
              {recent.map((call) => (
                <button
                  key={call}
                  type="button"
                  onClick={() => commit(call)}
                  style={{
                    background: 'var(--bg-tertiary)',
                    border: `1px solid ${call === query ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                    borderRadius: '3px',
                    color: call === query ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    fontSize: '9px',
                    fontFamily: 'var(--font-mono)',
                    padding: '1px 6px',
                  }}
                >
                  {call}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default QrzLookupPanel;
