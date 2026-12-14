/**
 * Public-service event panel (#1249).
 *
 * Import a GPX or KML course, name the aid stations, map callsigns to
 * tactical names, and choose snap-to-route. Off until the operator enables
 * it. The same component is the dockable / sidebar panel and the overlay
 * opened from Classic and EmComm.
 */
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MAX_FILE_CHARS,
  clearCourse,
  formatOffset,
  formatProgress,
  importCourseText,
  normalizeEventCall,
  normalizeTacticalName,
  presentAprsStations,
  savePublicService,
  setPublicServiceEnabled,
  snapToCourse,
} from '../utils/publicServiceEvent.js';
import { usePublicServiceEvent } from '../hooks/usePublicServiceEvent.js';

const row = { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' };
const labelStyle = { fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' };
const field = {
  background: 'var(--bg-tertiary)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border-color)',
  borderRadius: '4px',
  padding: '4px 6px',
  fontSize: '12px',
  fontFamily: 'var(--font-mono)',
};
const buttonStyle = {
  background: 'var(--bg-tertiary)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border-color)',
  borderRadius: '4px',
  padding: '4px 8px',
  fontSize: '12px',
  cursor: 'pointer',
};
const section = { marginTop: '10px', paddingTop: '8px', borderTop: '1px solid var(--border-color)' };

function readFileText(file) {
  if (typeof file?.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read'));
    reader.readAsText(file);
  });
}

function lengthText(meters, units) {
  return formatProgress(meters, null, units);
}

export default function PublicServicePanel({ stations = null, units = 'imperial', onClose = null }) {
  const { t } = useTranslation();
  const state = usePublicServiceEvent();
  const fileRef = useRef(null);
  const [error, setError] = useState('');
  const [call, setCall] = useState('');
  const [tactical, setTactical] = useState('');
  const [cpName, setCpName] = useState('');
  const [cpLat, setCpLat] = useState('');
  const [cpLon, setCpLon] = useState('');
  const imperial = units !== 'metric';

  const onCourse = useMemo(() => {
    if (!state.enabled || !Array.isArray(stations)) return [];
    return presentAprsStations(stations, state).filter((s) => s.courseSnap || s.tacticalName);
  }, [stations, state]);

  const errText = (code) =>
    t(`publicService.error.${code}`, {
      defaultValue:
        {
          'too-large': 'That file is over 5 MB.',
          'not-course': 'That file is not a GPX or KML course.',
          'no-route': 'No route line or named stations in that file.',
          empty: 'That file is empty.',
          'bad-call': 'Enter a callsign, with an SSID if the tracker uses one.',
          'bad-checkpoint': 'A checkpoint needs a name, latitude, and longitude.',
        }[code] || 'Could not use that.',
    });

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE_CHARS) {
      setError('too-large');
      return;
    }
    try {
      const text = await readFileText(file);
      importCourseText(text, file.name);
      setError('');
    } catch (err) {
      setError(err?.code || 'not-course');
    }
  };

  const addRoster = (e) => {
    e.preventDefault();
    const nextCall = normalizeEventCall(call);
    if (!nextCall) {
      setError('bad-call');
      return;
    }
    const name = normalizeTacticalName(tactical);
    const roster = state.roster.filter((r) => r.call !== nextCall);
    roster.push({ call: nextCall, name });
    savePublicService({ roster });
    setCall('');
    setTactical('');
    setError('');
  };

  const addCheckpoint = (e) => {
    e.preventDefault();
    const name = normalizeTacticalName(cpName);
    const lat = Number(cpLat);
    const lon = Number(cpLon);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      setError('bad-checkpoint');
      return;
    }
    if (!state.course) {
      setError('no-route');
      return;
    }
    const attached = snapToCourse(lat, lon, state.course, 5000);
    const checkpoints = [
      ...state.course.checkpoints,
      {
        id: `cp-${Date.now().toString(36)}`,
        name,
        lat,
        lon,
        distM: attached ? Math.round(attached.distM) : null,
      },
    ];
    savePublicService({ course: { ...state.course, checkpoints } });
    setCpName('');
    setCpLat('');
    setCpLon('');
    setError('');
  };

  const thresholdShown = imperial ? Math.round(state.snapThresholdM * 3.28084) : state.snapThresholdM;
  const course = state.course;

  return (
    <div className="panel" style={{ padding: '10px 12px', overflow: 'auto', height: '100%', boxSizing: 'border-box' }}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--accent-amber)' }}>
          {t('publicService.title', { defaultValue: 'Public service' })}
        </div>
        <div style={row}>
          <button
            type="button"
            aria-pressed={state.enabled}
            onClick={() => setPublicServiceEnabled(!state.enabled)}
            style={{
              ...buttonStyle,
              color: state.enabled ? 'var(--accent-green)' : 'var(--text-secondary)',
              borderColor: state.enabled ? 'var(--accent-green)' : 'var(--border-color)',
            }}
          >
            {state.enabled
              ? t('publicService.enabled', { defaultValue: 'On' })
              : t('publicService.enable', { defaultValue: 'Off' })}
          </button>
          {onClose && (
            <button type="button" onClick={onClose} style={buttonStyle}>
              {t('publicService.close', { defaultValue: 'Close' })}
            </button>
          )}
        </div>
      </div>
      <p style={{ margin: '6px 0 0', fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
        {t('publicService.blurb', {
          defaultValue:
            'Course overlay for a race or other public-service event. Off until you turn it on. The file stays in this browser.',
        })}
      </p>

      <label style={{ ...labelStyle, marginTop: '8px' }}>
        {t('publicService.eventName', { defaultValue: 'Event name' })}
        <input
          value={state.eventName}
          onChange={(e) => savePublicService({ eventName: e.target.value })}
          style={{ ...field, display: 'block', width: '100%', marginTop: '2px', boxSizing: 'border-box' }}
        />
      </label>

      <div style={section}>
        <div style={row}>
          <button type="button" onClick={() => fileRef.current?.click()} style={buttonStyle}>
            {t('publicService.import', { defaultValue: 'Import GPX / KML' })}
          </button>
          {course && (
            <button type="button" onClick={() => clearCourse()} style={buttonStyle}>
              {t('publicService.clearCourse', { defaultValue: 'Clear course' })}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".gpx,.kml,.xml,application/gpx+xml,application/vnd.google-earth.kml+xml"
            onChange={onFile}
            style={{ display: 'none' }}
          />
        </div>
        {course ? (
          <div style={{ marginTop: '6px', fontSize: '12px', color: 'var(--text-primary)' }}>
            <div style={{ fontWeight: 700 }}>{course.name}</div>
            <div style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
              {t('publicService.courseSummary', {
                defaultValue: '{{distance}} · {{points}} points · {{checks}} stations',
                distance: lengthText(course.totalM, units),
                points: course.points.length,
                checks: course.checkpoints.length,
              })}
            </div>
          </div>
        ) : (
          <div style={{ marginTop: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
            {t('publicService.noCourse', {
              defaultValue:
                'No course yet. A GPX track or KML line becomes the route; named waypoints become stations.',
            })}
          </div>
        )}
      </div>

      <div style={section}>
        <label style={{ ...row, fontSize: '12px', color: 'var(--text-primary)' }}>
          <input
            type="checkbox"
            checked={state.snapEnabled}
            onChange={(e) => savePublicService({ snapEnabled: e.target.checked })}
          />
          {t('publicService.snap', { defaultValue: 'Snap APRS onto the course' })}
        </label>
        <div style={{ ...row, marginTop: '6px' }}>
          <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {t('publicService.threshold', { defaultValue: 'Within' })}{' '}
            <input
              type="number"
              min={imperial ? 50 : 15}
              max={imperial ? 1640 : 500}
              value={thresholdShown}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (!Number.isFinite(n)) return;
                savePublicService({ snapThresholdM: imperial ? n / 3.28084 : n });
              }}
              style={{ ...field, width: '72px' }}
            />{' '}
            {imperial
              ? t('publicService.thresholdUnitFt', { defaultValue: 'ft' })
              : t('publicService.thresholdUnitM', { defaultValue: 'm' })}
          </label>
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
          {t('publicService.snapHelp', {
            defaultValue: 'Default is 200 ft, so a tracker in the alley beside the course is drawn on the route.',
          })}
        </div>
      </div>

      <div style={section}>
        <label style={{ ...row, fontSize: '12px', color: 'var(--text-primary)' }}>
          <input
            type="checkbox"
            checked={state.rosterOnly}
            onChange={(e) => savePublicService({ rosterOnly: e.target.checked })}
          />
          {t('publicService.rosterOnly', { defaultValue: 'Map shows only these stations' })}
        </label>
        <form onSubmit={addRoster} style={{ ...row, marginTop: '6px' }}>
          <input
            value={call}
            onChange={(e) => setCall(e.target.value)}
            placeholder={t('publicService.callsign', { defaultValue: 'Callsign' })}
            aria-label={t('publicService.callsign', { defaultValue: 'Callsign' })}
            style={{ ...field, width: '96px' }}
          />
          <input
            value={tactical}
            onChange={(e) => setTactical(e.target.value)}
            placeholder={t('publicService.tactical', { defaultValue: 'Tactical name' })}
            aria-label={t('publicService.tactical', { defaultValue: 'Tactical name' })}
            style={{ ...field, width: '120px' }}
          />
          <button type="submit" style={buttonStyle}>
            {t('publicService.add', { defaultValue: 'Add' })}
          </button>
        </form>
        {state.roster.length === 0 ? (
          <div style={{ marginTop: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
            {t('publicService.rosterEmpty', {
              defaultValue: 'Add the stations working the event. A tactical name replaces the callsign on the map.',
            })}
          </div>
        ) : (
          <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0 }}>
            {state.roster.map((entry) => (
              <li
                key={entry.call}
                style={{ ...row, justifyContent: 'space-between', fontSize: '12px', padding: '2px 0' }}
              >
                <span>
                  <span style={{ color: 'var(--accent-cyan)', fontFamily: 'var(--font-mono)' }}>{entry.call}</span>
                  {entry.name ? <span style={{ color: 'var(--text-secondary)' }}> · {entry.name}</span> : null}
                </span>
                <button
                  type="button"
                  onClick={() => savePublicService({ roster: state.roster.filter((r) => r.call !== entry.call) })}
                  style={{ ...buttonStyle, padding: '1px 6px' }}
                >
                  {t('publicService.remove', { defaultValue: 'Remove' })}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div style={section}>
        <div
          style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}
        >
          {t('publicService.checkpoints', { defaultValue: 'Aid stations' })}
        </div>
        {course?.checkpoints?.length ? (
          <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0 }}>
            {course.checkpoints.map((cp) => (
              <li key={cp.id} style={{ ...row, justifyContent: 'space-between', fontSize: '12px', padding: '2px 0' }}>
                <span>
                  <span style={{ color: 'var(--accent-green)' }}>{cp.name}</span>
                  {cp.distM != null && (
                    <span style={{ color: 'var(--text-muted)' }}>
                      {' '}
                      · {formatProgress(cp.distM, course.totalM, units)}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    savePublicService({
                      course: { ...course, checkpoints: course.checkpoints.filter((c) => c.id !== cp.id) },
                    })
                  }
                  style={{ ...buttonStyle, padding: '1px 6px' }}
                >
                  {t('publicService.remove', { defaultValue: 'Remove' })}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div style={{ marginTop: '4px', fontSize: '11px', color: 'var(--text-muted)' }}>
            {t('publicService.checkpointHelp', {
              defaultValue: 'Named waypoints in the file show up here. You can add one by coordinates.',
            })}
          </div>
        )}
        <form onSubmit={addCheckpoint} style={{ ...row, marginTop: '6px' }}>
          <input
            value={cpName}
            onChange={(e) => setCpName(e.target.value)}
            placeholder={t('publicService.checkpointName', { defaultValue: 'Water 1' })}
            aria-label={t('publicService.checkpointName', { defaultValue: 'Station name' })}
            style={{ ...field, width: '100px' }}
          />
          <input
            value={cpLat}
            onChange={(e) => setCpLat(e.target.value)}
            placeholder={t('publicService.lat', { defaultValue: 'Lat' })}
            aria-label={t('publicService.lat', { defaultValue: 'Latitude' })}
            style={{ ...field, width: '72px' }}
          />
          <input
            value={cpLon}
            onChange={(e) => setCpLon(e.target.value)}
            placeholder={t('publicService.lon', { defaultValue: 'Lon' })}
            aria-label={t('publicService.lon', { defaultValue: 'Longitude' })}
            style={{ ...field, width: '72px' }}
          />
          <button type="submit" style={buttonStyle}>
            {t('publicService.addCheckpoint', { defaultValue: 'Add' })}
          </button>
        </form>
      </div>

      {Array.isArray(stations) && state.enabled && (
        <div style={section}>
          <div
            style={{
              fontSize: '11px',
              color: 'var(--text-muted)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            {t('publicService.onCourse', { defaultValue: 'On the course' })}
          </div>
          {onCourse.length === 0 ? (
            <div style={{ marginTop: '4px', fontSize: '11px', color: 'var(--text-muted)' }}>
              {t('publicService.noneOnCourse', {
                defaultValue: 'No participating station is close enough to the course right now.',
              })}
            </div>
          ) : (
            <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, maxHeight: '160px', overflow: 'auto' }}>
              {onCourse.slice(0, 40).map((s) => (
                <li key={s.ssid || s.call} style={{ fontSize: '12px', padding: '2px 0', color: 'var(--text-primary)' }}>
                  <span style={{ color: 'var(--accent-cyan)' }}>{s.tacticalName || s.ssid || s.call}</span>
                  {s.tacticalName ? <span style={{ color: 'var(--text-muted)' }}> {s.ssid || s.call}</span> : null}
                  {s.courseSnap ? (
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {' '}
                      · {formatProgress(s.courseSnap.distM, s.courseSnap.totalM, units)}
                      {' · '}
                      {t('publicService.gpsOff', {
                        defaultValue: 'GPS {{off}} off',
                        off: formatOffset(s.courseSnap.offRouteM, units),
                      })}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <div role="alert" style={{ marginTop: '8px', fontSize: '12px', color: 'var(--accent-red)' }}>
          {errText(error)}
        </div>
      )}
    </div>
  );
}

export function PublicServiceOverlay({ onClose, stations, units }) {
  const { t } = useTranslation();
  return (
    <div
      role="dialog"
      aria-label={t('publicService.title', { defaultValue: 'Public service' })}
      style={{
        position: 'fixed',
        top: '52px',
        right: '12px',
        bottom: '12px',
        width: 'min(420px, calc(100vw - 24px))',
        zIndex: 80,
        overflow: 'auto',
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-color)',
        borderRadius: '8px',
      }}
    >
      <PublicServicePanel stations={stations} units={units} onClose={onClose} />
    </div>
  );
}
