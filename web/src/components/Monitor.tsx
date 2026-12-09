import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type {
  Branding,
  CommentaryInfo,
  Composition,
  FeedInsight,
  FeedState,
  GraphicsState,
  LayoutDef,
} from '../../../shared/types';
import { HOST_FEED_ID, TICKER_RESERVE, boardBand, hostOf, hostRect } from '../../../shared/host';
import { CamVideo, useCommentaryCam } from './CommentaryCam';
import { DeltaText, TimerText } from './bits';
import { LiveFeed, canShowLive, OfflineImage, feedOffline } from './LiveFrame';
import type { BoardData } from '../formats/board';
import { BoardFull, BoardLower, BoardStrip, HostNamesLower, SoloStatsLower } from '../overlay/Boards';
import { LOWER_BOARD_EXIT_MS, fullBoardExitMs, usePresence } from '../overlay/presence';
import { Backdrop } from '../overlay/EventBackdrop';
import { RulesStage } from '../overlay/RulesStage';
import { Avatar } from './Avatar';
import { backdropSpots, coveredAreas, soloFeedId } from '../overlay/backdrop';

interface Props {
  kind: 'preview' | 'program';
  layout: LayoutDef | undefined;
  comp: Composition;
  feeds: Map<string, FeedState>;
  insights: Map<string, FeedInsight>;
  now: number;
  offset: number;
  selectedSlot?: string | null;
  onSelectSlot?: (slotId: string) => void;
  onDropFeed?: (slotId: string, feedId: string) => void;
  simulation: boolean;
  /** Live-Bilder in den Slots zeigen */
  live: boolean;
  onToggleLive: () => void;
  commentary: CommentaryInfo | null;
  tickerOn: boolean;
  /** Grafik-Ebenen (Tabelle), wenn das Format eine Tabelle hat */
  graphics?: GraphicsState | null;
  /** Tabellendaten des Formats */
  board?: BoardData | null;
  /** Name der Produktion (Kopf der Vollbild-Tabelle) */
  eventName?: string;
  /** Logos der Sendegrafik */
  branding?: Branding;
  /** Format hat eine Seiten-Tabelle (für die Logo-Platzierung) */
  hasSideBoard?: boolean;
  /** Regel-Folien des Formats (nur im Programm-Monitor) */
  rulesSlides?: ComponentType[];
}

/** Vorschau/Programm-Monitor: zeigt das Layout mit den belegten Slots, auf Wunsch mit Live-Bild. */
export function Monitor({
  kind,
  layout,
  comp,
  feeds,
  insights,
  now,
  offset,
  selectedSlot,
  onSelectSlot,
  onDropFeed,
  simulation,
  live,
  onToggleLive,
  commentary,
  tickerOn,
  graphics,
  board,
  eventName = '',
  branding = {},
  hasSideBoard = false,
  rulesSlides,
}: Props) {
  const title = kind === 'program' ? 'Programm' : 'Vorschau';
  const host = hostOf(comp);
  const box = commentary ? hostRect(layout, host, commentary.size, tickerOn ? TICKER_RESERVE : 0) : null;
  const hostInSlot = !!commentary && Object.values(comp.slots).includes(HOST_FEED_ID);
  const cam = useCommentaryCam(!!box || hostInSlot);
  // Tabellen-Grafiken: Band unter den Feeds, Lower Third im Kommentar-Vollbild, Vollbild (nur Programm)
  const fullBoard = kind === 'program' && !!board && !!graphics?.boardFull;
  // Solo-Stats in der Einzelansicht (Vorrang vor der Mini-Tabelle, gleicher Platz)
  const soloId = !!board && !fullBoard && graphics?.soloStats ? soloFeedId(layout, comp) : null;
  const band =
    board &&
    graphics?.boardStrip &&
    !graphics.miniBoard &&
    !soloId &&
    host.mode !== 'full' &&
    !(graphics.hostNames && commentary) &&
    !graphics.lowerThird.visible
      ? boardBand(layout, tickerOn)
      : null;
  const lowerBoard =
    !!board &&
    !fullBoard &&
    !soloId &&
    !!graphics?.miniBoard &&
    (host.mode === 'full' || (layout?.slots.length ?? 0) > 0);
  // Wie in OBS: nach dem Ausblenden noch kurz zeigen (Herausanimieren)
  const fullP = usePresence(fullBoard ? 'on' : null, fullBoardExitMs(board?.rows.length ?? 8));
  const lowerP = usePresence(lowerBoard ? 'on' : null, LOWER_BOARD_EXIT_MS);
  const soloP = usePresence(soloId, LOWER_BOARD_EXIT_MS);
  // Bauchbinde der Kommentatoren (nur Programm, wie im Overlay)
  const pause = host.mode !== 'full' && (!layout || layout.slots.length === 0);
  const hostNames =
    kind === 'program' &&
    !!commentary &&
    !!graphics?.hostNames &&
    !pause &&
    !lowerBoard &&
    !soloId &&
    !fullBoard &&
    !graphics.lowerThird.visible;
  const namesP = usePresence(hostNames ? 'on' : null, LOWER_BOARD_EXIT_MS);
  // Live-Bild-Schalter auch in der Simulation, sobald Runner Links hinterlegt haben
  const hasLinks = [...feeds.values()].some((f) => !!f.previewUrl);
  const onAir = new Set(Object.values(comp.slots).filter((f): f is string => !!f));
  // Hintergrund wie in OBS: Logo in der freien Fläche des Layouts
  const spots = backdropSpots(
    branding,
    coveredAreas({ layout, comp, commentary, graphics: graphics ?? null, hasBoard: !!board, hasSideBoard, tickerOn }),
    layout,
    comp,
  );
  return (
    <div className={`monitor ${kind}`}>
      <div className="monitor-head">
        <span className="tally" />
        <strong>{title}</strong>
        <span className="muted">{layout?.name ?? comp.layoutId}</span>
        {(!simulation || hasLinks) && (
          <button
            className={`live-toggle ${live ? 'on' : ''}`}
            onClick={onToggleLive}
            aria-pressed={live}
            title={
              live
                ? 'Live-Bilder ausblenden (spart Bandbreite bei den Runnern)'
                : 'Live-Bilder in diesem Monitor zeigen'
            }
          >
            Live-Bild {live ? 'an' : 'aus'}
          </button>
        )}
      </div>
      <div className="canvas">
        {host.mode !== 'full' && (
          <OverlayStage className="backdrop">
            <Backdrop branding={branding} spots={spots} stars={false} />
          </OverlayStage>
        )}
        {layout && layout.slots.length === 0 && host.mode !== 'full' && <div className="slate">{layout.name}</div>}
        {layout?.slots.map((slot, i) => {
          const feedId = comp.slots[slot.id];
          const isHost = feedId === HOST_FEED_ID && !!commentary;
          const feed = feedId && !isHost ? feeds.get(feedId) : undefined;
          const ins = feedId ? insights.get(feedId) : undefined;
          const selected = selectedSlot === slot.id;
          return (
            <div
              key={slot.id}
              className={`slot ${feed || isHost ? '' : 'empty'} ${isHost ? 'host-slot' : ''} ${selected ? 'selected' : ''} ${feed?.status === 'offline' ? 'lost' : ''}`}
              style={{
                left: `${slot.x * 100}%`,
                top: `${slot.y * 100}%`,
                width: `${slot.w * 100}%`,
                height: `${slot.h * 100}%`,
              }}
              onClick={() => onSelectSlot?.(slot.id)}
              onDragOver={(e) => {
                if (onDropFeed && e.dataTransfer.types.includes('text/ueb-feed')) e.preventDefault();
              }}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('text/ueb-feed');
                if (id && onDropFeed) onDropFeed(slot.id, id);
              }}
              title={onSelectSlot ? 'Slot wählen, dann Feed anklicken oder Feed hierher ziehen' : undefined}
            >
              {host.mode !== 'full' && feed && live && canShowLive(feed, simulation) ? (
                <LiveFeed
                  feed={feed}
                  bitrateKbps={kind === 'program' ? 1500 : 1000}
                  scalePct={kind === 'program' ? 66 : 50}
                />
              ) : (
                host.mode !== 'full' &&
                feed?.offlineImage &&
                feedOffline(feed, simulation) && <OfflineImage src={feed.offlineImage} label={feed.label} />
              )}
              {isHost && host.mode !== 'full' && cam.stream && (
                <CamVideo stream={cam.stream} label={commentary!.label} />
              )}
              {i === 0 && layout.slots.length > 1 && <span className="slot-main">Haupt</span>}
              {isHost ? (
                <div className="slot-info">
                  <strong>{commentary!.label}</strong>
                  <span>Kommentar-Kamera</span>
                </div>
              ) : feed ? (
                <div className="slot-info">
                  <strong className="slot-name">
                    <Avatar src={feed.avatar} className="slot-avatar" />
                    {feed.label}
                  </strong>
                  <span>
                    {ins?.stats} <TimerText timer={ins?.timer ?? null} now={now} offset={offset} />{' '}
                    <DeltaText ms={ins?.deltaMs ?? null} />
                  </span>
                </div>
              ) : (
                <div className="slot-info empty">leer</div>
              )}
            </div>
          );
        })}
        {box && commentary && (
          <div
            className={`host-box ${host.mode} ${lowerBoard ? 'label-top' : ''}`}
            style={{
              left: `${box.x * 100}%`,
              top: `${box.y * 100}%`,
              width: `${box.w * 100}%`,
              height: `${box.h * 100}%`,
            }}
            title={`Kommentar-Szene „${commentary.obsScene}“`}
          >
            {cam.stream && <CamVideo stream={cam.stream} label={commentary.label} />}
            <span className="host-label">
              {commentary.label}
              {host.mode === 'full' ? ' · Vollbild' : ''}
            </span>
          </div>
        )}
        {board && (band || lowerP.value || fullP.value || soloP.value) && (
          <OverlayStage>
            {band && <BoardStrip data={board} rect={band} onAir={onAir} branding={branding} />}
            {lowerP.value && (
              <BoardLower data={board} onAir={onAir} tickerOn={tickerOn} branding={branding} leaving={lowerP.leaving} />
            )}
            {soloP.value && (
              <SoloStatsLower
                data={board}
                feedId={soloP.value}
                tickerOn={tickerOn}
                branding={branding}
                leaving={soloP.leaving}
              />
            )}
            {fullP.value && (
              <BoardFull data={board} eventName={eventName} onAir={onAir} branding={branding} leaving={fullP.leaving} />
            )}
          </OverlayStage>
        )}
        {namesP.value && commentary && (
          <OverlayStage>
            <HostNamesLower label={commentary.label} tickerOn={tickerOn} leaving={namesP.leaving} />
          </OverlayStage>
        )}
        {kind === 'program' && rulesSlides && (
          <OverlayStage>
            <RulesStage slide={graphics?.rules ?? null} slides={rulesSlides} branding={branding} />
          </OverlayStage>
        )}
      </div>
    </div>
  );
}

/** Zeichnet Overlay-Grafiken in Originalgröße (1920×1080) und skaliert sie auf den Monitor. */
function OverlayStage({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / 1920);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={`monitor-stage ${className}`} ref={ref} aria-hidden>
      {scale > 0 && (
        <div className="monitor-stage-inner" style={{ transform: `scale(${scale})` }}>
          {children}
        </div>
      )}
    </div>
  );
}
