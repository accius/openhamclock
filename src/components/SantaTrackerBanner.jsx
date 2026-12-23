/**
 * SantaTrackerBanner — date-gated Christmas Eve strip on every layout.
 *
 * Shown while santa.js reports the sleigh visible (24–25 December UTC, or a
 * ?santa= simulation). Follow pans the globe or flat map to Santa; Dismiss
 * hides the strip for the rest of that UTC year and leaves a small restore
 * chip. Saved layouts are never rewritten.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatPresents, getSantaState, resolveSantaClock } from '../utils/santa.js';
import { requestMapFocus } from '../utils/mapFocus.js';
import { dismissSantaBanner, isSantaBannerDismissed, restoreSantaBanner } from '../utils/santaProminence.js';

const TICK_MS = 15_000;

function santaStatusText(st, t) {
  const presents = formatPresents(st.delivered);
  const vars = { stop: st.lastStop, next: st.nextStop, presents };
  const byPhase = {
    pre: t('santa.pre', {
      ...vars,
      defaultValue: 'Santa is loading the sleigh at the North Pole — first stop {{next}}',
    }),
    flight: t('santa.flight', {
      ...vars,
      defaultValue: 'Santa is over {{stop}} · next stop {{next}} · {{presents}} presents delivered',
    }),
    home: t('santa.home', {
      ...vars,
      defaultValue: 'Santa is heading home to the North Pole · {{presents}} presents delivered',
    }),
    post: t('santa.post', {
      ...vars,
      defaultValue: 'Santa is back at the North Pole · {{presents}} presents delivered · Merry Christmas!',
    }),
  };
  return byPhase[st.phase] || '';
}

export default function SantaTrackerBanner() {
  const { t } = useTranslation();
  const [, setTick] = useState(0);
  const [dismissed, setDismissed] = useState(() => isSantaBannerDismissed(resolveSantaClock().nowMs));

  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => clearInterval(id);
  }, []);

  const clock = resolveSantaClock();
  const st = getSantaState(clock.nowMs);

  useEffect(() => {
    const root = document.documentElement;
    if (!st.visible) {
      root.style.removeProperty('--santa-banner-h');
      return undefined;
    }
    root.style.setProperty('--santa-banner-h', dismissed ? '0px' : '36px');
    return () => root.style.removeProperty('--santa-banner-h');
  }, [st.visible, dismissed]);

  if (!st.visible) return null;

  const follow = () => {
    requestMapFocus({ lat: st.lat, lon: st.lon, force: true, zoom: 4 });
  };

  if (dismissed) {
    return (
      <button
        type="button"
        onClick={() => {
          restoreSantaBanner();
          setDismissed(false);
          follow();
        }}
        title={t('santa.restore', { defaultValue: 'Show Santa tracker' })}
        aria-label={t('santa.restore', { defaultValue: 'Show Santa tracker' })}
        style={{
          position: 'fixed',
          top: '8px',
          right: '8px',
          zIndex: 12000,
          border: '1px solid var(--border-color)',
          background: 'var(--bg-panel)',
          color: 'var(--text-primary)',
          borderRadius: '999px',
          padding: '4px 10px',
          cursor: 'pointer',
          fontSize: '16px',
          lineHeight: 1,
        }}
      >
        🎅
      </button>
    );
  }

  const text = santaStatusText(st, t);
  const simulated = clock.simulated ? ` (${t('santa.simulated', { defaultValue: 'simulated' })})` : '';

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 12000,
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '6px 10px',
        background: 'var(--bg-panel)',
        borderBottom: '1px solid var(--border-color)',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-mono)',
        fontSize: '12px',
        boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
      }}
    >
      <span aria-hidden="true" style={{ fontSize: '18px', lineHeight: 1 }}>
        🎅
      </span>
      <strong style={{ flexShrink: 0 }}>{t('santa.title', { defaultValue: 'Santa tracker' })}</strong>
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {text}
        {simulated}
      </span>
      <button
        type="button"
        onClick={follow}
        style={{
          flexShrink: 0,
          border: '1px solid var(--accent-cyan)',
          background: 'transparent',
          color: 'var(--accent-cyan)',
          borderRadius: '4px',
          padding: '3px 8px',
          cursor: 'pointer',
          font: 'inherit',
        }}
      >
        {t('santa.follow', { defaultValue: 'Follow on map' })}
      </button>
      <button
        type="button"
        onClick={() => {
          dismissSantaBanner(clock.nowMs);
          setDismissed(true);
        }}
        aria-label={t('santa.dismissAria', { defaultValue: 'Dismiss Santa tracker' })}
        style={{
          flexShrink: 0,
          border: '1px solid var(--border-color)',
          background: 'transparent',
          color: 'var(--text-secondary)',
          borderRadius: '4px',
          padding: '3px 8px',
          cursor: 'pointer',
          font: 'inherit',
        }}
      >
        {t('santa.dismiss', { defaultValue: 'Dismiss' })}
      </button>
    </div>
  );
}
