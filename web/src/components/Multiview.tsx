import type { FeedInsight, FeedState, ProductionState } from '../../../shared/types';
import { send, useLevel, useStore } from '../api';
import { formatUi } from '../formats';
import { DeltaText, ScoreBadge, TimerText } from './bits';
import { LiveFeed, OfflineImage, canShowLive, feedOffline } from './LiveFrame';
import { CamVideo, startCam, useCommentaryCam } from './CommentaryCam';
import { HOST_FEED_ID, hostOf } from '../../../shared/host';
import { nextMicMode, type MicMode } from '../../../shared/mics';
import { Avatar } from './Avatar';
import { Icon } from '../theme/Icon';

const MIC_LABEL: Record<MicMode, string> = { auto: 'Auto', on: 'An', off: 'Aus' };

/** Mikro-Schalter eines Runners: zeigt, ob es gerade offen ist; Klick schaltet Auto → An → Aus. */
export function MicButton({ feed, compact = false }: { feed: FeedState; compact?: boolean }) {
  if (!feed.mic) return null;
  const { mode, open } = feed.mic;
  return (
    <button
      className={`mic-btn ${open ? 'open' : 'closed'} mode-${mode} ${compact ? 'compact' : ''}`}
      title={`Mikro ${feed.label}: ${open ? 'offen' : 'zu'} (${MIC_LABEL[mode]}) – klicken zum Umschalten. An = hörbar, solange im Bild.`}
      onClick={(e) => {
        e.stopPropagation();
        send('mic', { feedId: feed.id, mode: nextMicMode(mode) });
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Icon name={open ? 'mic' : 'mic_off'} filled={open} size={compact ? 16 : 18} />
      <span>{MIC_LABEL[mode]}</span>
    </button>
  );
}

/** Spielton-Schalter eines Runners: zeigt, ob der Spielton gerade auf Sendung ist; Klick: Auto → An → Aus. */
export function GameButton({ feed, compact = false }: { feed: FeedState; compact?: boolean }) {
  const { mode, open } = feed.game;
  return (
    <button
      className={`mic-btn game-btn ${open ? 'open' : 'closed'} mode-${mode} ${compact ? 'compact' : ''}`}
      title={`Spielton ${feed.label}: ${open ? 'zu hören' : 'stumm'} (${MIC_LABEL[mode]}) – klicken zum Umschalten. An = hörbar, solange im Bild.`}
      onClick={(e) => {
        e.stopPropagation();
        send('game', { feedId: feed.id, mode: nextMicMode(mode) });
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Icon name="sports_esports" filled={open} size={compact ? 16 : 18} />
      <span>{MIC_LABEL[mode]}</span>
    </button>
  );
}

interface Props {
  production: ProductionState;
  insights: Map<string, FeedInsight>;
  now: number;
  offset: number;
  onPick: (feedId: string) => void;
  /** Live-Bilder der Runner in den Kacheln zeigen (aus: spart Bandbreite bei Runnern und Regie) */
  live?: boolean;
  onToggleLive?: () => void;
}

export function Multiview({ production, insights, now, offset, onPick, live = true, onToggleLive }: Props) {
  const ui = formatUi(production.format);
  // Schalter auch in der Simulation, sobald Runner Links hinterlegt haben
  const hasLinks = production.feeds.some((f) => !!f.previewUrl);
  return (
    <>
      {onToggleLive && (!production.simulation || hasLinks) && (
        <div className="multiview-head">
          <strong>Runner</strong>
          {!live && <span className="muted small">Live-Bilder aus – Pegel und Status laufen weiter</span>}
          <button
            className={`live-toggle ${live ? 'on' : ''}`}
            onClick={onToggleLive}
            aria-pressed={live}
            title={
              live
                ? 'Live-Bilder der Runner-Kacheln ausblenden (spart Bandbreite bei den Runnern und hier)'
                : 'Live-Bilder in den Runner-Kacheln zeigen'
            }
          >
            <Icon name={live ? 'videocam' : 'videocam_off'} size={16} />
            Live-Bilder {live ? 'an' : 'aus'}
          </button>
        </div>
      )}
      <section className="multiview" aria-label="Multiview">
        {production.feeds.map((feed, i) => (
          <FeedTile
            key={feed.id}
            index={i}
            feed={feed}
            insight={insights.get(feed.id)}
            detail={ui.tileDetail?.(production.formatState, feed.id, feed) ?? null}
            simulation={production.simulation}
            live={live}
            now={now}
            offset={offset}
            onPick={() => onPick(feed.id)}
          />
        ))}
        {production.commentary && <CommentaryTile production={production} onPick={() => onPick(HOST_FEED_ID)} />}
      </section>
    </>
  );
}

/** Kachel der Kommentar-Kamera: wie ein Runner anklicken oder in einen Slot ziehen. */
function CommentaryTile({ production, onPick }: { production: ProductionState; onPick: () => void }) {
  const c = production.commentary!;
  const { state } = useStore();
  const cam = useCommentaryCam(true, state?.obs.mode !== 'obs' || !!state?.obs.virtualCam);
  const inSlot = (comp: ProductionState['program']) => Object.values(comp.slots).includes(HOST_FEED_ID);
  const onProgram = inSlot(production.program) || hostOf(production.program).mode !== 'off';
  const inPreview = inSlot(production.preview) || hostOf(production.preview).mode !== 'off';
  const cls = ['tile', 'host-tile', onProgram ? 'on-program' : '', inPreview ? 'in-preview' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={cls}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/ueb-feed', HOST_FEED_ID);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={onPick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onPick();
      }}
      aria-label={`Kommentar-Kamera ${c.label} in die Vorschau`}
    >
      <div className="tile-video">
        {cam.stream ? (
          <CamVideo stream={cam.stream} label={c.label} />
        ) : (
          <div className="tile-placeholder host">
            <button
              className="btn small"
              onClick={(e) => {
                e.stopPropagation();
                void startCam();
              }}
              disabled={cam.starting}
            >
              {cam.starting ? 'Verbinde …' : 'OBS-Bild verbinden'}
            </button>
          </div>
        )}
      </div>
      <div className="tile-top">
        <i className={`dot ${cam.stream ? 'live' : 'unknown'}`} />
        <strong>{c.label}</strong>
      </div>
      <div className="tile-bottom">
        <span className="status">Kommentar</span>
        {cam.error && <span className="status warn">{cam.error}</span>}
      </div>
    </div>
  );
}

function FeedTile({
  index,
  feed,
  insight,
  detail,
  simulation,
  live,
  now,
  offset,
  onPick,
}: {
  index: number;
  feed: FeedState;
  insight: FeedInsight | undefined;
  detail: string | null;
  simulation: boolean;
  live: boolean;
  now: number;
  offset: number;
  onPick: () => void;
}) {
  const hotkey = index < 9 ? String(index + 1) : index === 9 ? '0' : null;
  const showVideo = live && canShowLive(feed, simulation);
  const cls = ['tile', feed.onProgram ? 'on-program' : '', feed.inPreview ? 'in-preview' : '', `status-${feed.status}`]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="tile-wrap">
      <div
        className={cls}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/ueb-feed', feed.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={onPick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onPick();
        }}
        aria-label={`${feed.label} in die Vorschau`}
      >
        <div className="tile-video">
          {showVideo ? (
            <LiveFeed feed={feed} bitrateKbps={600} scalePct={35} />
          ) : feed.offlineImage && feedOffline(feed, simulation) ? (
            <OfflineImage src={feed.offlineImage} label={feed.label} />
          ) : (
            <div className={`tile-placeholder hue-${index % 6}`}>
              {feed.status === 'offline' ? (
                <span className="nosignal">KEIN SIGNAL</span>
              ) : (
                <>
                  <span className="big">{insight?.stats ?? feed.label}</span>
                  {detail && <span className={`detail ${detail === 'offline' ? 'bad-text' : ''}`}>{detail}</span>}
                </>
              )}
            </div>
          )}
        </div>
        <div className="tile-top">
          {hotkey && <kbd>{hotkey}</kbd>}
          <i className={`dot ${feed.status}`} title={feed.status} />
          <Avatar src={feed.avatar} className="tile-avatar" />
          <strong>{feed.label}</strong>
          <ScoreBadge insight={insight} />
        </div>
        <div className="tile-bottom">
          <span className={`status ${insight?.status === 'offline' ? 'bad-text' : ''}`}>{insight?.status}</span>
          <TimerText timer={insight?.timer ?? null} now={now} offset={offset} />
          <DeltaText ms={insight?.deltaMs ?? null} />
          {feed.bitrateKbps !== null && <span className="bitrate">{(feed.bitrateKbps / 1000).toFixed(1)} Mb/s</span>}
        </div>
        <div className="tile-actions" onClick={(e) => e.stopPropagation()}>
          <button
            className="mini"
            title="Direkt in den Hauptslot auf Sendung"
            onClick={() => send('cut', { feedId: feed.id })}
          >
            Schnitt
          </button>
          {simulation && (
            <button
              className="mini"
              title="Simuliert 15 s Signalverlust"
              onClick={() => send('feed.simulateDrop', { feedId: feed.id })}
            >
              Ausfall
            </button>
          )}
        </div>
      </div>
      <TileAudio feed={feed} />
    </div>
  );
}

/** Unter der Kachel: Ton-Schalter für die Sendung und der Pegel, der in OBS ankommt – Spielton und Mikro. */
function TileAudio({ feed }: { feed: FeedState }) {
  return (
    <div className="tile-audio-rows">
      <div className="tile-audio-row">
        <GameButton feed={feed} compact />
        <LevelMeter feedId={feed.id} kind="game" open={feed.game.open} />
      </div>
      {feed.mic && (
        <div className="tile-audio-row">
          <MicButton feed={feed} compact />
          <LevelMeter feedId={feed.id} kind="mic" open={feed.mic.open} />
        </div>
      )}
    </div>
  );
}

/** Pegelanzeige −60…0 dB; gedimmt, wenn die Spur gerade nicht auf Sendung zu hören ist. */
function LevelMeter({ feedId, kind, open }: { feedId: string; kind: 'game' | 'mic'; open: boolean }) {
  const db = useLevel(feedId, kind);
  const pct = db === null ? 0 : Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
  const label = kind === 'game' ? 'Spielton' : 'Mikro';
  return (
    <div
      className={`level-meter ${open ? 'open' : 'muted'} ${db === null ? 'none' : ''}`}
      role="meter"
      aria-label={`Pegel ${label}`}
      aria-valuemin={-60}
      aria-valuemax={0}
      aria-valuenow={db ?? -60}
      title={db === null ? `${label}: keine Quelle in OBS` : `${label}: ${db.toFixed(0)} dB`}
    >
      <div className="level-fill" style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }} />
      <span className="level-db">{db === null ? '–' : db <= -59 ? '−∞' : `${Math.round(db)}`}</span>
    </div>
  );
}
