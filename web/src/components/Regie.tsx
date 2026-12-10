import { useEffect, useMemo, useState } from 'react';
import type { AppState, ProductionState } from '../../../shared/types';
import { send, useNow } from '../api';
import { Monitor } from './Monitor';
import { CommentaryBar } from './Commentary';
import { Multiview } from './Multiview';
import { Alerts, Radar } from './Radar';
import { ToolsPanel } from './ToolsPanel';
import { formatUi } from '../formats';
import { withAvatars } from '../formats/board';
import { Icon } from '../theme/Icon';

const LIVE_MONITORS_KEY = 'ueb.liveMonitors';

type LiveMonitors = { preview: boolean; program: boolean; tiles: boolean };

/**
 * Standard: Live-Bild im Programm und in den Runner-Kacheln an, in der Vorschau aus (jede Ansicht kostet die
 * Runner Upload und die Regie Download).
 */
function loadLiveMonitors(): LiveMonitors {
  try {
    const raw = localStorage.getItem(LIVE_MONITORS_KEY);
    if (raw) {
      const v = JSON.parse(raw) as { preview?: unknown; program?: unknown; tiles?: unknown };
      return { preview: v.preview === true, program: v.program !== false, tiles: v.tiles !== false };
    }
  } catch {
    /* ignorieren */
  }
  return { preview: false, program: true, tiles: true };
}

interface Props {
  state: AppState;
  production: ProductionState;
  offset: number;
}

export function Regie({ state, production, offset }: Props) {
  const now = useNow(250);
  const feeds = useMemo(() => new Map(production.feeds.map((f) => [f.id, f])), [production.feeds]);
  const insights = useMemo(() => new Map(production.insights.map((i) => [i.feedId, i])), [production.insights]);
  const previewLayout = production.layouts.find((l) => l.id === production.preview.layoutId);
  const programLayout = production.layouts.find((l) => l.id === production.program.layoutId);
  const hasBoard = !!formatUi(production.format).boardData;
  const rulesSlides = formatUi(production.format).rulesSlides;
  const rulesCount = rulesSlides?.length ?? 0;
  const rulesSlide = production.graphics.rules ?? null;
  /** Regeln: nächste Folie, nach der letzten ausblenden; zurück vor der ersten ebenfalls ausblenden */
  const stepRules = (dir: 1 | -1) => {
    const next = rulesSlide === null ? (dir === 1 ? 0 : null) : rulesSlide + dir;
    send('graphics', { patch: { rules: next === null || next < 0 || next >= rulesCount ? null : next } });
  };
  const board = withAvatars(formatUi(production.format).boardData?.(production, now, offset) ?? null, production.feeds);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(previewLayout?.slots[0]?.id ?? null);
  const [liveMonitors, setLiveMonitors] = useState<LiveMonitors>(loadLiveMonitors);
  const toggleLive = (kind: keyof LiveMonitors) =>
    setLiveMonitors((m) => {
      const next = { ...m, [kind]: !m[kind] };
      try {
        localStorage.setItem(LIVE_MONITORS_KEY, JSON.stringify(next));
      } catch {
        /* Speicher nicht verfügbar – Einstellung gilt nur bis zum Neuladen */
      }
      return next;
    });

  // Auswahl gültig halten, wenn das Layout wechselt
  useEffect(() => {
    if (!previewLayout?.slots.some((s) => s.id === selectedSlot)) setSelectedSlot(previewLayout?.slots[0]?.id ?? null);
  }, [previewLayout, selectedSlot]);

  const assign = (slotId: string, feedId: string) => send('preview.assign', { slotId, feedId });

  /** Feed in den gewählten Slot, danach springt die Auswahl zum nächsten Slot. */
  const pick = (feedId: string) => {
    if (!previewLayout || previewLayout.slots.length === 0) return;
    const slotId = selectedSlot ?? previewLayout.slots[0].id;
    assign(slotId, feedId);
    const idx = previewLayout.slots.findIndex((s) => s.id === slotId);
    const next = previewLayout.slots[idx + 1];
    if (next) setSelectedSlot(next.id);
  };

  const toPreviewMain = (feedId: string) => {
    const main = previewLayout?.slots[0]?.id;
    if (main) assign(main, feedId);
  };

  // Tastatur: 1–0 Feed in Slot, Enter/Leertaste Take, Layout-Kürzel, ←/→ Slot, M Marker, L Vollbild-Tabelle
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter' || e.key === ' ') {
        if (t.closest('button')) return;
        e.preventDefault();
        send('take');
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        const idx = e.key === '0' ? 9 : Number(e.key) - 1;
        const feed = production.feeds[idx];
        if (feed) pick(feed.id);
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const slots = previewLayout?.slots ?? [];
        const i = slots.findIndex((s) => s.id === selectedSlot);
        const next = slots[(i + (e.key === 'ArrowRight' ? 1 : slots.length - 1)) % Math.max(1, slots.length)];
        if (next) setSelectedSlot(next.id);
        return;
      }
      if (production.commentary && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'o')) {
        const want = e.key.toLowerCase() === 'k' ? 'full' : 'pip';
        const current = production.preview.host?.mode ?? 'off';
        send('preview.host', { mode: current === want ? 'off' : want });
        return;
      }
      if (e.key.toLowerCase() === 'm') {
        send('marker', { text: 'Highlight' });
        return;
      }
      if (e.key.toLowerCase() === 'l' && hasBoard) {
        send('graphics', { patch: { boardFull: !production.graphics.boardFull } });
        return;
      }
      if (e.key.toLowerCase() === 'n' && hasBoard) {
        send('graphics', { patch: { miniBoard: !production.graphics.miniBoard } });
        return;
      }
      if (e.key.toLowerCase() === 'b' && production.commentary) {
        send('graphics', { patch: { hostNames: !production.graphics.hostNames } });
        return;
      }
      if (e.key.toLowerCase() === 'h' && rulesCount > 0) {
        stepRules(e.shiftKey ? -1 : 1);
        return;
      }
      if (e.key.toLowerCase() === 'i' && hasBoard) {
        send('graphics', { patch: { soloStats: !production.graphics.soloStats } });
        return;
      }
      const layout = production.layouts.find((l) => l.hotkey && l.hotkey.toLowerCase() === e.key.toLowerCase());
      if (layout) send('preview.layout', { layoutId: layout.id });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const sinceTake = production.lastTakeAt ? Math.round((now + offset - production.lastTakeAt) / 1000) : null;

  return (
    <main className="regie">
      <div className="regie-main">
        <div className="monitors">
          <Monitor
            kind="preview"
            layout={previewLayout}
            comp={production.preview}
            feeds={feeds}
            insights={insights}
            now={now}
            offset={offset}
            selectedSlot={selectedSlot}
            onSelectSlot={setSelectedSlot}
            onDropFeed={assign}
            simulation={production.simulation}
            commentary={production.commentary}
            tickerOn={production.graphics.ticker}
            graphics={hasBoard ? production.graphics : null}
            board={board}
            eventName={production.name}
            branding={production.branding}
            hasSideBoard={hasBoard}
            live={liveMonitors.preview}
            onToggleLive={() => toggleLive('preview')}
          />
          <div className="take-col">
            {production.branding.stinger && (
              <label className="stinger-toggle" title="Take mit dem Stinger-Video als Übergang">
                <input
                  type="checkbox"
                  checked={production.stingerTake}
                  onChange={(e) => send('stinger.enabled', { enabled: e.target.checked })}
                />
                Transition mit Stinger
              </label>
            )}
            <button
              className={`take ${production.stingerPlay ? 'stinger-running' : ''}`}
              onClick={() => send('take')}
              disabled={!!production.stingerPlay}
              title="Enter oder Leertaste"
            >
              <Icon name="play_arrow" filled size={32} />
              {production.stingerPlay ? 'STINGER' : 'TAKE'}
            </button>
            {production.commentary && (
              <button
                className={`btn small board-btn ${production.graphics.hostNames ? 'live' : ''}`}
                onClick={() => send('graphics', { patch: { hostNames: !production.graphics.hostNames } })}
                title={`Bauchbinde „${production.commentary.label}“ ein- bzw. ausblenden – Taste B`}
                aria-pressed={!!production.graphics.hostNames}
              >
                <Icon name="record_voice_over" size={18} />
                Bauchbinde Kommentatoren
                <kbd>B</kbd>
              </button>
            )}
            <button className="btn ghost small" onClick={() => send('preview.fromProgram')}>
              <Icon name="arrow_back" size={18} />
              Programm → Vorschau
            </button>
            <div className="muted small center">
              {sinceTake !== null
                ? `letzter Take vor ${sinceTake < 120 ? `${sinceTake} s` : `${Math.round(sinceTake / 60)} min`}`
                : 'noch kein Take'}
            </div>
            {hasBoard && (
              <button
                className={`btn small board-btn ${production.graphics.boardFull ? 'live' : ''}`}
                onClick={() => send('graphics', { patch: { boardFull: !production.graphics.boardFull } })}
                title="Taste L"
                aria-pressed={production.graphics.boardFull}
              >
                <Icon name="leaderboard" size={18} />
                Tabelle Vollbild
                <kbd>L</kbd>
              </button>
            )}
            {hasBoard && (
              <button
                className={`btn small board-btn ${production.graphics.miniBoard ? 'live' : ''}`}
                onClick={() => send('graphics', { patch: { miniBoard: !production.graphics.miniBoard } })}
                title="Die besten fünf als Lower Third über jeder Szene – Taste N"
                aria-pressed={production.graphics.miniBoard}
              >
                <Icon name="leaderboard" size={18} />
                Mini-Tabelle
                <kbd>N</kbd>
              </button>
            )}
            {hasBoard && (
              <button
                className={`btn small board-btn ${production.graphics.soloStats ? 'live' : ''}`}
                onClick={() => send('graphics', { patch: { soloStats: !production.graphics.soloStats } })}
                title="Stats des Runners als Lower Third, solange nur er im Bild ist (Einzelansicht) – Taste I"
                aria-pressed={production.graphics.soloStats}
              >
                <Icon name="person" size={18} />
                Solo-Stats
                <kbd>I</kbd>
              </button>
            )}
            {rulesCount > 0 && (
              <button
                className={`btn small board-btn ${rulesSlide !== null ? 'live' : ''}`}
                onClick={() => send('graphics', { patch: { rules: rulesSlide === null ? 0 : null } })}
                title="Regeln als Vollbild-Folien ein- bzw. ausblenden"
                aria-pressed={rulesSlide !== null}
              >
                <Icon name="info" size={18} />
                {rulesSlide === null ? 'Regeln' : `Regeln ${rulesSlide + 1}/${rulesCount}`}
              </button>
            )}
            {rulesSlide !== null && (
              <div className="rules-nav">
                <button
                  className="btn small"
                  onClick={() => stepRules(-1)}
                  title="Vorige Folie – Umschalt+H"
                  aria-label="Vorige Folie"
                >
                  <Icon name="arrow_back" size={18} />
                </button>
                <button className="btn small primary" onClick={() => stepRules(1)} title="Nächste Folie – Taste H">
                  {rulesSlide + 1 < rulesCount ? 'Weiter' : 'Ausblenden'}
                  <Icon name={rulesSlide + 1 < rulesCount ? 'play_arrow' : 'close'} size={18} />
                  <kbd>H</kbd>
                </button>
              </div>
            )}
            {production.autopilot && (
              <div className="chip status warn">
                <Icon name="smart_toy" size={18} />
                Autopilot aktiv
              </div>
            )}
          </div>
          <Monitor
            kind="program"
            layout={programLayout}
            comp={production.program}
            feeds={feeds}
            insights={insights}
            now={now}
            offset={offset}
            simulation={production.simulation}
            commentary={production.commentary}
            tickerOn={production.graphics.ticker}
            graphics={hasBoard ? production.graphics : null}
            board={board}
            eventName={production.name}
            branding={production.branding}
            hasSideBoard={hasBoard}
            rulesSlides={rulesSlides}
            live={liveMonitors.program}
            onToggleLive={() => toggleLive('program')}
          />
        </div>

        <div className="layoutbar" role="toolbar" aria-label="Layouts">
          {production.layouts.map((l) => (
            <button
              key={l.id}
              className={`chip filter ${production.preview.layoutId === l.id ? 'selected' : ''}`}
              aria-pressed={production.preview.layoutId === l.id}
              onClick={() => send('preview.layout', { layoutId: l.id })}
            >
              {production.preview.layoutId === l.id && <Icon name="check" size={18} />}
              {l.name}
              {l.hotkey && <kbd>{l.hotkey.toUpperCase()}</kbd>}
            </button>
          ))}
          <span className="hint muted small">
            Slot wählen → Feed klicken (1–0) oder ziehen · Enter = Take · K/O = Kommentar · M = Marker · L = Tabelle · N
            = Mini-Tabelle · I = Solo-Stats
          </span>
        </div>

        <CommentaryBar production={production} obs={state.obs} />

        <Multiview
          production={production}
          insights={insights}
          now={now}
          offset={offset}
          onPick={pick}
          live={liveMonitors.tiles}
          onToggleLive={() => toggleLive('tiles')}
        />
      </div>

      <aside className="regie-side">
        {formatUi(production.format).radar && <Radar production={production} feeds={feeds} toPreview={toPreviewMain} />}
        <Alerts production={production} toPreview={toPreviewMain} />
      </aside>

      <div className="regie-tools">
        <ToolsPanel state={state} production={production} now={now} offset={offset} />
      </div>
    </main>
  );
}
