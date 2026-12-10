import { EventEmitter } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { HostPlacement, Rect } from '../../shared/host';
import { HOST_FEED_ID, TICKER_RESERVE, compositionHostRect, hostOf } from '../../shared/host';
import type {
  Alert,
  CommentaryInfo,
  AlertLevel,
  Composition,
  FeedInsight,
  FeedState,
  GraphicsState,
  LayoutDef,
  LogEntry,
  ProductionState,
  StingerPlay,
} from '../../shared/types';
import type { FeedConfig, ProductionConfig } from './config';
import { DATA_DIR } from './config';
import { needsPlayer } from '../../shared/streamUrl';
import { offlineImageFor } from '../../shared/offlineImages';
import {
  DEFAULT_COMMENTARY_DB,
  DEFAULT_GAME_DB,
  DEFAULT_MIC_DB,
  MIC_MODES,
  audibleFeeds,
  type MicMode,
} from '../../shared/mics';
import { defaultLayouts, assignFeed, emptyComposition, feedsInComposition, switchLayout } from './layouts';
import { decideAutopilot } from './autopilot';
import { MediaMtxMonitor, type FeedHealth } from './feedMonitor';
import type { ObsController } from '../obs/obsController';
import type { TwitchClient } from '../integrations/twitch';
import { ActionError, type FormatDefinition, type FormatInstance } from '../formats/types';

const MAX_ALERTS = 40;
const MAX_LOG = 1000;

export interface ProductionDeps {
  obs: ObsController;
  twitch: TwitchClient;
  publicUrl: string;
  now?: () => number;
  persist?: boolean;
  /** Adresse des Profilbilds eines Feeds (Twitch), null = keins */
  avatarUrl?: (feed: FeedConfig) => string | null;
}

interface Persisted {
  preview?: Composition;
  program?: Composition;
  audioFollow?: boolean;
  autopilot?: boolean;
  autopilotLayoutId?: string;
  graphics?: GraphicsState;
  log?: LogEntry[];
  lastProgramAt?: Record<string, number>;
  micModes?: Record<string, MicMode>;
  gameModes?: Record<string, MicMode>;
  stingerTake?: boolean;
  format?: unknown;
}

/**
 * Eine Produktionsumgebung: Feeds, Layouts, Preview/Program, Grafik, Alarme –
 * plus ein Format-Modul, das die inhaltliche Logik liefert (z. B. SM64-Marathon).
 */
export class Production extends EventEmitter {
  readonly config: ProductionConfig;
  readonly layouts: LayoutDef[];
  readonly simulation: boolean;
  private readonly format: FormatInstance;
  private readonly now: () => number;
  private feeds: FeedState[];
  preview: Composition;
  program: Composition;
  private lastTakeAt: number | null = null;
  private audioFollow = true;
  /** Mikro-Modus je Runner (fehlt = Automatik) */
  private micModes = new Map<string, MicMode>();
  private gameModes = new Map<string, MicMode>();
  private autopilot = false;
  private autopilotLayoutId: string;
  private graphics: GraphicsState = {
    slotLabels: true,
    leaderboard: false,
    boardStrip: true,
    boardFull: false,
    hostBoard: false,
    miniBoard: false,
    soloStats: false,
    rules: null,
    hostNames: false,
    ticker: true,
    lowerThird: { visible: false, title: '', subtitle: '' },
  };
  private alerts: Alert[] = [];
  private log: LogEntry[] = [];
  private alertCooldown = new Map<string, number>();
  private simulatedDrops = new Map<string, number>();
  private monitor: MediaMtxMonitor | null = null;
  private timers: NodeJS.Timeout[] = [];
  private saveTimer: NodeJS.Timeout | null = null;
  private alertSeq = 0;
  private takeInFlight: Promise<void> = Promise.resolve();
  private stingerTake = false;
  private stingerPlay: StingerPlay | null = null;
  private stingerSeq = 0;

  constructor(
    config: ProductionConfig,
    private readonly def: FormatDefinition,
    private readonly deps: ProductionDeps,
  ) {
    super();
    this.config = config;
    this.now = deps.now ?? Date.now;
    this.layouts = (config.layouts?.length ? config.layouts : defaultLayouts(config.feeds.length)).filter(
      // Layout mit fester Kommentar-Kamera nur, wenn eine Kommentar-Szene eingerichtet ist
      (l) => !l.hostSlot || !!config.commentary?.obsScene,
    );
    this.simulation = config.simulation?.enabled ?? deps.obs.status.mode === 'simulation';
    this.autopilotLayoutId = config.autopilot?.layoutId ?? 'featured';
    this.feeds = config.feeds.map((f) => ({
      id: f.id,
      label: f.label,
      // Ohne Link gilt ein Runner als offline: Im Bild liegt sein Offline-Bild
      status: this.simulation ? 'live' : f.source ? 'unknown' : 'offline',
      bitrateKbps: null,
      // Browser-Links (VDO.Ninja) taugen direkt als Vorschau, wenn keine eigene angegeben ist
      previewUrl: f.previewUrl || (f.source?.kind === 'browser' ? f.source.url : null),
      sourceKind: f.source?.kind ?? 'none',
      onProgram: false,
      inPreview: false,
      lastProgramAt: null,
      mic: f.mic?.url ? { mode: 'auto' as MicMode, open: false } : null,
      game: { mode: 'auto' as MicMode, open: false },
      avatar: deps.avatarUrl?.(f) ?? null,
      offlineImage: offlineImageFor(f.offlineImage, [f.label, f.meta?.twitch as string | undefined]),
      relay: null,
    }));
    const defaultLayout = this.layoutById(config.defaultLayout ?? 'featured') ?? this.layouts[0];
    this.preview = emptyComposition(defaultLayout);
    defaultLayout.slots.forEach((slot, i) => (this.preview.slots[slot.id] = this.feeds[i]?.id ?? null));
    if (config.commentary?.obsScene?.trim()) {
      this.preview.host = { mode: 'off', corner: config.commentary.corner ?? 'br' };
    }
    this.program = structuredClone(this.preview);
    // Ingest-Server nur, wenn er in den Einstellungen eingeschaltet ist (Standard: VDO.Ninja)
    if (config.ingest?.enabled && config.ingest.mediamtxApi)
      this.monitor = new MediaMtxMonitor(config.ingest.mediamtxApi, config.feeds);

    const speed = config.simulation?.speed ?? 6;
    this.format = def.create(config, {
      now: this.now,
      feeds: () => this.feeds,
      alert: (level, text, opts) => this.alert(level, text, opts),
      log: (kind, text) => this.addLog(kind, text),
      changed: () => this.changed(),
      simulation: this.simulation,
      simulationSpeed: speed,
    });
    this.restore();
    this.refreshFeedFlags();
    this.updateAudioFlags();
  }

  /** Profilbilder neu zuordnen (nachdem der Server welche geladen hat). */
  refreshAvatars(): void {
    let changed = false;
    for (const f of this.feeds) {
      const cfg = this.config.feeds.find((c) => c.id === f.id);
      const avatar = (cfg && this.deps.avatarUrl?.(cfg)) ?? null;
      if (avatar !== f.avatar) {
        f.avatar = avatar;
        changed = true;
      }
    }
    if (changed) this.changed();
  }

  // ---------------------------------------------------------------- Lifecycle

  start(): void {
    this.format.start();
    this.deps.obs.setSpec({
      feeds: this.config.feeds.map((f) => ({
        id: f.id,
        label: f.label,
        // YouTube-/Twitch-Seiten laufen in OBS über die eigene Player-Seite (nur das Video, mit Ton)
        source:
          f.source?.kind === 'browser' && needsPlayer(f.source.url)
            ? { kind: 'browser' as const, url: `${this.deps.publicUrl}/embed?url=${encodeURIComponent(f.source.url)}` }
            : f.source?.kind === 'browser'
              ? { kind: 'browser' as const, url: cleanVdoOutput(f.source.url) }
              : f.source,
        micUrl: f.mic?.url || undefined,
      })),
      overlayUrl: `${this.deps.publicUrl}/overlay.html?view=program`,
      backgroundUrl: `${this.deps.publicUrl}/overlay.html?view=background`,
      extraSources: this.config.obs?.extraSources ?? [],
      commentaryScene: this.commentary?.obsScene ?? null,
      layoutSources: [...new Set(this.layouts.flatMap((l) => l.obsSources ?? []))],
    });
    this.timers.push(setInterval(() => void this.pollFeeds(), 3000));
    this.timers.push(setInterval(() => this.expirePresence(), 10_000));
    this.timers.push(setInterval(() => this.autopilotTick(), 2000));
    this.timers.push(setInterval(() => this.emit('change'), 1000));
    this.addLog('system', `Produktion „${this.config.name}“ gestartet${this.simulation ? ' (Simulation)' : ''}`);
    void this.pollFeeds();
  }

  stop(): void {
    this.format.stop();
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    this.saveNow();
  }

  /** OBS ist (wieder) verbunden → aktuelles Programm und Audio übertragen. */
  async syncObs(): Promise<void> {
    const layout = this.layoutById(this.program.layoutId);
    if (!layout || !this.deps.obs.status.setupDone) return;
    // Kommentar-Szene noch nicht eingebettet (z. B. nachträglich eingerichtet) → automatisch nachholen
    const commentary = this.commentary;
    if (commentary && this.deps.obs.active && !this.deps.obs.hasProgramItem(commentary.obsScene)) {
      try {
        const notes = await this.deps.obs.setup();
        for (const n of notes) this.addLog('obs', n);
        if (this.deps.obs.hasProgramItem(commentary.obsScene)) {
          this.addLog('obs', `Kommentar-Szene „${commentary.obsScene}“ eingebettet`);
        }
      } catch (err) {
        this.obsError(err);
      }
    }
    await this.applyLevels();
    const updated = await this.deps.obs.syncSourceUrls().catch(() => [] as string[]);
    for (const name of updated) this.addLog('obs', `Adresse von „${name}“ aktualisiert`);
    await this.deps.obs.applyProgram(layout, this.program, this.hostBox(this.program)).catch((e) => this.obsError(e));
    await this.applyAudio();
  }

  /** Feste Kommentar-Szene aus der Konfiguration (null = nicht eingerichtet). */
  get commentary(): CommentaryInfo | null {
    const c = this.config.commentary;
    if (!c?.obsScene?.trim()) return null;
    const size = typeof c.size === 'number' ? Math.min(60, Math.max(10, c.size)) : 30;
    return { obsScene: c.obsScene.trim(), label: c.label?.trim() || 'Kommentar', size };
  }

  /** Wo das Kommentar-Bild in einer Belegung liegt (null = nicht sichtbar). */
  hostBox(comp: Composition): Rect | null {
    if (!this.commentary) return null;
    return compositionHostRect(
      this.layoutById(comp.layoutId),
      comp,
      this.commentary.size,
      this.graphics.ticker ? TICKER_RESERVE : 0,
    );
  }

  /** Erlaubter Slot-Inhalt: ein Feed der Produktion oder die Kommentar-Kamera (wenn eingerichtet). */
  private slotValue(fid: unknown): string | null {
    if (typeof fid !== 'string' || !fid) return null;
    if (fid === HOST_FEED_ID) return this.commentary ? fid : null;
    return this.feedById(fid) ? fid : null;
  }

  /** Kommentar-Kamera aus allen Slots nehmen (sie kann nur an einer Stelle im Bild sein). */
  private withoutHostSlot(comp: Composition): Composition {
    const slots = { ...comp.slots };
    for (const [k, v] of Object.entries(slots)) if (v === HOST_FEED_ID) slots[k] = null;
    return { ...comp, slots };
  }

  /** Kommentar-Einstellung prüfen; ohne eingerichtete Szene immer „aus“. */
  private cleanHost(host: unknown): HostPlacement | undefined {
    if (!this.commentary || !host || typeof host !== 'object') return undefined;
    const h = host as Partial<HostPlacement>;
    const mode = h.mode === 'pip' || h.mode === 'full' ? h.mode : 'off';
    const fallback = this.config.commentary?.corner ?? 'br';
    const corner =
      h.corner === 'bl' || h.corner === 'tl' || h.corner === 'tr' || h.corner === 'br' ? h.corner : fallback;
    return { mode, corner };
  }

  // ---------------------------------------------------------------- State

  layoutById(id: string): LayoutDef | undefined {
    return this.layouts.find((l) => l.id === id);
  }

  insights(): FeedInsight[] {
    return this.format.getInsights();
  }

  getState(): ProductionState {
    return {
      id: this.config.id,
      name: this.config.name,
      format: this.def.id,
      formatName: this.def.name,
      description: this.config.description ?? '',
      simulation: this.simulation,
      feeds: this.feeds,
      layouts: this.layouts,
      preview: this.preview,
      program: this.program,
      lastTakeAt: this.lastTakeAt,
      audioFollow: this.audioFollow,
      autopilot: this.autopilot,
      autopilotLayoutId: this.autopilotLayoutId,
      graphics: this.graphics,
      alerts: this.alerts,
      log: this.log.slice(-200),
      insights: this.insights(),
      formatState: this.format.getState(),
      commentary: this.commentary,
      branding: this.config.branding ?? {},
      stingerTake: this.stingerTake && !!this.config.branding?.stinger,
      stingerPlay: this.stingerPlay,
    };
  }

  /**
   * Take mit Stinger: Das Overlay spielt das Video, sobald es das Bild verdeckt, wird umgeschnitten
   * (Programm und Namensschilder wechseln im selben Moment).
   */
  private async stingerTakeNow(comp: Composition): Promise<void> {
    if (this.stingerPlay) throw new ActionError('Der Stinger läuft noch');
    const cutMs = this.config.branding?.stingerCutMs ?? 800;
    const play: StingerPlay = { id: ++this.stingerSeq, at: this.now(), cutMs };
    this.stingerPlay = play;
    this.changed();
    try {
      await new Promise((r) => setTimeout(r, cutMs));
      await this.take(comp, 'Take mit Stinger');
    } finally {
      // Video läuft gut 4 s; danach ist der nächste Stinger frei
      setTimeout(() => {
        if (this.stingerPlay?.id === play.id) {
          this.stingerPlay = null;
          this.changed();
        }
      }, 3500);
    }
  }

  getLog(): LogEntry[] {
    return this.log;
  }

  private changed(): void {
    this.emit('change');
    this.scheduleSave();
  }

  addLog(kind: string, text: string): void {
    this.log.push({ at: this.now(), kind, text });
    if (this.log.length > MAX_LOG) this.log.splice(0, this.log.length - MAX_LOG);
    this.changed();
  }

  alert(
    level: AlertLevel,
    text: string,
    opts: { feedId?: string; key?: string; cooldownMs?: number; marker?: boolean } = {},
  ): void {
    const now = this.now();
    if (opts.key) {
      const until = this.alertCooldown.get(opts.key);
      if (until && until > now) return;
      this.alertCooldown.set(opts.key, now + (opts.cooldownMs ?? 120_000));
    }
    this.alerts.unshift({ id: `a${++this.alertSeq}`, at: now, level, text, feedId: opts.feedId ?? null });
    if (this.alerts.length > MAX_ALERTS) this.alerts.length = MAX_ALERTS;
    this.addLog(`alarm:${level}`, text);
    if (opts.marker && this.config.twitch?.autoMarkers && this.deps.twitch.configured) {
      void this.deps.twitch.createMarker(text).catch(() => undefined);
    }
  }

  // ---------------------------------------------------------------- Feeds

  private async pollFeeds(): Promise<void> {
    let health: Map<string, FeedHealth> | null = null;
    const now = this.now();
    if (this.simulation) {
      health = new Map(
        this.feeds.map((f) => {
          const drop = this.simulatedDrops.get(f.id);
          const live = !(drop && drop > now);
          return [f.id, { live, bitrateKbps: live ? 4200 + Math.round(Math.random() * 1600) : null }];
        }),
      );
    } else if (this.monitor) {
      try {
        health = await this.monitor.poll(now);
      } catch (err) {
        this.alert('warning', `Ingest-Server nicht erreichbar: ${err instanceof Error ? err.message : err}`, {
          key: 'ingest-down',
          cooldownMs: 60_000,
        });
      }
    } else if (this.deps.obs.active) {
      const media = await this.deps.obs.mediaStatus();
      if (media.size > 0) {
        health = new Map([...media].map(([id, live]) => [id, { live, bitrateKbps: null }]));
      }
    }
    if (!health) return;
    let changed = false;
    for (const feed of this.feeds) {
      const h = health.get(feed.id);
      // Ohne Link bleibt er offline, auch wenn in OBS noch eine alte Quelle läuft
      if (!h || (feed.sourceKind === 'none' && !this.simulation)) continue;
      const status = h.live ? 'live' : 'offline';
      if (feed.status !== status) {
        const wasLive = feed.status === 'live';
        feed.status = status;
        changed = true;
        if (wasLive && status === 'offline') this.onFeedLost(feed);
        if (status === 'live' && wasLive === false && this.feedsKnown) {
          this.addLog('feed', `${feed.label} ist wieder da`);
        }
      }
      if (feed.bitrateKbps !== h.bitrateKbps) {
        feed.bitrateKbps = h.bitrateKbps;
        changed = true;
      }
    }
    this.feedsKnown = true;
    if (changed) this.changed();
  }

  private feedsKnown = false;

  /** Letzte Bild-Meldung der Regie je Feed (Server-Zeit) */
  private presenceAt = new Map<string, number>();
  /** Ohne neue Meldung gilt das Bild nach dieser Zeit wieder als unbekannt */
  static readonly PRESENCE_STALE_MS = 60_000;

  /** Bild-Meldungen, die zu alt sind, verfallen (z. B. Regie geschlossen). */
  private expirePresence(): void {
    const now = this.now();
    let changed = false;
    for (const f of this.feeds) {
      const at = this.presenceAt.get(f.id);
      if (at !== undefined && now - at > Production.PRESENCE_STALE_MS && f.video != null) {
        f.video = null;
        this.presenceAt.delete(f.id);
        changed = true;
      }
    }
    if (changed) this.changed();
  }

  /** Feed weg: Alarm, und falls er gesendet wird, sofort ersetzen. */
  private onFeedLost(feed: FeedState): void {
    const onProgram = Object.values(this.program.slots).includes(feed.id);
    this.alert(
      onProgram ? 'critical' : 'warning',
      `Feed verloren: ${feed.label}${onProgram ? ' (war auf Sendung)' : ''}`,
      {
        feedId: feed.id,
        key: `lost-${feed.id}`,
        cooldownMs: 30_000,
      },
    );
    if (!onProgram) return;
    const layout = this.layoutById(this.program.layoutId);
    const inProgram = new Set(feedsInComposition(this.program, layout));
    const replacement = this.insights()
      .filter((i) => !inProgram.has(i.feedId) && this.usable(i.feedId))
      .sort((a, b) => b.score - a.score)[0]?.feedId;
    const slotId = Object.entries(this.program.slots).find(([, f]) => f === feed.id)?.[0];
    let next: Composition;
    if (replacement && slotId) {
      next = assignFeed(this.program, slotId, replacement);
      this.addLog('failover', `${feed.label} ersetzt durch ${this.feedById(replacement)?.label}`);
    } else {
      const pause = this.layoutById('pause');
      next = pause ? emptyComposition(pause) : assignFeed(this.program, slotId ?? '', null);
      this.addLog('failover', `Kein Ersatz für ${feed.label} – Pausen-Layout`);
    }
    void this.take(next, 'Failover');
  }

  /**
   * Kann der Feed gesendet werden? „live“ sicher; „unbekannt“ bei Browser-Links (VDO.Ninja),
   * deren Signal sich nicht von außen prüfen lässt. Feeds ohne Signalquelle nie.
   */
  usable(id: string): boolean {
    const f = this.feedById(id);
    if (!f) return false;
    if (f.status === 'live') return true;
    return f.status === 'unknown' && f.sourceKind === 'browser';
  }

  feedById(id: string): FeedState | undefined {
    return this.feeds.find((f) => f.id === id);
  }

  private refreshFeedFlags(): void {
    const prog = new Set(Object.values(this.program.slots).filter(Boolean));
    const prev = new Set(Object.values(this.preview.slots).filter(Boolean));
    const now = this.now();
    for (const f of this.feeds) {
      const on = prog.has(f.id);
      if (on || f.onProgram) f.lastProgramAt = now;
      f.onProgram = on;
      f.inPreview = prev.has(f.id);
    }
  }

  // ---------------------------------------------------------------- Takes

  async take(comp: Composition = this.preview, reason = 'Take'): Promise<void> {
    const run = async () => {
      const layout = this.layoutById(comp.layoutId);
      if (!layout) throw new ActionError(`Unbekanntes Layout ${comp.layoutId}`);
      // Feeds, die gerade gehen, behalten ihr „zuletzt gesehen“
      this.refreshFeedFlags();
      const wasFull = hostOf(this.program).mode === 'full';
      this.program = structuredClone(comp);
      this.miniBoardForHost(wasFull, hostOf(this.program).mode === 'full');
      this.lastTakeAt = this.now();
      this.refreshFeedFlags();
      const host = hostOf(this.program);
      const names =
        host.mode === 'full'
          ? ''
          : layout.slots
              .map((sl) => this.program.slots[sl.id])
              .filter((id): id is string => !!id)
              .map((id) => (id === HOST_FEED_ID ? 'Kommentar' : (this.feedById(id)?.label ?? id)))
              .join(', ');
      const what =
        host.mode === 'full'
          ? 'Kommentar im Vollbild'
          : `${layout.name}${names ? ` – ${names}` : ''}${host.mode === 'pip' ? ' + Kommentar-Overlay' : ''}`;
      this.addLog('take', `${reason}: ${what}`);
      try {
        await this.deps.obs.applyProgram(layout, this.program, this.hostBox(this.program));
      } catch (err) {
        this.obsError(err);
      }
      await this.applyAudio();
    };
    this.takeInFlight = this.takeInFlight.then(run, run);
    return this.takeInFlight;
  }

  /** Mini-Tabelle und Kommentatoren-Bauchbinde vor dem Kommentar-Vollbild (beim Zurückschalten wiederhergestellt) */
  private miniBoardBeforeHost: boolean | null = null;
  private hostNamesBeforeHost: boolean | null = null;

  /**
   * Kommentar-Vollbild: Die Mini-Tabelle geht beim Umschalten aus (unten stehen dann die Namen der
   * Kommentatoren) und lässt sich über den Mini-Tabellen-Knopf dazuholen. Zurück bei den Runnern gilt wieder
   * der Stand von vorher.
   */
  private miniBoardForHost(wasFull: boolean, isFull: boolean): void {
    if (!wasFull && isFull) {
      // Im Vollbild: Namen der Kommentatoren unten, Mini-Tabelle aus
      this.miniBoardBeforeHost = this.graphics.miniBoard;
      this.hostNamesBeforeHost = !!this.graphics.hostNames;
      this.graphics = { ...this.graphics, miniBoard: false, hostNames: true };
    } else if (wasFull && !isFull) {
      if (this.miniBoardBeforeHost !== null) this.graphics = { ...this.graphics, miniBoard: this.miniBoardBeforeHost };
      if (this.hostNamesBeforeHost !== null) this.graphics = { ...this.graphics, hostNames: this.hostNamesBeforeHost };
      this.miniBoardBeforeHost = null;
      this.hostNamesBeforeHost = null;
    }
  }

  private obsError(err: unknown): void {
    this.alert('warning', `OBS: ${err instanceof Error ? err.message : String(err)}`, {
      key: 'obs-error',
      cooldownMs: 15_000,
    });
  }

  private async applyAudio(): Promise<void> {
    const { game } = this.updateAudioFlags();
    await this.applyCommentaryAudio();
    await this.applyMics();
    // „Ton folgt Bild“ aus: Spielton bleibt, wie er in OBS eingestellt ist
    if (!this.audioFollow) return;
    await this.deps.obs.setAudible(game).catch((e) => this.obsError(e));
  }

  /** Zuletzt gefundene Ton-Quellen der Kommentar-Szene (nur fürs Protokoll) */
  private commentaryAudioNames = '';

  /**
   * Kommentar-Ton: in jeder Szene hörbar und per Ducking über Spielton und Runner-Mikros – nur in
   * Starting Soon und Pause stumm.
   */
  private async applyCommentaryAudio(): Promise<void> {
    if (!this.commentary || !this.deps.obs.active) return;
    // Kommentar ist in jeder Szene zu hören (auch ohne Kamera im Bild) – außer in Starting Soon und Pause
    const layout = this.layoutById(this.program.layoutId);
    const onAir = hostOf(this.program).mode === 'full' || (!!layout && layout.slots.length > 0);
    const audio = this.config.audio ?? {};
    try {
      const sources = await this.deps.obs.setCommentaryAudio(onAir, {
        db: audio.commentaryDb ?? DEFAULT_COMMENTARY_DB,
        duck: audio.duck !== false,
      });
      const names = sources.join(', ');
      if (names !== this.commentaryAudioNames) {
        this.commentaryAudioNames = names;
        this.addLog(
          'audio',
          names
            ? `Kommentar-Ton: ${names}`
            : `Kommentar-Szene „${this.commentary.obsScene}“ hat keine Ton-Quelle – Kommentar bleibt stumm`,
        );
      }
    } catch (err) {
      this.obsError(err);
    }
  }

  /** Runner-Mikros öffnen/schließen: Automatik folgt dem Programmbild, feste Einstellungen gehen vor. */
  private async applyMics(): Promise<void> {
    const { mics } = this.updateAudioFlags();
    this.changed();
    if (!this.feeds.some((f) => f.mic)) return;
    await this.deps.obs.setMics(mics).catch((e) => this.obsError(e));
  }

  /** Spielton und Mikro je Runner aus Programmbild und Modi berechnen (ohne OBS). */
  private updateAudioFlags(): { game: Set<string>; mics: Set<string> } {
    const layout = this.layoutById(this.program.layoutId);
    const withMic = this.feeds.filter((f) => f.mic);
    const mics = audibleFeeds(
      layout,
      this.program,
      withMic.map((f) => f.id),
      this.micModes,
    );
    const game = audibleFeeds(
      layout,
      this.program,
      this.feeds.map((f) => f.id),
      this.gameModes,
    );
    for (const f of withMic) f.mic = { mode: this.micModes.get(f.id) ?? 'auto', open: mics.has(f.id) };
    for (const f of this.feeds) f.game = { mode: this.gameModes.get(f.id) ?? 'auto', open: game.has(f.id) };
    return { game, mics };
  }

  /** Pegel von Spielton und Runner-Mikros in OBS setzen. */
  private async applyLevels(): Promise<void> {
    await this.deps.obs
      .setLevels(this.config.audio?.gameDb ?? DEFAULT_GAME_DB, this.config.audio?.micDb ?? DEFAULT_MIC_DB)
      .catch((e) => this.obsError(e));
  }

  private autopilotTick(): void {
    if (!this.autopilot) return;
    // Kommentar im Vollbild hat Vorrang – der Autopilot schneidet erst wieder, wenn die Regie zurückschaltet
    if (hostOf(this.program).mode === 'full') return;
    const next = decideAutopilot({
      insights: this.insights(),
      liveFeedIds: new Set(this.feeds.filter((f) => this.usable(f.id)).map((f) => f.id)),
      program: this.program,
      layouts: this.layouts,
      layoutId: this.autopilotLayoutId,
      now: this.now(),
      lastTakeAt: this.lastTakeAt,
      minHoldMs: (this.config.autopilot?.minHoldSec ?? 40) * 1000,
    });
    if (!next) return;
    if (this.program.host) next.host = { ...this.program.host };
    this.preview = structuredClone(next);
    void this.take(next, 'Autopilot');
  }

  // ---------------------------------------------------------------- Actions

  async handleAction(action: string, payload: unknown): Promise<void> {
    const p = (payload ?? {}) as Record<string, unknown>;
    const str = (key: string): string => {
      const v = p[key];
      if (typeof v !== 'string' || !v) throw new ActionError(`Parameter "${key}" fehlt`);
      return v;
    };

    if (action === 'format.stats.reset') {
      // Vorher sichern – falls doch etwas gebraucht wird
      const backup = this.backupData();
      if (backup) this.addLog('system', `Sicherung vor dem Zurücksetzen: ${backup}`);
    }
    if (action.startsWith('format.')) {
      this.format.handleAction(action.slice('format.'.length), payload);
      this.saveNow();
      this.changed();
      return;
    }

    switch (action) {
      case 'preview.layout': {
        const to = this.layoutById(str('layoutId'));
        if (!to) throw new ActionError('Unbekanntes Layout');
        this.preview = switchLayout(this.preview, this.layoutById(this.preview.layoutId), to);
        if (to.hostSlot) {
          // Alle übrigen Runner außen herum auffüllen
          const used = new Set(Object.values(this.preview.slots));
          const rest = this.feeds.filter((f) => !used.has(f.id)).map((f) => f.id);
          const slots = { ...this.preview.slots };
          for (const slot of to.slots) {
            if (slot.id !== to.hostSlot && !slots[slot.id]) slots[slot.id] = rest.shift() ?? null;
          }
          this.preview = { ...this.preview, slots };
        }
        break;
      }
      case 'preview.assign': {
        const feedId = p.feedId === null ? null : str('feedId');
        if (feedId && !this.slotValue(feedId)) {
          throw new ActionError(
            feedId === HOST_FEED_ID
              ? 'Keine Kommentar-Szene eingerichtet (Einstellungen → Produktion)'
              : 'Unbekannter Feed',
          );
        }
        const fixed = this.layoutById(this.preview.layoutId)?.hostSlot;
        if (fixed && (str('slotId') === fixed || feedId === HOST_FEED_ID)) {
          throw new ActionError('In diesem Layout sitzt der Kommentar fest in der Mitte');
        }
        this.preview = assignFeed(this.preview, str('slotId'), feedId);
        // Kamera im Slot ersetzt Overlay/Vollbild
        if (feedId === HOST_FEED_ID && this.preview.host && this.preview.host.mode !== 'off') {
          this.preview = { ...this.preview, host: { ...this.preview.host, mode: 'off' } };
        }
        break;
      }
      case 'preview.set': {
        const comp = p.composition as Composition | undefined;
        if (!comp || !this.layoutById(comp.layoutId)) throw new ActionError('Ungültige Belegung');
        const layout = this.layoutById(comp.layoutId)!;
        const clean = emptyComposition(layout);
        for (const slot of layout.slots) {
          clean.slots[slot.id] = slot.id === layout.hostSlot ? HOST_FEED_ID : this.slotValue(comp.slots?.[slot.id]);
        }
        const host = this.cleanHost(comp.host ?? this.preview.host);
        if (host) clean.host = host;
        this.preview = clean;
        break;
      }
      case 'preview.host': {
        if (!this.commentary) throw new ActionError('Keine Kommentar-Szene eingerichtet (Einstellungen → Produktion)');
        const current = hostOf(this.preview);
        const host = this.cleanHost({ ...current, ...p }) ?? { mode: 'off', corner: current.corner };
        const fixedHost = !!this.layoutById(this.preview.layoutId)?.hostSlot;
        if (fixedHost && host.mode === 'pip') {
          throw new ActionError('In diesem Layout sitzt der Kommentar fest in der Mitte');
        }
        // Overlay/Vollbild holt die Kamera aus einem Slot heraus (außer sie sitzt dort fest)
        const base = host.mode !== 'off' && !fixedHost ? this.withoutHostSlot(this.preview) : this.preview;
        this.preview = { ...base, host };
        break;
      }
      case 'host.take': {
        // Kommentar-Modus direkt aufs Programm, Runner-Belegung bleibt
        if (!this.commentary) throw new ActionError('Keine Kommentar-Szene eingerichtet (Einstellungen → Produktion)');
        const host = this.cleanHost({ ...hostOf(this.program), ...p }) ?? { mode: 'off', corner: 'br' };
        const program = host.mode !== 'off' ? this.withoutHostSlot(this.program) : this.program;
        const next = { ...structuredClone(program), host };
        this.preview = { ...this.preview, host: { ...host } };
        await this.take(next, 'Kommentar');
        break;
      }
      case 'preview.fromProgram':
        this.preview = structuredClone(this.program);
        break;
      case 'take':
        if (this.stingerTake && this.config.branding?.stinger) await this.stingerTakeNow(structuredClone(this.preview));
        else await this.take(this.preview, 'Take');
        break;
      case 'stinger.enabled':
        this.stingerTake = !!p.enabled;
        this.addLog('graphics', this.stingerTake ? 'Take mit Stinger-Transition' : 'Take ohne Stinger');
        break;
      case 'cut': {
        // Direktschnitt eines Feeds in den Hauptslot des aktuellen Programms
        const feedId = str('feedId');
        const layout = this.layoutById(this.program.layoutId);
        const first = layout?.slots[0]?.id;
        if (!first) throw new ActionError('Aktuelles Layout hat keine Slots');
        const next = assignFeed(this.program, first, feedId);
        // Aus dem Kommentar-Vollbild zurück auf den Runner
        if (next.host?.mode === 'full') next.host = { ...next.host, mode: 'off' };
        await this.take(next, 'Direktschnitt');
        break;
      }
      case 'mic': {
        const feed = this.feeds.find((f) => f.id === p.feedId);
        if (!feed?.mic) throw new ActionError('Für diesen Runner ist kein Mikro hinterlegt');
        if (!MIC_MODES.includes(p.mode as MicMode)) throw new ActionError('Unbekannter Mikro-Modus');
        if (p.mode === 'auto') this.micModes.delete(feed.id);
        else this.micModes.set(feed.id, p.mode as MicMode);
        await this.applyMics();
        const label = { auto: 'Automatik', on: 'an, solange im Bild', off: 'aus' }[p.mode as MicMode];
        this.addLog('audio', `Mikro ${feed.label}: ${label}`);
        break;
      }
      case 'game': {
        const feed = this.feeds.find((f) => f.id === p.feedId);
        if (!feed) throw new ActionError(`Unbekannter Feed "${String(p.feedId)}"`);
        if (!MIC_MODES.includes(p.mode as MicMode)) throw new ActionError('Unbekannter Ton-Modus');
        if (p.mode === 'auto') this.gameModes.delete(feed.id);
        else this.gameModes.set(feed.id, p.mode as MicMode);
        await this.applyAudio();
        const label = { auto: 'Automatik', on: 'an, solange im Bild', off: 'aus' }[p.mode as MicMode];
        this.addLog('audio', `Spielton ${feed.label}: ${label}`);
        break;
      }
      case 'audio.auto':
        this.micModes.clear();
        this.gameModes.clear();
        await this.applyAudio();
        this.addLog('audio', 'Spielton und Mikros aller Runner auf Automatik');
        break;
      case 'mics.auto':
        this.micModes.clear();
        await this.applyMics();
        this.addLog('audio', 'Alle Runner-Mikros auf Automatik');
        break;
      case 'audioFollow':
        this.audioFollow = !!p.enabled;
        await this.applyAudio();
        this.addLog('audio', `Audio-Follow ${this.audioFollow ? 'an' : 'aus'}`);
        break;
      case 'autopilot':
        this.autopilot = !!p.enabled;
        if (typeof p.layoutId === 'string' && this.layoutById(p.layoutId)) this.autopilotLayoutId = p.layoutId;
        this.addLog('autopilot', `Autopilot ${this.autopilot ? 'an' : 'aus'}`);
        break;
      case 'graphics': {
        const patch = (p.patch ?? {}) as Partial<GraphicsState>;
        if (
          patch.ticker !== undefined &&
          patch.ticker !== this.graphics.ticker &&
          hostOf(this.program).mode === 'pip'
        ) {
          // Kommentar-Overlay macht dem Ticker Platz bzw. rutscht wieder nach unten
          queueMicrotask(() => void this.syncObs());
        }
        if (typeof patch.boardFull === 'boolean' && patch.boardFull !== this.graphics.boardFull) {
          this.addLog(
            'graphics',
            patch.boardFull ? 'Tabelle im Vollbild eingeblendet' : 'Vollbild-Tabelle ausgeblendet',
          );
        }
        if (typeof patch.miniBoard === 'boolean' && patch.miniBoard !== this.graphics.miniBoard) {
          this.addLog('graphics', patch.miniBoard ? 'Mini-Tabelle eingeblendet' : 'Mini-Tabelle ausgeblendet');
        }
        if (patch.rules !== undefined) {
          const n = patch.rules === null ? null : Number(patch.rules);
          patch.rules = n === null || !Number.isFinite(n) ? null : Math.max(0, Math.min(19, Math.round(n)));
          if (patch.rules !== (this.graphics.rules ?? null)) {
            this.addLog('graphics', patch.rules === null ? 'Regeln ausgeblendet' : `Regeln: Folie ${patch.rules + 1}`);
          }
        }
        if (typeof patch.hostNames === 'boolean' && patch.hostNames !== !!this.graphics.hostNames) {
          this.addLog(
            'graphics',
            patch.hostNames ? 'Bauchbinde Kommentatoren eingeblendet' : 'Bauchbinde Kommentatoren ausgeblendet',
          );
        }
        if (typeof patch.soloStats === 'boolean' && patch.soloStats !== this.graphics.soloStats) {
          this.addLog('graphics', patch.soloStats ? 'Solo-Stats eingeblendet' : 'Solo-Stats ausgeblendet');
        }
        this.graphics = {
          ...this.graphics,
          ...patch,
          lowerThird: { ...this.graphics.lowerThird, ...(patch.lowerThird ?? {}) },
        };
        break;
      }
      case 'alert.dismiss':
        this.alerts = this.alerts.filter((a) => a.id !== p.id);
        break;
      case 'alerts.clear':
        this.alerts = [];
        break;
      case 'marker': {
        const text = typeof p.text === 'string' && p.text.trim() ? p.text.trim() : 'Highlight';
        this.addLog('marker', text);
        if (this.deps.twitch.configured) {
          await this.deps.twitch
            .createMarker(text)
            .catch((err) =>
              this.alert('warning', `Twitch-Marker fehlgeschlagen: ${err instanceof Error ? err.message : err}`),
            );
        }
        break;
      }
      case 'twitch.title': {
        const title = str('title');
        await this.deps.twitch.setTitle(title);
        this.addLog('twitch', `Titel: ${title}`);
        break;
      }
      case 'feed.presence': {
        // Regie meldet, ob vom Browser-Link (VDO.Ninja) Bild ankommt
        if (this.simulation) break;
        const feed = this.feedById(str('feedId'));
        if (!feed) throw new ActionError('Unbekannter Feed');
        const video = !!p.connected;
        this.presenceAt.set(feed.id, this.now());
        if (feed.video !== video) {
          if (feed.video != null) this.addLog('feed', `${feed.label}: ${video ? 'Bild kommt an' : 'kein Bild mehr'}`);
          feed.video = video;
        }
        break;
      }
      case 'feed.simulateDrop': {
        if (!this.simulation) throw new ActionError('Nur im Simulationsmodus');
        this.simulatedDrops.set(str('feedId'), this.now() + 15_000);
        void this.pollFeeds();
        break;
      }
      default:
        throw new ActionError(`Unbekannte Aktion "${action}"`);
    }
    this.refreshFeedFlags();
    this.changed();
  }

  ingest(feedId: string, data: unknown): void {
    const feed = this.feeds.find((f) => f.id === feedId);
    if (!feed) throw new ActionError(`Unbekannter Feed "${feedId}"`);
    // Lebenszeichen des Relays ohne LiveSplit: nur für die Statusseite merken
    const heartbeat = !!data && typeof data === 'object' && (data as Record<string, unknown>).livesplit === false;
    if (!heartbeat) {
      if (!this.format.ingest) throw new ActionError('Dieses Format nimmt keine externen Daten an');
      this.format.ingest(feedId, data);
    }
    feed.relay = { at: this.now(), livesplit: !heartbeat };
    this.changed();
  }

  // ---------------------------------------------------------------- Persistence

  /** Simulation und Echtbetrieb speichern getrennt – simulierte Runs landen nie in den echten Event-Daten. */
  private get dataFile(): string {
    return join(DATA_DIR, `${this.config.id}${this.simulation ? '.simulation' : ''}.json`);
  }

  private scheduleSave(): void {
    if (this.deps.persist === false || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 2000);
  }

  /** Kopie der Event-Daten unter data/backups/; liefert den Dateinamen oder null. */
  private backupData(): string | null {
    if (this.deps.persist === false || !existsSync(this.dataFile)) return null;
    try {
      const stamp = new Date(this.now()).toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const name = `${this.config.id}${this.simulation ? '.simulation' : ''}-${stamp}.json`;
      mkdirSync(join(DATA_DIR, 'backups'), { recursive: true });
      copyFileSync(this.dataFile, join(DATA_DIR, 'backups', name));
      return `data/backups/${name}`;
    } catch (err) {
      console.error('Sicherung fehlgeschlagen:', err);
      return null;
    }
  }

  saveNow(): void {
    if (this.deps.persist === false) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const data: Persisted = {
      preview: this.preview,
      program: this.program,
      audioFollow: this.audioFollow,
      stingerTake: this.stingerTake,
      autopilot: this.autopilot,
      autopilotLayoutId: this.autopilotLayoutId,
      graphics: this.graphics,
      log: this.log,
      micModes: Object.fromEntries(this.micModes),
      gameModes: Object.fromEntries(this.gameModes),
      lastProgramAt: Object.fromEntries(
        this.feeds.filter((f) => f.lastProgramAt).map((f) => [f.id, f.lastProgramAt as number]),
      ),
      format: this.format.serialize(),
    };
    try {
      mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${this.dataFile}.tmp`;
      writeFileSync(tmp, JSON.stringify(data));
      renameSync(tmp, this.dataFile);
    } catch (err) {
      console.error('Speichern fehlgeschlagen:', err);
    }
  }

  /** Belegung an aktuelle Layouts und Feeds anpassen (nach Änderungen in den Einstellungen). */
  private sanitize(c?: Composition): Composition | null {
    const layout = c ? this.layoutById(c.layoutId) : undefined;
    if (!c || !layout) return null;
    const clean = emptyComposition(layout);
    for (const slot of layout.slots) {
      clean.slots[slot.id] = this.slotValue(c.slots?.[slot.id]);
    }
    const host = this.cleanHost(c.host ?? {});
    if (host) clean.host = host;
    return clean;
  }

  private restore(): void {
    if (this.deps.persist === false || !existsSync(this.dataFile)) return;
    try {
      const data = JSON.parse(readFileSync(this.dataFile, 'utf8')) as Persisted;
      const preview = this.sanitize(data.preview);
      const program = this.sanitize(data.program);
      if (preview) this.preview = preview;
      if (program) this.program = program;
      if (typeof data.audioFollow === 'boolean') this.audioFollow = data.audioFollow;
      if (typeof data.stingerTake === 'boolean') this.stingerTake = data.stingerTake;
      for (const [id, mode] of Object.entries(data.gameModes ?? {})) {
        if (MIC_MODES.includes(mode) && mode !== 'auto' && this.feeds.some((f) => f.id === id))
          this.gameModes.set(id, mode);
      }
      for (const [id, mode] of Object.entries(data.micModes ?? {})) {
        if (MIC_MODES.includes(mode) && mode !== 'auto' && this.feeds.some((f) => f.id === id && f.mic))
          this.micModes.set(id, mode);
      }
      if (typeof data.autopilotLayoutId === 'string') this.autopilotLayoutId = data.autopilotLayoutId;
      // Autopilot startet aus Sicherheitsgründen immer aus.
      // Vollbild-Tabelle startet nie eingeblendet
      if (data.graphics) this.graphics = { ...this.graphics, ...data.graphics, boardFull: false, rules: null };
      if (Array.isArray(data.log)) this.log = data.log.slice(-MAX_LOG);
      for (const f of this.feeds) f.lastProgramAt = data.lastProgramAt?.[f.id] ?? null;
      if (data.format !== undefined) this.format.restore(data.format);
    } catch (err) {
      console.error(`Gespeicherter Zustand für ${this.config.id} unlesbar:`, err);
    }
  }
}

/**
 * VDO.Ninja ohne Hinweise und Ladeanzeige: Ohne Signal bleibt die Quelle in OBS durchsichtig,
 * dann ist das Offline-Bild darunter zu sehen.
 */
export function cleanVdoOutput(url: string): string {
  try {
    const u = new URL(url);
    if (!/(^|\.)(vdo|obs)\.ninja$/i.test(u.hostname) || u.searchParams.has('cleanoutput')) return url;
    return `${url}${u.search ? '&' : '?'}cleanoutput`;
  } catch {
    return url;
  }
}
