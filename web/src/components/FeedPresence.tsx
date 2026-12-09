import { useCallback, useEffect, useRef } from 'react';
import type { ProductionState } from '../../../shared/types';
import { streamIdOf } from '../../../shared/vdoNinja';
import { VDO_GRACE_MS } from '../../../shared/runnerStatus';
import { VdoProbe } from './VdoProbe';

/** So oft wird der Stand erneut gemeldet (der Server vergisst ihn nach 60 s ohne Meldung) */
const REPORT_MS = 20_000;

/**
 * Prüft im Hintergrund, ob von den Browser-Links der Runner (VDO.Ninja) Bild ankommt, und meldet es dem Server.
 * Daraus wird in Tabellen und Kacheln „offline“ (rot) statt „wartet“, solange kein Bild da ist.
 * Die Prüf-Verbindungen holen weder Bild noch Ton.
 */
export function FeedPresence({ production }: { production: ProductionState }) {
  const views = production.simulation
    ? []
    : production.feeds
        .filter((f) => f.sourceKind === 'browser' && f.previewUrl)
        .map((f) => ({ feedId: f.id, viewId: streamIdOf(f.previewUrl!) }))
        .filter((v): v is { feedId: string; viewId: string } => !!v.viewId);

  // je Stream: verbunden?, seit wann dieser Stand gilt, zuletzt gemeldeter Wert
  const state = useRef(new Map<string, { connected: boolean; since: number; reported: boolean | null; at: number }>());
  const feedOf = useRef(new Map<string, string>());
  feedOf.current = new Map(views.map((v) => [v.viewId, v.feedId]));

  const report = useCallback((viewId: string, force = false) => {
    const s = state.current.get(viewId);
    const feedId = feedOf.current.get(viewId);
    if (!s || !feedId) return;
    const now = Date.now();
    // Verbunden sofort melden; „kein Bild“ erst nach der Schonfrist (kurze Aussetzer zählen nicht)
    const verdict = s.connected ? true : now - s.since >= VDO_GRACE_MS ? false : null;
    if (verdict === null) return;
    if (!force && verdict === s.reported && now - s.at < REPORT_MS) return;
    s.reported = verdict;
    s.at = now;
    // Leise über HTTP: ein Aussetzer soll keine Fehlermeldung in der Regie auslösen
    void fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'feed.presence', payload: { feedId, connected: verdict } }),
    }).catch(() => undefined);
  }, []);

  const onChange = useCallback(
    (viewId: string, connected: boolean | null) => {
      const prev = state.current.get(viewId);
      const c = !!connected;
      if (connected === null || !prev || prev.connected !== c) {
        state.current.set(viewId, {
          connected: c,
          since: Date.now(),
          reported: prev?.reported ?? null,
          at: prev?.at ?? 0,
        });
      }
      report(viewId);
    },
    [report],
  );

  useEffect(() => {
    const t = setInterval(() => {
      for (const viewId of state.current.keys()) report(viewId);
    }, 5000);
    return () => clearInterval(t);
  }, [report]);

  if (!views.length) return null;
  return (
    <div className="vdo-probes" aria-hidden>
      {views.map((v) => (
        <VdoProbe key={v.viewId} viewId={v.viewId} onChange={onChange} />
      ))}
    </div>
  );
}
