import type { AppState } from '../../../shared/types';
import { useState } from 'react';
import { send, useNow } from '../api';
import { formatUi } from '../formats';
import { Icon, type IconName } from '../theme/Icon';
import { NEXT_THEME, THEME_LABEL, setTheme, useTheme } from '../theme/theme';
import { Dialog } from './Dialog';

export type Page = 'regie' | 'status' | 'produktionen' | 'einstellungen';

// ------------------------------------------------------------------ Navigationsleiste (Navigation Rail)

const DESTINATIONS: Array<{ id: Page; label: string; icon: IconName; route: string }> = [
  { id: 'regie', label: 'Regie', icon: 'live_tv', route: 'regie' },
  { id: 'status', label: 'Status', icon: 'check_circle', route: 'status' },
  { id: 'produktionen', label: 'Produktionen', icon: 'video_library', route: 'produktionen' },
  { id: 'einstellungen', label: 'Einstellungen', icon: 'settings', route: 'einstellungen' },
];

const THEME_ICON = { dark: 'dark_mode', light: 'light_mode', system: 'brightness_auto' } as const;

export function NavRail({ page, go, hasProduction }: { page: Page; go: (r: string) => void; hasProduction: boolean }) {
  const theme = useTheme();
  return (
    <nav className="nav-rail" aria-label="Bereiche">
      <div className="nav-rail-brand" title="ueBroadcast">
        <div className="brand-mark" />
      </div>
      <div className="nav-rail-items">
        {DESTINATIONS.map((d) => {
          const active = page === d.id;
          const disabled = (d.id === 'regie' || d.id === 'status') && !hasProduction;
          return (
            <button
              key={d.id}
              className={`nav-item ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined}
              disabled={disabled}
              onClick={() => go(d.route)}
            >
              <span className="nav-indicator">
                <Icon name={d.icon} filled={active} />
              </span>
              <span className="nav-label">{d.label}</span>
            </button>
          );
        })}
      </div>
      <button
        className="icon-btn nav-theme"
        onClick={() => setTheme(NEXT_THEME[theme])}
        title={`Farbschema: ${THEME_LABEL[theme]} – klicken für ${THEME_LABEL[NEXT_THEME[theme]]}`}
        aria-label={`Farbschema: ${THEME_LABEL[theme]}`}
      >
        <Icon name={THEME_ICON[theme]} />
      </button>
    </nav>
  );
}

// ------------------------------------------------------------------ Kopfleiste (Small Top App Bar)

interface Props {
  state: AppState;
  connected: boolean;
  page: Page;
  go: (r: string) => void;
  offset: number;
}

const PAGE_TITLE: Record<Page, string> = {
  regie: 'Regie',
  status: 'Status der Runner',
  produktionen: 'Produktionen',
  einstellungen: 'Einstellungen',
};

export function TopBar({ state, connected, page, go, offset }: Props) {
  const now = useNow(1000);
  const prod = state.production;
  const obs = state.obs;

  let obsLabel: string;
  let obsTone: 'neutral' | 'good' | 'bad' | 'warn';
  let obsIcon: IconName = 'videocam';
  if (obs.mode === 'simulation') {
    obsLabel = 'OBS: Simulation';
    obsTone = 'neutral';
  } else if (!obs.connected) {
    obsLabel = 'OBS getrennt';
    obsTone = 'bad';
    obsIcon = 'videocam_off';
  } else if (!obs.setupDone) {
    obsLabel = 'OBS nicht eingerichtet';
    obsTone = 'warn';
  } else {
    obsLabel = obs.studioMode ? 'OBS · Studio' : 'OBS';
    obsTone = 'good';
  }

  return (
    <header className="top-app-bar">
      <div className="top-app-bar-title">
        {prod && page === 'regie' ? (
          <>
            <h1>{prod.name}</h1>
            <span className="top-app-bar-sub">{prod.formatName}</span>
          </>
        ) : (
          <h1>{PAGE_TITLE[page]}</h1>
        )}
      </div>
      <div className="top-app-bar-actions">
        {prod && <SimulationSwitch on={prod.simulation} />}
        {prod && formatUi(prod.format).radar && (
          <button
            className={`chip filter ${prod.autopilot ? 'selected' : ''}`}
            aria-pressed={prod.autopilot}
            title="Autopilot schneidet selbstständig nach dem Highlight-Radar"
            onClick={() => send('autopilot', { enabled: !prod.autopilot })}
          >
            <Icon name={prod.autopilot ? 'check' : 'smart_toy'} size={18} />
            Autopilot
          </button>
        )}
        <button
          className={`chip status ${obsTone}`}
          title={obs.error ?? (obs.url ? `${obs.url} – OBS-Einstellungen öffnen` : 'OBS-Einstellungen öffnen')}
          onClick={() => go('einstellungen/obs')}
        >
          <Icon name={obsIcon} size={18} />
          {obsLabel}
        </button>
        {obs.mode === 'obs' && obs.connected && !obs.setupDone && (
          <button className="btn tonal small" onClick={() => send('obs.setup')}>
            OBS einrichten
          </button>
        )}
        <span className={`chip status ${connected ? 'good' : 'bad'}`} title="Verbindung zum ueBroadcast-Server">
          <Icon name={connected ? 'dns' : 'cloud_off'} size={18} />
          {connected ? 'Server' : 'Offline'}
        </span>
        <span className="clock" aria-label="Uhrzeit">
          {new Date(now + offset).toLocaleTimeString('de-DE', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })}
        </span>
      </div>
    </header>
  );
}

/** Schalter für den Simulationsmodus – mit Rückfrage-Dialog, damit niemand während der Sendung versehentlich umschaltet. */
function SimulationSwitch({ on }: { on: boolean }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button
        className={`switch-chip ${on ? 'sim' : 'live'}`}
        role="switch"
        aria-checked={on}
        onClick={() => setAsking(true)}
        title={
          on
            ? 'Simulation läuft: Runs und Signale sind erfunden. Klicken zum Ausschalten.'
            : 'Echtbetrieb. Klicken, um zum Proben die Simulation einzuschalten.'
        }
      >
        <span className="m3-switch" aria-hidden="true">
          <span className="m3-switch-handle">{on && <Icon name="check" size={16} />}</span>
        </span>
        {on ? 'Simulation' : 'Live-Betrieb'}
      </button>
      <Dialog
        open={asking}
        icon="science"
        headline={on ? 'Simulation beenden?' : 'Simulation starten?'}
        confirmLabel={on ? 'Echtbetrieb' : 'Simulieren'}
        tone={on ? 'primary' : 'danger'}
        onConfirm={() => send('simulation.set', { enabled: !on })}
        onClose={() => setAsking(false)}
      >
        {on
          ? 'Die Regie arbeitet danach mit den echten Runner-Signalen und Split-Daten.'
          : 'Runs, Zeiten und Signale werden dann erfunden – nur zum Proben, nicht während einer Sendung.'}
      </Dialog>
    </>
  );
}
