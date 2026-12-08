import { useCallback, useEffect, useRef, useState } from 'react';
import type { FeedState, ProductionState } from '../../../shared/types';
import type { FeedSettings, SettingsResponse } from '../../../shared/settings';
import {
  RELAY_EXE_URL,
  probeUrl,
  runnerPackage,
  streamIdOf,
  vdoLinks,
  MIC_SUFFIX,
  type VdoLinks,
} from '../../../shared/vdoNinja';
import { relayCheck, vdoCheck, type Check, type ProbeState } from '../../../shared/runnerStatus';
import { apiRequest, pushToast, useNow } from '../api';
import { Icon, type IconName } from '../theme/Icon';
import { Avatar } from './Avatar';
import { Dialog } from './Dialog';
import { CopyLine } from './Settings';

type Kind = 'game' | 'mic' | 'relay';

const KIND_LABEL: Record<Kind, string> = { game: 'Bild + Spielton', mic: 'Mikrofon', relay: 'LiveSplit' };
const STATE_ICON: Record<Check['state'], IconName> = {
  ok: 'check_circle',
  bad: 'error',
  wait: 'hourglass_empty',
  off: 'remove',
};

interface Row {
  feed: FeedSettings;
  live: FeedState | undefined;
  links: VdoLinks | null;
  gameId: string | null;
  micId: string | null;
  relayCode: string | null;
}

const copy = (text: string, what: string) =>
  navigator.clipboard.writeText(text).then(
    () => pushToast('ok', `${what} kopiert`),
    () => pushToast('error', 'Kopieren nicht möglich – Text bitte markieren'),
  );

/**
 * Statusseite: Je Runner eine Ampel für Bild + Spielton, Mikrofon (beides VDO.Ninja) und das Split-Relay.
 * Rot anklicken → Link bzw. Code zum Weitergeben.
 */
export function StatusPage({
  production,
  offset,
  go,
}: {
  production: ProductionState;
  offset: number;
  go: (r: string) => void;
}) {
  const now = useNow(1000);
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [probes, setProbes] = useState<Record<string, ProbeState>>({});
  const [round, setRound] = useState(0);
  const [open, setOpen] = useState<{ feedId: string; kind: Kind } | null>(null);

  // Links und Relay-Codes kommen aus den Einstellungen; regelmäßig neu holen, falls dort etwas geändert wurde
  useEffect(() => {
    let alive = true;
    const load = () =>
      apiRequest<SettingsResponse>('/api/settings')
        .then((s) => alive && setSettings(s))
        .catch(() => undefined);
    void load();
    const t = setInterval(load, 20_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [production.id]);

  const onProbe = useCallback((viewId: string, connected: boolean | null) => {
    setProbes((prev) => {
      const p = prev[viewId];
      if (connected === null)
        return { ...prev, [viewId]: { connected: false, since: Date.now(), everConnected: false } };
      if (p && p.connected === connected) return prev;
      return {
        ...prev,
        [viewId]: { connected, since: Date.now(), everConnected: (p?.everConnected ?? false) || connected },
      };
    });
  }, []);

  const feeds = settings?.production?.id === production.id ? settings.production.feeds : null;
  const rows: Row[] = (feeds ?? []).map((feed) => {
    const gameId = feed.sourceKind === 'browser' ? streamIdOf(feed.sourceUrl) : null;
    const micBase = feed.micUrl ? streamIdOf(feed.micUrl) : null;
    return {
      feed,
      live: production.feeds.find((f) => f.id === feed.id),
      links: gameId ? vdoLinks(gameId, feed.label) : null,
      gameId,
      micId: micBase ? `${micBase}${MIC_SUFFIX}` : null,
      relayCode: settings?.relayCodes[feed.id] ?? null,
    };
  });

  const serverNow = now + offset;
  const checks = (r: Row): Record<Kind, Check> => ({
    game: vdoCheck(!!r.gameId, r.gameId ? probes[r.gameId] : undefined, now),
    mic: vdoCheck(!!r.micId, r.micId ? probes[r.micId] : undefined, now),
    relay: relayCheck(r.live?.relay ?? null, serverNow, !!r.relayCode),
  });
  const complete = rows.filter((r) => Object.values(checks(r)).every((c) => c.state === 'ok')).length;
  const problems = rows.reduce((n, r) => n + Object.values(checks(r)).filter((c) => c.state === 'bad').length, 0);

  const current = open ? rows.find((r) => r.feed.id === open.feedId) : undefined;

  return (
    <main className="status-page">
      <header className="status-head">
        <div>
          <h2>Verbindungen der Runner</h2>
          <p className="muted">
            {feeds === null
              ? 'Lade …'
              : `${complete} von ${rows.length} vollständig verbunden${problems ? ` · ${problems} rot` : ''}`}
            {' · '}Rot oder grau anklicken für den Link zum Weitergeben.
          </p>
        </div>
        <button
          className="btn tonal small"
          onClick={() => {
            setProbes({});
            setRound((n) => n + 1);
          }}
          title="VDO.Ninja-Verbindungen neu aufbauen"
        >
          <Icon name="refresh" size={18} /> Neu prüfen
        </button>
      </header>

      <div className="status-grid">
        {rows.map((r) => {
          const c = checks(r);
          const allOk = Object.values(c).every((x) => x.state === 'ok');
          return (
            <section key={r.feed.id} className={`runner-status ${allOk ? 'complete' : ''}`}>
              <div className="runner-status-head">
                <Avatar src={r.live?.avatar} className="status-avatar" />
                <strong>{r.feed.label}</strong>
                {allOk && <Icon name="check_circle" size={20} className="status-all-ok" />}
              </div>
              <div className="runner-status-checks">
                {(Object.keys(KIND_LABEL) as Kind[]).map((kind) => (
                  <button
                    key={kind}
                    className={`status-light ${c[kind].state}`}
                    onClick={() => setOpen({ feedId: r.feed.id, kind })}
                    title={`${KIND_LABEL[kind]}: ${c[kind].text} – klicken für den Link`}
                  >
                    <Icon name={STATE_ICON[c[kind].state]} size={22} filled />
                    <span className="status-light-label">{KIND_LABEL[kind]}</span>
                    <span className="status-light-text">{c[kind].text}</span>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
        {feeds !== null && rows.length === 0 && <p className="muted">Noch keine Runner angelegt.</p>}
      </div>

      {/* Unsichtbare Prüf-Verbindungen: holen weder Bild noch Ton */}
      <div className="vdo-probes" aria-hidden>
        {rows.flatMap((r) =>
          [r.gameId, r.micId]
            .filter((id): id is string => !!id)
            .map((id) => <VdoProbe key={`${id}-${round}`} viewId={id} onChange={onProbe} />),
        )}
      </div>

      {current && open && (
        <StatusDialog
          row={current}
          kind={open.kind}
          check={checks(current)[open.kind]}
          relayUrl={settings?.app.relayUrl ?? ''}
          onClose={() => setOpen(null)}
          go={go}
        />
      )}
    </main>
  );
}

/** Ein unsichtbarer VDO.Ninja-Empfänger, der über die IFRAME-API meldet, ob der Stream ankommt. */
function VdoProbe({ viewId, onChange }: { viewId: string; onChange: (id: string, c: boolean | null) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    onChange(viewId, null);
    let connected = false;
    const set = (c: boolean) => {
      connected = c;
      onChange(viewId, c);
    };
    const onMessage = (e: MessageEvent) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      const d = e.data as Record<string, unknown> | null;
      if (!d || typeof d !== 'object') return;
      if (d.action === 'view-connection') set(!!d.value);
      else if (d.action === 'new-view-connection') set(true);
      else if (d.action === 'end-view-connection') set(false);
      else if ('stats' in d && !connected && d.stats && typeof d.stats === 'object') {
        // Antwort auf getStats: Statistik für den Stream heißt, die Verbindung steht
        if (Object.keys(d.stats as object).length > 0) set(true);
      }
    };
    window.addEventListener('message', onMessage);
    const poll = setInterval(() => {
      ref.current?.contentWindow?.postMessage({ getStats: true, streamID: viewId }, '*');
    }, 5000);
    return () => {
      window.removeEventListener('message', onMessage);
      clearInterval(poll);
    };
  }, [viewId, onChange]);
  return <iframe ref={ref} className="vdo-probe" src={probeUrl(viewId)} title={`Prüfung ${viewId}`} tabIndex={-1} />;
}

function StatusDialog({
  row,
  kind,
  check,
  relayUrl,
  onClose,
  go,
}: {
  row: Row;
  kind: Kind;
  check: Check;
  relayUrl: string;
  onClose: () => void;
  go: (r: string) => void;
}) {
  const name = row.feed.label;
  const headline = `${name} · ${KIND_LABEL[kind]}`;
  const toSettings = (tab: string) => ({
    confirmLabel: 'Zu den Einstellungen',
    onConfirm: () => go(`einstellungen/${tab}`),
  });
  const all = (
    <button
      className="btn ghost small"
      onClick={() => copy(runnerPackage(name, row.links, row.relayCode), `Alles für ${name}`)}
    >
      <Icon name="content_copy" size={18} /> Alles für {name} kopieren
    </button>
  );
  const status = (
    <p className={`status-dialog-state ${check.state}`}>
      <Icon name={STATE_ICON[check.state]} size={18} filled /> {check.text}
    </p>
  );

  if (kind === 'game' || kind === 'mic') {
    const link = row.links ? (kind === 'game' ? row.links.gamePush : row.links.micPush) : null;
    if (!link) {
      return (
        <Dialog open headline={headline} cancelLabel="Schließen" onClose={onClose} {...toSettings('runner')}>
          {status}
          <p>
            Für {name} sind noch keine VDO.Ninja-Links angelegt. In Einstellungen → Runner auf „VDO.Ninja-Links
            erzeugen“ klicken und speichern.
          </p>
        </Dialog>
      );
    }
    return (
      <Dialog
        open
        headline={headline}
        cancelLabel="Schließen"
        confirmLabel="Link kopieren"
        onConfirm={() => void copy(link, `Link für ${name}`)}
        onClose={onClose}
      >
        {status}
        <p>
          {check.state === 'ok'
            ? `${name} sendet, die Regie empfängt.`
            : kind === 'game'
              ? `${name} muss diesen Link im Browser öffnen, als Kamera „OBS Virtual Camera“ und als Mikrofon das virtuelle Audiokabel (Spielton) wählen und auf „Start“ klicken.`
              : `${name} muss diesen Link im Browser öffnen, sein Mikrofon wählen und auf „Start“ klicken.`}
        </p>
        <CopyLine label={kind === 'game' ? '1 · Bild + Spielton senden' : '2 · Mikrofon senden'} value={link} />
        {all}
      </Dialog>
    );
  }

  // Split-Relay
  if (!row.relayCode) {
    return (
      <Dialog open headline={headline} cancelLabel="Schließen" onClose={onClose} {...toSettings('produktion')}>
        {status}
        <p>
          {relayUrl
            ? 'Der Relay-Code erscheint, sobald der Runner gespeichert ist.'
            : 'Für die Relay-Codes in Einstellungen → Produktion die öffentliche Relay-Adresse eintragen (z. B. von Tailscale Funnel).'}
        </p>
      </Dialog>
    );
  }
  const hint =
    check.state === 'ok'
      ? `Das Split-Relay von ${name} meldet sich regelmäßig, LiveSplit ist verbunden.`
      : check.text === 'LiveSplit fehlt'
        ? `Das Split-Relay läuft, findet aber LiveSplit nicht. In LiveSplit: Rechtsklick → Control → Start TCP Server.`
        : check.text === 'noch nie gemeldet'
          ? `${name} muss das Split-Relay herunterladen, starten und einmal den Code einfügen.`
          : `Das Split-Relay meldet sich nicht mehr – Fenster geschlossen oder PC offline? Neu starten, der Code ist gespeichert.`;
  return (
    <Dialog
      open
      headline={headline}
      cancelLabel="Schließen"
      confirmLabel="Code kopieren"
      onConfirm={() => void copy(row.relayCode!, `Relay-Code für ${name}`)}
      onClose={onClose}
    >
      {status}
      <p>{hint}</p>
      <CopyLine label="3 · Relay-Code (ins Split-Relay einfügen)" value={row.relayCode} />
      <CopyLine label="Split-Relay für Windows herunterladen" value={RELAY_EXE_URL} />
      {all}
    </Dialog>
  );
}
