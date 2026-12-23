import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dismissInstall, promptInstall, subscribeInstall } from '../pwa/installPrompt.js';

export default function PwaInstallBanner() {
  const { t } = useTranslation();
  const [state, setState] = useState({ available: false });

  useEffect(() => subscribeInstall(setState), []);

  if (!state.available) return null;

  return (
    <div
      role="dialog"
      aria-label={t('pwa.install.title', { defaultValue: 'Install OpenHamClock' })}
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
        transform: 'translateX(-50%)',
        zIndex: 1200,
        display: 'flex',
        gap: 8,
        alignItems: 'center',
        padding: '10px 12px',
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-color)',
        borderRadius: 8,
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-mono)',
        fontSize: 12,
        boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
        maxWidth: 'min(420px, calc(100vw - 24px))',
      }}
    >
      <span style={{ flex: 1 }}>
        {t('pwa.install.body', {
          defaultValue: 'Install OpenHamClock for offline use and a full-screen shack display.',
        })}
      </span>
      <button
        type="button"
        onClick={() => promptInstall()}
        style={{
          minHeight: 44,
          minWidth: 44,
          padding: '0 12px',
          borderRadius: 6,
          border: '1px solid var(--accent-cyan)',
          background: 'var(--accent-cyan)',
          color: 'var(--bg-primary)',
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        {t('pwa.install.action', { defaultValue: 'Install' })}
      </button>
      <button
        type="button"
        onClick={() => dismissInstall()}
        aria-label={t('pwa.install.dismiss', { defaultValue: 'Dismiss' })}
        style={{
          minHeight: 44,
          minWidth: 44,
          borderRadius: 6,
          border: '1px solid var(--border-color)',
          background: 'var(--bg-tertiary)',
          color: 'var(--text-secondary)',
          cursor: 'pointer',
        }}
      >
        ×
      </button>
    </div>
  );
}
