import { useEffect, useRef, useState } from 'react';
import type { FeedInsight, ProductionState, StingerPlay } from '../../../shared/types';
import { formatDelta, timerValue, formatDuration } from '../../../shared/format';
import { useNow, useStore } from '../api';
import { formatUi } from '../formats';
import { HOST_FEED_ID, TICKER_RESERVE, boardBand, hostOf, hostRect } from '../../../shared/host';
import { BoardFull, BoardLower, BoardStrip, HostNamesLower, SoloStatsLower } from './Boards';
import { RulesStage } from './RulesStage';
import { Backdrop, CrtLogo } from './EventBackdrop';
import { backdropSpots, coveredAreas, miniBoardRect, soloFeedId } from './backdrop';
import { LOWER_BOARD_EXIT_MS, fullBoardExitMs, usePresence } from './presence';
import { withAvatars } from '../formats/board';
import { Avatar } from '../components/Avatar';

/**
 * Overlay als OBS-Browserquelle: 1920×1080, skaliert auf die Quellgröße.
 * `view=program` liegt über den Feeds (transparent), `view=background` darunter (Event-Hintergrund mit Logo),
 * `view=leaderboard` zeigt nur die Tabelle.
 */
export function Overlay() {
  const { state, offset } = useStore();
  const now = useNow(200);
  const [scale, setScale] = useState(1);
  const view = new URLSearchParams(location.search).get('view') ?? 'program';

  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const prod = state?.production;
  return (
    <div className="ov-stage" style={{ transform: `scale(${scale})` }}>
      {prod && view === 'program' && <ProgramOverlay prod={prod} now={now} offset={offset} />}
      {prod && view === 'leaderboard' && <BoardOnly prod={prod} now={now} offset={offset} />}
      {prod && view === 'background' && <BackgroundLayer prod={prod} now={now} offset={offset} />}
    </div>
  );
}

function BoardOnly({ prod, now, offset }: { prod: ProductionState; now: number; offset: number }) {
  const Board = formatUi(prod.format).OverlayBoard;
  return Board ? (
    <div className="ov-board-wrap center">
      <Board production={prod} now={now} offset={offset} />
    </div>
  ) : null;
}

/** Unterste Ebene der Programm-Szenen: Hintergrund und Logo dort, wo die Kacheln Platz lassen. */
function BackgroundLayer({ prod, now, offset }: { prod: ProductionState; now: number; offset: number }) {
  const layout = prod.layouts.find((l) => l.id === prod.program.layoutId);
  const ui = formatUi(prod.format);
  const board = withAvatars(ui.boardData?.(prod, now, offset) ?? null, prod.feeds);
  const g = prod.graphics;
  const tickerOn = g.ticker && !(g.boardFull && !!board) && tickerCandidates(prod).length > 0;
  const covered = coveredAreas({
    layout,
    comp: prod.program,
    commentary: prod.commentary,
    graphics: g,
    hasBoard: !!board,
    hasSideBoard: !!ui.OverlayBoard,
    tickerOn,
  });
  // Offline-Bilder liegen unter den Feeds: Kommt kein Bild vom Runner (Quelle durchsichtig), sind sie zu sehen
  const feeds = new Map(prod.feeds.map((f) => [f.id, f]));
  const offline =
    layout && hostOf(prod.program).mode !== 'full'
      ? layout.slots
          .map((slot) => ({ slot, feed: feeds.get(prod.program.slots[slot.id] ?? '') }))
          .filter((x) => !!x.feed?.offlineImage)
      : [];
  return (
    <Backdrop branding={prod.branding} spots={backdropSpots(prod.branding, covered, layout, prod.program)}>
      {offline.map(({ slot, feed }) => (
        <img
          key={slot.id}
          className="ov-offline"
          src={feed!.offlineImage!}
          alt=""
          style={{
            left: `${slot.x * 100}%`,
            top: `${slot.y * 100}%`,
            width: `${slot.w * 100}%`,
            height: `${slot.h * 100}%`,
          }}
        />
      ))}
    </Backdrop>
  );
}

function ProgramOverlay({ prod, now, offset }: { prod: ProductionState; now: number; offset: number }) {
  const layout = prod.layouts.find((l) => l.id === prod.program.layoutId);
  const insights = new Map(prod.insights.map((i) => [i.feedId, i]));
  const feeds = new Map(prod.feeds.map((f) => [f.id, f]));
  const g = prod.graphics;
  const ui = formatUi(prod.format);
  const Board = ui.OverlayBoard;
  const board = withAvatars(ui.boardData?.(prod, now, offset) ?? null, prod.feeds);
  const onAir = new Set(Object.values(prod.program.slots).filter((f): f is string => !!f));
  const host = hostOf(prod.program);
  const hostBox =
    prod.commentary && host.mode !== 'off'
      ? hostRect(layout, host, prod.commentary.size, g.ticker ? TICKER_RESERVE : 0)
      : null;
  const fullHost = host.mode === 'full' && !!hostBox;
  const pause = !fullHost && (!layout || layout.slots.length === 0);
  const boardFull = g.boardFull && !!board;
  const starting = layout?.id === 'starting';
  const slateVideo = pause ? (starting ? prod.branding.startingVideo : prod.branding.pauseVideo) : undefined;
  const pauseVideo = !!slateVideo;
  const tickerItems = g.ticker && !boardFull && !pauseVideo ? tickerCandidates(prod) : [];
  // Tabellen-Band im freien Platz unter den Feeds; die Bauchbinde hat Vorrang
  const band = !pause && !fullHost && g.boardStrip && board ? boardBand(layout, g.ticker) : null;
  // Solo-Stats: nur in der Einzelansicht; haben dort Vorrang vor der Mini-Tabelle (gleicher Platz)
  const soloId = !!board && !boardFull && g.soloStats ? soloFeedId(layout, prod.program) : null;
  // Mini-Tabelle (Knopf in der Regie): über jeder Szene, auch im Kommentar-Vollbild
  const hostBoard = !!board && !boardFull && !soloId && !pause && g.miniBoard;
  const lowerBoard = hostBoard || !!soloId;
  // Bauchbinde der Kommentatoren (Knopf in der Regie, im Vollbild automatisch an): weicht Mini-Tabelle,
  // Solo-Stats, Vollbild-Tabelle und der eigenen Bauchbinde
  const hostNames = !!g.hostNames && !!prod.commentary && !pause && !lowerBoard && !boardFull && !g.lowerThird.visible;
  const namesP = usePresence(hostNames ? 'on' : null, LOWER_BOARD_EXIT_MS);
  // Nach dem Ausblenden noch kurz zeigen, damit die Grafiken herausanimieren
  const fullP = usePresence(boardFull ? 'on' : null, fullBoardExitMs(board?.rows.length ?? 8));
  const hostP = usePresence(hostBoard ? 'on' : null, LOWER_BOARD_EXIT_MS);
  const soloP = usePresence(soloId, LOWER_BOARD_EXIT_MS);
  const showBand = !!band && !g.lowerThird.visible && !lowerBoard && !hostNames;
  // Namensschilder unten nicht unter Ticker, Mini-Tabelle oder Kommentatoren-Bauchbinde schieben
  const bottomEdge =
    lowerBoard || hostNames
      ? miniBoardRect(tickerItems.length > 0).y - 8 / 1080
      : tickerItems.length > 0
        ? 1 - 72 / 1080
        : 1;

  return (
    <>
      {pause && slateVideo && (
        // Pausen- bzw. Starting-Soon-Video im Loop, bildfüllend
        <video key={slateVideo} className="ov-pause-video" src={slateVideo} autoPlay loop muted playsInline />
      )}
      {pause && !slateVideo && (
        <div className="ov-slate">
          <Backdrop branding={prod.branding}>
            <div className={`ov-slate-inner ${Board ? 'with-board' : ''}`}>
              <div className="ov-slate-main">
                {prod.branding.logo ? (
                  <CrtLogo className="ov-slate-logo" src={prod.branding.logo} />
                ) : (
                  <div className="ov-slate-title">{prod.name}</div>
                )}
                <div className="ov-slate-pause">
                  <strong>{starting ? 'Starting Soon' : (prod.branding.pauseTitle ?? 'Pause')}</strong>
                  <span>
                    – {starting ? 'gleich geht’s los!' : (prod.branding.pauseText ?? 'es geht gleich weiter!')}
                  </span>
                </div>
              </div>
              {Board && (
                <div className="ov-board-wrap">
                  <Board production={prod} now={now} offset={offset} />
                </div>
              )}
            </div>
            {prod.branding.partnerLogo && <img className="ov-slate-partner" src={prod.branding.partnerLogo} alt="" />}
          </Backdrop>
        </div>
      )}

      {!pause &&
        !fullHost &&
        layout!.slots.length > 1 &&
        layout!.slots.map((slot) =>
          prod.program.slots[slot.id] ? (
            <div
              key={`frame-${slot.id}`}
              className="ov-tile-frame"
              style={{
                left: `${slot.x * 100}%`,
                top: `${slot.y * 100}%`,
                width: `${slot.w * 100}%`,
                height: `${slot.h * 100}%`,
              }}
            />
          ) : null,
        )}

      {!pause &&
        !fullHost &&
        g.slotLabels &&
        layout!.slots.map((slot) => {
          const feedId = prod.program.slots[slot.id];
          if (!feedId) return null;
          const compactHost = slot.w * 1920 < 760;
          const hostPlateTop = Math.min(slot.y + slot.h, bottomEdge);
          if (feedId === HOST_FEED_ID) {
            // Kommentar-Kamera im Slot: Namensschild der Kommentatoren
            if (!prod.commentary) return null;
            if (g.lowerThird.visible && slot.x < 0.32 && hostPlateTop > 0.76) return null;
            return (
              <div
                key={slot.id}
                className={`ov-plate host ${compactHost ? 'compact' : ''}`}
                style={{
                  left: `${slot.x * 100}%`,
                  top: `${hostPlateTop * 100}%`,
                  maxWidth: `${slot.w * 1920 - (compactHost ? 16 : 28)}px`,
                }}
              >
                <span className="ov-stat">Kommentar</span>
                <span className="ov-name">{prod.commentary.label}</span>
              </div>
            );
          }
          // Solo-Stats zeigen Name und Werte schon – kein zweites Namensschild
          if (feedId === soloId) return null;
          const feed = feeds.get(feedId);
          const ins = insights.get(feedId);
          const t = timerValue(ins?.timer ?? null, now, offset);
          const compact = slot.w * 1920 < 760;
          const plateTop = Math.min(slot.y + slot.h, bottomEdge);
          // Bauchbinde hat Vorrang: Schilder im Bereich unten links ausblenden
          if (g.lowerThird.visible && slot.x < 0.32 && plateTop > 0.76) return null;
          return (
            <div
              key={slot.id}
              className={`ov-plate ${compact ? 'compact' : ''}`}
              style={{
                left: `${slot.x * 100}%`,
                top: `${plateTop * 100}%`,
                maxWidth: `${slot.w * 1920 - (compact ? 16 : 28)}px`,
              }}
            >
              <Avatar src={feed?.avatar} className="ov-avatar" />
              <span className="ov-name">{feed?.label}</span>
              {ins?.stats && <span className="ov-stat">{ins.stats}</span>}
              {t !== null && <span className="ov-time">{formatDuration(t)}</span>}
              {ins?.deltaMs != null && (
                <span className={`ov-delta ${ins.deltaMs < 0 ? 'ahead' : 'behind'}`}>{formatDelta(ins.deltaMs)}</span>
              )}
            </div>
          );
        })}

      {!pause && g.leaderboard && Board && (
        <div className="ov-board-wrap side">
          <Board production={prod} now={now} offset={offset} />
        </div>
      )}

      {hostBox && prod.commentary && host.mode === 'pip' && (
        <div
          className="ov-host-frame"
          style={{
            left: `${hostBox.x * 100}%`,
            top: `${hostBox.y * 100}%`,
            width: `${hostBox.w * 100}%`,
            height: `${hostBox.h * 100}%`,
          }}
        >
          <span className="ov-host-tag">{prod.commentary.label}</span>
        </div>
      )}
      {showBand && board && <BoardStrip data={board} rect={band!} onAir={onAir} branding={prod.branding} />}

      {hostP.value && board && (
        <BoardLower
          data={board}
          onAir={onAir}
          tickerOn={tickerItems.length > 0}
          branding={prod.branding}
          leaving={hostP.leaving}
        />
      )}
      {soloP.value && board && (
        <SoloStatsLower
          data={board}
          feedId={soloP.value}
          tickerOn={tickerItems.length > 0}
          branding={prod.branding}
          leaving={soloP.leaving}
        />
      )}

      {namesP.value && prod.commentary && (
        <HostNamesLower label={prod.commentary.label} tickerOn={tickerItems.length > 0} leaving={namesP.leaving} />
      )}

      {fullP.value && board && (
        <BoardFull data={board} eventName={prod.name} onAir={onAir} branding={prod.branding} leaving={fullP.leaving} />
      )}

      {ui.rulesSlides && <RulesStage slide={g.rules ?? null} slides={ui.rulesSlides} branding={prod.branding} />}

      <div className={`ov-lower ${g.lowerThird.visible ? 'show' : ''} ${lowerBoard && !boardFull ? 'raised' : ''}`}>
        <div className="ov-lower-title">{g.lowerThird.title}</div>
        {g.lowerThird.subtitle && <div className="ov-lower-sub">{g.lowerThird.subtitle}</div>}
      </div>

      {tickerItems.length > 0 && <Ticker prod={prod} items={tickerItems} />}

      {prod.branding.stinger && <StingerLayer src={prod.branding.stinger} play={prod.stingerPlay} offset={offset} />}
    </>
  );
}

/** Spannende Runner, die gerade nicht auf Sendung sind. */
function tickerCandidates(prod: ProductionState): FeedInsight[] {
  const onProgram = new Set(Object.values(prod.program.slots).filter(Boolean));
  return prod.insights
    .filter((i) => i.score >= 35 && !onProgram.has(i.feedId))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
}

function Ticker({ prod, items }: { prod: ProductionState; items: FeedInsight[] }) {
  const feeds = new Map(prod.feeds.map((f) => [f.id, f]));
  return (
    <div className="ov-ticker">
      <span className="ov-ticker-label">Gleich spannend</span>
      {items.map((i) => (
        <span key={i.feedId} className="ov-ticker-item">
          <Avatar src={feeds.get(i.feedId)?.avatar} className="ov-ticker-avatar" />
          <strong>{feeds.get(i.feedId)?.label}</strong>
          {i.stats && <span>{i.stats}</span>}
          {viewerReason(i) && <em>{viewerReason(i)}</em>}
        </span>
      ))}
    </div>
  );
}

/** Gründe, die für Zuschauer interessant sind (Regie-interne wie „nicht im Bild“ fallen weg). */
function viewerReason(i: FeedInsight): string | undefined {
  return i.reasons.find((r) => !/nicht (im Bild|gezeigt)/.test(r));
}

/**
 * Stinger-Transition: Das Video liegt vorgeladen bereit und spielt, sobald die Regie einen Take mit Stinger
 * auslöst. Kommt das Signal verspätet an, springt das Video an die passende Stelle, damit der Schnitt
 * (Server) und die verdeckte Phase (Video) zusammenpassen.
 */
function StingerLayer({ src, play, offset }: { src: string; play: StingerPlay | null; offset: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const lastId = useRef<number | null>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v || !play || play.id === lastId.current) return;
    lastId.current = play.id;
    const late = (Date.now() + offset - play.at) / 1000;
    if (late > play.cutMs / 1000 + 1.5) return; // viel zu spät (z. B. Overlay neu geladen): nicht mehr zeigen
    v.currentTime = late > 0.12 ? late : 0;
    setVisible(true);
    void v.play().catch(() => {
      // Ohne Ton erlaubt der Browser das Abspielen immer
      v.muted = true;
      void v.play().catch(() => setVisible(false));
    });
  }, [play, offset]);
  return (
    <video
      ref={ref}
      className={`ov-stinger ${visible ? 'show' : ''}`}
      src={src}
      preload="auto"
      playsInline
      onEnded={() => setVisible(false)}
    />
  );
}
