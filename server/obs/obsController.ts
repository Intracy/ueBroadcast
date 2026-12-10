import { EventEmitter } from 'node:events';
import OBSWebSocket, { EventSubscription } from 'obs-websocket-js/json';
import type { AudioLevels, Composition, LayoutDef, ObsStatus, SlotDef } from '../../shared/types';
import { slotTransform } from '../core/layouts';
import type { Rect } from '../../shared/host';

export const SCENE_A = 'ueB Programm A';
export const SCENE_B = 'ueB Programm B';
export const OVERLAY_INPUT = 'ueB Overlay';
/** Event-Hintergrund mit Logo, ganz unten in den Programm-Szenen */
export const BACKGROUND_INPUT = 'ueB Hintergrund';
export const feedInputName = (feedId: string) => `ueB Feed ${feedId}`;
/** Mikrofon eines Runners (VDO.Ninja, nur Ton) */
export const micInputName = (feedId: string) => `ueB Mikro ${feedId}`;
/** Szene mit allen Runner-Mikros; liegt außerhalb des Bildes in beiden Programm-Szenen */
export const MIC_SCENE = 'ueB Mikros';

export interface ObsFeedSpec {
  id: string;
  label: string;
  source?: { kind: 'media' | 'browser'; url: string };
  /** Mikrofon-Link (Browserquelle, nur Ton) */
  micUrl?: string;
}

export interface ObsSetupSpec {
  feeds: ObsFeedSpec[];
  overlayUrl: string;
  /** Hintergrund-Seite (Event-Design, Logo in der freien Fläche); leer = keine Hintergrund-Ebene */
  backgroundUrl?: string;
  extraSources: string[];
  /** Name der festen Kommentar-Szene in OBS (wird in die Programm-Szenen eingebettet) */
  commentaryScene?: string | null;
  /** Eigene OBS-Quellen, die nur in bestimmten Layouts zu sehen sind (siehe LayoutDef.obsSources) */
  layoutSources?: string[];
}

type Req = { requestType: string; requestData?: Record<string, unknown> };

type Tracks = Record<string, boolean>;
/** Leere Seite für Browserquellen ohne Link: durchsichtig und stumm */
const BLANK_URL = 'about:blank';
const TRACK_KEYS = ['1', '2', '3', '4', '5', '6'];
/** Keine Audiospur: Die Quelle ist in OBS weiter aktiv (mit Pegel), aber nicht in Stream oder Aufnahme. */
const NO_TRACKS: Tracks = Object.fromEntries(TRACK_KEYS.map((k) => [k, false]));
const ALL_TRACKS: Tracks = Object.fromEntries(TRACK_KEYS.map((k) => [k, true]));
const hasTrack = (t: Tracks | undefined): t is Tracks => !!t && TRACK_KEYS.some((k) => t[k]);

/** „OBS einrichten“ mit einzelnen fehlgeschlagenen Schritten */
export class ObsSetupError extends Error {
  constructor(
    readonly problems: string[],
    readonly notes: string[],
  ) {
    super(
      `OBS eingerichtet, aber ${problems.length === 1 ? 'ein Schritt' : `${problems.length} Schritte`} fehlgeschlagen – ${problems.join(' · ')}`,
    );
  }
}

interface MeterInput {
  inputName?: string;
  /** je Kanal [Magnitude, Spitze, Eingangsspitze] als Faktor 0–1 */
  inputLevelsMul?: number[][];
}

/** Name des Ducking-Filters (Kompressor mit Sidechain auf den Kommentar) auf Spielton und Runner-Mikros */
export const DUCK_FILTER = 'ueB Ducking';

/**
 * Quellenarten ohne Kommentar-Ton: Kameras/Videogeräte, Bilder, Texte, Bildschirmaufnahmen. Alles andere in der
 * Kommentar-Szene (Audio-Eingänge, Browserquellen z. B. VDO.Ninja, Medien) gilt als Kommentar-Ton.
 */
const NON_COMMENTARY_AUDIO =
  /^(av_capture_input|macos-avcapture|dshow_input|v4l2_input|decklink|image_source|color_source|text_|slideshow|monitor_capture|display_capture|window_capture|screen_capture|game_capture|xshm|xcomposite|syphon)/;

/** Reine Tonquellen (kein Bild) */
const AUDIO_ONLY = /(coreaudio|wasapi|pulse|alsa|jack|sck_audio|audio_capture|audio_input|audio_output)/;

/**
 * Kompressor für das Ducking: Sobald der Kommentar spricht, gehen Spielton und Runner-Mikros deutlich zurück
 * (bei normaler Sprechlautstärke etwa 8–10 dB), danach in knapp einer halben Sekunde wieder hoch.
 */
export const duckSettings = (sidechain: string) => ({
  ratio: 4,
  threshold: -30,
  attack_time: 10,
  release_time: 450,
  output_gain: 0,
  sidechain_source: sidechain,
});

/**
 * Parkposition der Kommentar-Szene, wenn sie nicht im Bild ist: volle Größe, aber komplett rechts neben
 * der Leinwand. Sie bleibt eingeschaltet (Kamera läuft), erscheint aber weder im Programm noch im Stream.
 */
export function parkedTransform(width: number, height: number) {
  return { ...slotTransform({ x: 0, y: 0, w: 1, h: 1 }, width, height), positionX: width * 2 };
}

/**
 * Steuert OBS über obs-websocket v5.
 *
 * Prinzip: Zwei Szenen („ueB Programm A/B“) enthalten jeweils alle Feeds und das Overlay.
 * Beim Take wird die gerade nicht gesendete Szene mit dem neuen Layout belegt und
 * dann übergeblendet. Die Feeds bleiben dauerhaft geladen – kein Nachladen beim Umschnitt.
 *
 * Ohne OBS_URL läuft der Controller im Simulationsmodus und tut nichts.
 */
export class ObsController extends EventEmitter {
  status: ObsStatus;
  private obs: OBSWebSocket | null = null;
  private spec: ObsSetupSpec | null = null;
  private canvas = { width: 1920, height: 1080 };
  private itemIds = new Map<string, number>();
  /** Quellen, auf denen der Ducking-Filter schon liegt (je Verbindung neu geprüft) */
  private duckFilters = new Map<string, string>();
  /** Audiospuren, auf denen eine Runner-Quelle zu hören ist, wenn sie offen ist (aus OBS übernommen). */
  private onTracks = new Map<string, Tracks>();
  /** Layout-Quellen, die schon als fehlend gemeldet wurden (nicht bei jedem Take erneut) */
  private missingLayoutSources = new Set<string>();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(
    private url: string | null,
    private password?: string,
  ) {
    super();
    this.status = {
      mode: url ? 'obs' : 'simulation',
      connected: false,
      url,
      studioMode: false,
      programScene: null,
      setupDone: false,
      virtualCam: false,
      error: null,
    };
  }

  get active(): boolean {
    return this.status.mode === 'obs' && this.status.connected;
  }

  start(): void {
    if (!this.url) return;
    this.stopped = false;
    void this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    await this.obs?.disconnect().catch(() => undefined);
  }

  /** Aktuelle Vorgaben der Produktion (Feeds, Overlay …) – auch für das OBS-Preset */
  get currentSpec(): ObsSetupSpec | null {
    return this.spec;
  }

  setSpec(spec: ObsSetupSpec): void {
    this.spec = spec;
    if (this.active) {
      void this.refresh().catch((e) => this.fail(e));
      void this.ensureVirtualCam();
    }
  }

  async reconnect(): Promise<void> {
    if (!this.url) return;
    await this.obs?.disconnect().catch(() => undefined);
    await this.connect();
  }

  /** Neue Verbindungsdaten übernehmen (leere URL = Simulationsmodus) und neu verbinden. */
  async configure(url: string | null, password?: string): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const old = this.obs;
    this.obs = null;
    await old?.disconnect().catch(() => undefined);
    this.url = url;
    this.password = password;
    this.itemIds.clear();
    this.onTracks.clear();
    this.update({
      mode: url ? 'obs' : 'simulation',
      connected: false,
      url,
      studioMode: false,
      programScene: null,
      setupDone: false,
      virtualCam: false,
      error: null,
    });
    if (!url) return;
    this.stopped = false;
    await this.connect();
  }

  private update(patch: Partial<ObsStatus>): void {
    this.status = { ...this.status, ...patch };
    this.emit('status', this.status);
  }

  private fail(err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    this.update({ error: message });
    this.emit('log', `OBS: ${message}`);
  }

  private async connect(): Promise<void> {
    if (!this.url || this.stopped) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const obs = new OBSWebSocket();
    this.obs = obs;
    this.duckFilters.clear();
    obs.on('ConnectionClosed', () => {
      if (this.obs !== obs) return;
      this.update({ connected: false, virtualCam: false });
      this.scheduleReconnect();
    });
    obs.on('CurrentProgramSceneChanged', (e) => this.update({ programScene: e.sceneName }));
    obs.on('StudioModeStateChanged', (e) => this.update({ studioMode: e.studioModeEnabled }));
    obs.on('VirtualcamStateChanged', (e) => this.update({ virtualCam: e.outputActive }));
    obs.on('SceneItemCreated', () => void this.cacheItems().catch(() => undefined));
    obs.on('SceneItemRemoved', () => void this.cacheItems().catch(() => undefined));
    // Pegel aller Quellen (OBS schickt sie ~20× pro Sekunde): Spielton und Mikro der Runner für die Regie
    obs.on('InputVolumeMeters', (e) => this.onMeters(e.inputs as unknown as MeterInput[]));
    try {
      await obs.connect(this.url, this.password, {
        eventSubscriptions: EventSubscription.All | EventSubscription.InputVolumeMeters,
      });
      this.update({ connected: true, error: null });
      this.emit('log', `OBS verbunden (${this.url})`);
      await this.refresh();
      // Overlay frisch laden: Die Browserquelle hält sonst eine ältere Version der Grafik im Speicher
      await this.reloadOverlay();
      await this.ensureVirtualCam();
      this.emit('connected');
    } catch (err) {
      this.update({ connected: false, error: err instanceof Error ? err.message : String(err) });
      this.scheduleReconnect();
    }
  }

  private lastMeters = 0;

  /** OBS-Pegel → je Runner Spielton/Mikro in dB (Spitze über alle Kanäle), höchstens 10× pro Sekunde. */
  private onMeters(inputs: MeterInput[]): void {
    const now = Date.now();
    if (now - this.lastMeters < 100) return;
    this.lastMeters = now;
    const levels: AudioLevels = {};
    for (const input of inputs ?? []) {
      const m = /^ueB (Feed|Mikro) (.+)$/.exec(input.inputName ?? '');
      if (!m) continue;
      const peak = Math.max(0, ...(input.inputLevelsMul ?? []).map((ch) => Number(ch?.[1]) || 0));
      const db = peak > 0 ? Math.max(-60, 20 * Math.log10(peak)) : -60;
      const entry = (levels[m[2]] ??= { game: null, mic: null });
      if (m[1] === 'Feed') entry.game = Math.round(db * 10) / 10;
      else entry.mic = Math.round(db * 10) / 10;
    }
    this.emit('levels', levels);
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, 3000);
  }

  private call<T = Record<string, unknown>>(requestType: string, requestData?: Record<string, unknown>): Promise<T> {
    if (!this.obs) throw new Error('OBS nicht verbunden');
    // obs-websocket-js ist streng typisiert; hier generisch für alle Requests (Methode an die Instanz binden!).
    const call = this.obs.call.bind(this.obs) as unknown as (t: string, d?: Record<string, unknown>) => Promise<T>;
    return call(requestType, requestData);
  }

  private async batch(requests: Req[]): Promise<void> {
    if (!this.obs || requests.length === 0) return;
    const callBatch = this.obs.callBatch.bind(this.obs) as unknown as (r: Req[]) => Promise<unknown[]>;
    const results = (await callBatch(requests)) as Array<{
      requestStatus?: { result: boolean; comment?: string };
    }>;
    const failed = results.find((r) => r.requestStatus && !r.requestStatus.result);
    if (failed) throw new Error(failed.requestStatus?.comment ?? 'OBS-Anfrage fehlgeschlagen');
  }

  /**
   * Runner ohne Link: Quellen, die in OBS noch von früher stehen (z. B. ein Test-Video), leeren – sonst laufen
   * Bild und Ton weiter. Eine leere Browserquelle ist durchsichtig, darunter liegt das Offline-Bild des Runners.
   * Gibt die geleerten Quellen zurück.
   */
  private async blankUnlinkedInputs(): Promise<string[]> {
    if (!this.spec) return [];
    const blanked: string[] = [];
    const targets = this.spec.feeds.flatMap((f) => [
      ...(f.source ? [] : [feedInputName(f.id)]),
      ...(f.micUrl ? [] : [micInputName(f.id)]),
    ]);
    for (const inputName of targets) {
      try {
        const { inputKind, inputSettings } = await this.call<{
          inputKind?: string;
          inputSettings: Record<string, unknown>;
        }>('GetInputSettings', { inputName });
        const media = inputKind === 'ffmpeg_source';
        const key = media ? 'input' : 'url';
        const empty = media ? '' : BLANK_URL;
        if ((inputSettings[key] ?? '') === empty) continue;
        await this.call('SetInputSettings', { inputName, inputSettings: { [key]: empty } });
        blanked.push(inputName);
      } catch {
        // Quelle gibt es nicht – nichts zu tun
      }
    }
    return blanked;
  }

  /**
   * Hält die Adressen der Feed-Quellen aktuell (z. B. nach Änderungen in den Einstellungen oder wenn
   * YouTube-/Twitch-Links auf die Player-Seite umgestellt werden), ohne „OBS einrichten“ auszulösen.
   */
  async syncSourceUrls(): Promise<string[]> {
    if (!this.active || !this.spec) return [];
    const changed: string[] = [];
    for (const feed of this.spec.feeds) {
      if (!feed.source) continue;
      const inputName = feedInputName(feed.id);
      const key = feed.source.kind === 'media' ? 'input' : 'url';
      try {
        const { inputSettings } = await this.call<{ inputSettings: Record<string, unknown> }>('GetInputSettings', {
          inputName,
        });
        if (inputSettings[key] === feed.source.url) continue;
        await this.call('SetInputSettings', { inputName, inputSettings: { [key]: feed.source.url } });
        changed.push(inputName);
      } catch {
        // Quelle (noch) nicht vorhanden – legt „OBS einrichten“ an
      }
    }
    for (const name of await this.blankUnlinkedInputs()) changed.push(name);
    for (const feed of this.spec.feeds) {
      if (!feed.micUrl) continue;
      const inputName = micInputName(feed.id);
      try {
        const { inputSettings } = await this.call<{ inputSettings: Record<string, unknown> }>('GetInputSettings', {
          inputName,
        });
        if (inputSettings.url === feed.micUrl) continue;
        await this.call('SetInputSettings', { inputName, inputSettings: { url: feed.micUrl } });
        changed.push(inputName);
      } catch {
        // Mikro (noch) nicht angelegt
      }
    }
    return changed;
  }

  /**
   * Startet die virtuelle Kamera von OBS, wenn eine Kommentar-Szene eingerichtet ist. Sie liefert das
   * Live-Bild dieser Szene an die Regie (in OBS: Virtuelle Kamera → Ausgabetyp „Szene“ → Kommentar-Szene).
   */
  async ensureVirtualCam(): Promise<void> {
    if (!this.active || !this.obs || !this.spec?.commentaryScene) return;
    try {
      const { outputActive } = await this.call<{ outputActive: boolean }>('GetVirtualCamStatus');
      if (!outputActive) {
        await this.call('StartVirtualCam');
        this.emit('log', 'Virtuelle Kamera von OBS gestartet (Live-Bild der Kommentar-Szene)');
      }
      this.update({ virtualCam: true });
    } catch (err) {
      this.update({ virtualCam: false });
      this.emit('log', `Virtuelle Kamera nicht verfügbar: ${err instanceof Error ? err.message : err}`);
    }
  }

  /** Lädt die Overlay-Browserquelle neu (ohne Cache). */
  async reloadOverlay(): Promise<boolean> {
    if (!this.active || !this.obs) return false;
    try {
      const { inputs } = await this.call<{ inputs: Array<{ inputName: string }> }>('GetInputList');
      if (!inputs.some((i) => i.inputName === OVERLAY_INPUT)) return false;
      await this.call('PressInputPropertiesButton', { inputName: OVERLAY_INPUT, propertyName: 'refreshnocache' });
      if (inputs.some((i) => i.inputName === BACKGROUND_INPUT)) {
        await this.call('PressInputPropertiesButton', { inputName: BACKGROUND_INPUT, propertyName: 'refreshnocache' });
      }
      this.emit('log', 'Overlay in OBS neu geladen');
      return true;
    } catch (err) {
      this.emit('log', `Overlay neu laden fehlgeschlagen: ${err instanceof Error ? err.message : err}`);
      return false;
    }
  }

  private async refresh(): Promise<void> {
    const video = await this.call<{ baseWidth: number; baseHeight: number }>('GetVideoSettings');
    this.canvas = { width: video.baseWidth, height: video.baseHeight };
    const studio = await this.call<{ studioModeEnabled: boolean }>('GetStudioModeEnabled');
    const program = await this.call<{ currentProgramSceneName?: string; sceneName?: string }>('GetCurrentProgramScene');
    const scenes = await this.sceneNames();
    const { inputs } = await this.call<{ inputs: Array<{ inputName: string }> }>('GetInputList');
    this.update({
      studioMode: studio.studioModeEnabled,
      programScene: program.sceneName ?? program.currentProgramSceneName ?? null,
      // Eingerichtet heißt: beide Programm-Szenen und das Overlay sind da
      setupDone: scenes.has(SCENE_A) && scenes.has(SCENE_B) && inputs.some((i) => i.inputName === OVERLAY_INPUT),
    });
    if (this.status.setupDone) await this.cacheItems();
  }

  private async sceneNames(): Promise<Set<string>> {
    const { scenes } = await this.call<{ scenes: Array<{ sceneName: string }> }>('GetSceneList');
    return new Set(scenes.map((s) => s.sceneName));
  }

  private async cacheItems(): Promise<void> {
    if (!this.obs) return;
    this.itemIds.clear();
    const scenes = await this.sceneNames();
    for (const scene of [SCENE_A, SCENE_B]) {
      if (!scenes.has(scene)) continue;
      const { sceneItems } = await this.call<{ sceneItems: Array<{ sourceName: string; sceneItemId: number }> }>(
        'GetSceneItemList',
        { sceneName: scene },
      );
      for (const item of sceneItems) this.itemIds.set(`${scene}|${item.sourceName}`, item.sceneItemId);
    }
  }

  /** Legt Szenen, Feed-Quellen und Overlay in OBS an (idempotent). */
  async setup(): Promise<string[]> {
    if (!this.active) throw new Error('OBS ist nicht verbunden');
    if (!this.spec) throw new Error('Keine Produktion aktiv');
    const spec = this.spec;
    const notes: string[] = [];
    const scenes = await this.sceneNames();
    for (const scene of [SCENE_A, SCENE_B]) {
      if (!scenes.has(scene)) {
        await this.call('CreateScene', { sceneName: scene });
        notes.push(`Szene „${scene}“ angelegt`);
      }
    }
    const { inputs } = await this.call<{ inputs: Array<{ inputName: string; inputKind?: string }> }>('GetInputList');
    const inputNames = new Set(inputs.map((i) => i.inputName));
    const inputKinds = new Map(inputs.map((i) => [i.inputName, i.inputKind ?? '']));
    const itemsIn = async (scene: string) => {
      const { sceneItems } = await this.call<{ sceneItems: Array<{ sourceName: string }> }>('GetSceneItemList', {
        sceneName: scene,
      });
      return new Set(sceneItems.map((i) => i.sourceName));
    };

    const ensureInScenes = async (sourceName: string, enabled: boolean) => {
      for (const scene of [SCENE_A, SCENE_B]) {
        if (!(await itemsIn(scene)).has(sourceName)) {
          await this.call('CreateSceneItem', { sceneName: scene, sourceName, sceneItemEnabled: enabled });
        }
      }
    };

    // Jeden Schritt einzeln absichern: Ein Fehler (z. B. eine Quelle) hält den Rest nicht auf
    const problems: string[] = [];
    const step = async (label: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (err) {
        problems.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
      }
    };

    for (const feed of this.spec.feeds) {
      const name = feedInputName(feed.id);
      await step(`Quelle „${name}“`, async () => {
        const wantedKind = feed.source?.kind === 'media' ? 'ffmpeg_source' : feed.source ? 'browser_source' : null;
        const currentKind = inputKinds.get(name);
        if (inputNames.has(name) && wantedKind && currentKind && currentKind !== wantedKind) {
          // Signalart gewechselt (Stream ↔ Browser-Link): Quelle neu anlegen
          await this.call('RemoveInput', { inputName: name });
          this.onTracks.delete(name);
          inputNames.delete(name);
          notes.push(`Quelle „${name}“ neu angelegt (Signalart geändert)`);
        }
        if (inputNames.has(name) && feed.source) {
          // Adresse aktuell halten, falls sie in den Einstellungen geändert wurde
          await this.call(
            'SetInputSettings',
            feed.source.kind === 'media'
              ? { inputName: name, inputSettings: { input: feed.source.url } }
              : { inputName: name, inputSettings: { url: feed.source.url } },
          ).catch(() => undefined);
        }
        if (!inputNames.has(name)) {
          if (!feed.source) {
            // Kein Link: Runner gilt als offline, im Bild liegt sein Offline-Bild
            return;
          }
          const media = feed.source.kind === 'media';
          await this.call('CreateInput', {
            sceneName: SCENE_A,
            inputName: name,
            inputKind: media ? 'ffmpeg_source' : 'browser_source',
            inputSettings: media
              ? {
                  input: feed.source.url,
                  is_local_file: false,
                  restart_on_activate: false,
                  close_when_inactive: false,
                  hw_decode: true,
                  buffering_mb: 2,
                  reconnect_delay_sec: 2,
                }
              : { url: feed.source.url, width: 1280, height: 720, reroute_audio: true },
            sceneItemEnabled: false,
          });
          inputNames.add(name);
          notes.push(`Quelle „${name}“ angelegt`);
        }
        await ensureInScenes(name, false);
      });
    }

    const commentary = this.spec.commentaryScene?.trim() || null;
    await step('Kommentar-Szene', async () => {
      if (!commentary) return;
      {
        if (!scenes.has(commentary)) {
          notes.push(`Kommentar-Szene „${commentary}“ nicht in OBS gefunden – bitte Namen in den Einstellungen prüfen`);
        } else {
          // Dauerhaft eingeschaltet: nur so bleibt die Kamera in OBS aktiv (siehe parkedTransform)
          await ensureInScenes(commentary, true);
          const fitted = await this.fitCommentaryCamera(commentary);
          if (fitted) notes.push(`Kommentar-Kamera „${fitted}“ auf volle Bildgröße gesetzt`);
        }
      }
    });

    for (const extra of this.spec.extraSources) {
      if (extra === commentary) continue; // wird über den Kommentar-Modus gesteuert
      if (!inputNames.has(extra) && !scenes.has(extra)) {
        notes.push(`Zusatzquelle „${extra}“ nicht in OBS gefunden`);
        continue;
      }
      await step(`Zusatzquelle „${extra}“`, () => ensureInScenes(extra, true));
    }

    await step('Overlay', async () => {
      if (!inputNames.has(OVERLAY_INPUT)) {
        await this.call('CreateInput', {
          sceneName: SCENE_A,
          inputName: OVERLAY_INPUT,
          inputKind: 'browser_source',
          inputSettings: {
            url: spec.overlayUrl,
            width: this.canvas.width,
            height: this.canvas.height,
            // Ton des Overlays (Stinger) über den OBS-Mixer
            reroute_audio: true,
          },
          sceneItemEnabled: true,
        });
        notes.push('Overlay-Browserquelle angelegt');
      } else {
        await this.call('SetInputSettings', {
          inputName: OVERLAY_INPUT,
          inputSettings: {
            url: spec.overlayUrl,
            width: this.canvas.width,
            height: this.canvas.height,
            // Ton des Overlays (Stinger) über den OBS-Mixer
            reroute_audio: true,
          },
        });
      }
      await ensureInScenes(OVERLAY_INPUT, true);
    });

    const backgroundUrl = this.spec.backgroundUrl;
    if (backgroundUrl)
      await step('Hintergrund', async () => {
        const settings = { url: backgroundUrl, width: this.canvas.width, height: this.canvas.height };
        if (!inputNames.has(BACKGROUND_INPUT)) {
          await this.call('CreateInput', {
            sceneName: SCENE_A,
            inputName: BACKGROUND_INPUT,
            inputKind: 'browser_source',
            inputSettings: settings,
            sceneItemEnabled: true,
          });
          notes.push('Hintergrund-Browserquelle angelegt');
        } else {
          await this.call('SetInputSettings', { inputName: BACKGROUND_INPUT, inputSettings: settings });
        }
        await ensureInScenes(BACKGROUND_INPUT, true);
      });

    // Runner-Mikros: eigene Szene mit je einer Browserquelle (nur Ton), in beiden Programm-Szenen
    // außerhalb des Bildes eingebettet – so laufen sie immer mit und werden nur stumm/laut geschaltet
    const micFeeds = this.spec.feeds.filter((f) => f.micUrl);
    if (micFeeds.length)
      await step('Runner-Mikros', async () => {
        if (!scenes.has(MIC_SCENE)) {
          await this.call('CreateScene', { sceneName: MIC_SCENE });
          scenes.add(MIC_SCENE);
          notes.push(`Szene „${MIC_SCENE}“ angelegt`);
        }
        for (const feed of micFeeds) {
          const name = micInputName(feed.id);
          const settings = { url: feed.micUrl, width: 320, height: 180, reroute_audio: true };
          if (inputNames.has(name)) {
            await this.call('SetInputSettings', { inputName: name, inputSettings: { url: feed.micUrl } }).catch(
              () => undefined,
            );
            continue;
          }
          await this.call('CreateInput', {
            sceneName: MIC_SCENE,
            inputName: name,
            inputKind: 'browser_source',
            inputSettings: settings,
            sceneItemEnabled: true,
          });
          // zu, bis die Regie es öffnet – über die Audiospuren, damit der Pegel sichtbar bleibt
          await this.setHeard([{ inputName: name, heard: false }]);
          inputNames.add(name);
          notes.push(`Mikro „${name}“ angelegt`);
        }
        await ensureInScenes(MIC_SCENE, true);
      });

    await step('Runner ohne Link', async () => {
      const blanked = await this.blankUnlinkedInputs();
      if (blanked.length) notes.push(`Ohne Link geleert (offline): ${blanked.join(', ')}`);
    });

    // Reihenfolge: Feeds unten, darüber das Kommentar-Bild, ganz oben das Overlay
    for (const scene of [SCENE_A, SCENE_B])
      await step(`Reihenfolge in „${scene}“`, async () => {
        const list = async () =>
          (
            await this.call<{ sceneItems: Array<{ sourceName: string; sceneItemId: number }> }>('GetSceneItemList', {
              sceneName: scene,
            })
          ).sceneItems;
        let sceneItems = await list();
        const top = sceneItems.length - 1;
        const commentaryItem = commentary ? sceneItems.find((i) => i.sourceName === commentary) : undefined;
        if (commentaryItem) {
          await this.call('SetSceneItemIndex', {
            sceneName: scene,
            sceneItemId: commentaryItem.sceneItemId,
            sceneItemIndex: top,
          });
          sceneItems = await list();
        }
        const background = sceneItems.find((i) => i.sourceName === BACKGROUND_INPUT);
        if (background) {
          // Hintergrund ganz unten, über die ganze Leinwand
          await this.call('SetSceneItemIndex', {
            sceneName: scene,
            sceneItemId: background.sceneItemId,
            sceneItemIndex: 0,
          });
          await this.call('SetSceneItemTransform', {
            sceneName: scene,
            sceneItemId: background.sceneItemId,
            sceneItemTransform: {
              positionX: 0,
              positionY: 0,
              alignment: 5,
              rotation: 0,
              scaleX: 1,
              scaleY: 1,
              cropLeft: 0,
              cropRight: 0,
              cropTop: 0,
              cropBottom: 0,
              boundsType: 'OBS_BOUNDS_NONE',
            },
          });
          await this.call('SetSceneItemEnabled', {
            sceneName: scene,
            sceneItemId: background.sceneItemId,
            sceneItemEnabled: true,
          });
          sceneItems = await list();
        }
        const mics = sceneItems.find((i) => i.sourceName === MIC_SCENE);
        if (mics) {
          // Nur Ton: rechts außerhalb der Leinwand, aber aktiv
          await this.call('SetSceneItemTransform', {
            sceneName: scene,
            sceneItemId: mics.sceneItemId,
            sceneItemTransform: {
              positionX: this.canvas.width + 200,
              positionY: 0,
              alignment: 5,
              scaleX: 1,
              scaleY: 1,
            },
          });
          await this.call('SetSceneItemEnabled', {
            sceneName: scene,
            sceneItemId: mics.sceneItemId,
            sceneItemEnabled: true,
          });
        }
        const overlay = sceneItems.find((i) => i.sourceName === OVERLAY_INPUT);
        if (overlay) {
          await this.call('SetSceneItemIndex', {
            sceneName: scene,
            sceneItemId: overlay.sceneItemId,
            sceneItemIndex: top,
          });
          // Overlay deckt immer die ganze Leinwand ab: unverschoben, unskaliert, ungeschnitten, sichtbar
          await this.call('SetSceneItemTransform', {
            sceneName: scene,
            sceneItemId: overlay.sceneItemId,
            sceneItemTransform: {
              positionX: 0,
              positionY: 0,
              alignment: 5,
              rotation: 0,
              scaleX: 1,
              scaleY: 1,
              cropLeft: 0,
              cropRight: 0,
              cropTop: 0,
              cropBottom: 0,
              boundsType: 'OBS_BOUNDS_NONE',
            },
          });
          await this.call('SetSceneItemEnabled', {
            sceneName: scene,
            sceneItemId: overlay.sceneItemId,
            sceneItemEnabled: true,
          });
        }
      });

    await this.refresh();
    this.update({ setupDone: true });
    await this.reloadOverlay();
    await this.ensureVirtualCam();
    if (problems.length) {
      // Der Rest ist eingerichtet; Fehler einzeln melden
      throw new ObsSetupError(problems, notes);
    }
    return notes;
  }

  /**
   * Bestandsaufnahme für die Fehlersuche: Szenen, Elemente, Quell-Einstellungen und Bildschirmfotos
   * (Programm, Hintergrund, Overlay) direkt aus OBS.
   */
  async diagnose(): Promise<{ report: Record<string, unknown>; shots: Record<string, string> }> {
    if (!this.active) throw new Error('OBS ist nicht verbunden');
    const safe = async <T>(fn: () => Promise<T>): Promise<T | { error: string }> => {
      try {
        return await fn();
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    };
    const report: Record<string, unknown> = { at: new Date().toISOString(), status: this.status, spec: this.spec };
    report.video = await safe(() => this.call('GetVideoSettings'));
    report.program = await safe(() => this.call('GetCurrentProgramScene'));
    report.scenes = await safe(() => this.call('GetSceneList'));
    report.inputs = await safe(() => this.call('GetInputList'));
    for (const scene of [SCENE_A, SCENE_B, MIC_SCENE]) {
      report[`items ${scene}`] = await safe(() => this.call('GetSceneItemList', { sceneName: scene }));
    }
    for (const input of [
      OVERLAY_INPUT,
      BACKGROUND_INPUT,
      ...(this.spec?.feeds ?? []).map((f) => feedInputName(f.id)),
    ]) {
      report[`settings ${input}`] = await safe(() => this.call('GetInputSettings', { inputName: input }));
    }
    const shots: Record<string, string> = {};
    const shot = async (name: string, sourceName: string) => {
      const r = await safe(() =>
        this.call<{ imageData: string }>('GetSourceScreenshot', {
          sourceName,
          imageFormat: 'png',
          imageWidth: 960,
        }),
      );
      if ('imageData' in r) shots[name] = r.imageData;
      else report[`screenshot ${name}`] = r;
    };
    const prog = report.program as { currentProgramSceneName?: string; sceneName?: string };
    const programScene = prog?.currentProgramSceneName ?? prog?.sceneName;
    if (programScene) await shot('programm', programScene);
    await shot('hintergrund', BACKGROUND_INPUT);
    await shot('overlay', OVERLAY_INPUT);
    return { report, shots };
  }

  /** Belegt die nicht gesendete Szene mit der Komposition und blendet über. */
  async applyProgram(layout: LayoutDef, comp: Composition, hostBox: Rect | null = null): Promise<void> {
    if (!this.active) return;
    if (!this.spec) return;
    if (!this.status.setupDone) throw new Error('OBS ist noch nicht eingerichtet („OBS einrichten“ in der Regie)');
    const target = this.status.programScene === SCENE_A ? SCENE_B : SCENE_A;
    const fullHost = comp.host?.mode === 'full' && !!hostBox;
    const slotByFeed = new Map<string, SlotDef>();
    if (!fullHost) {
      for (const slot of layout.slots) {
        const feedId = comp.slots[slot.id];
        if (feedId) slotByFeed.set(feedId, slot);
      }
    }
    const requests: Req[] = [];
    const commentary = this.spec.commentaryScene?.trim();
    const commentaryId = commentary ? this.itemIds.get(`${target}|${commentary}`) : undefined;
    if (commentaryId !== undefined) {
      // Die Kommentar-Szene bleibt immer eingeschaltet, damit OBS die Kamera ständig laufen lässt
      // (ausgeblendete Quellen schaltet OBS ab, die Kamera bräuchte beim Zuschalten Anlaufzeit).
      // Nicht gebraucht: rechts neben der Leinwand geparkt – läuft weiter, ist aber nicht im Bild.
      requests.push({
        requestType: 'SetSceneItemTransform',
        requestData: {
          sceneName: target,
          sceneItemId: commentaryId,
          sceneItemTransform: hostBox
            ? slotTransform(hostBox, this.canvas.width, this.canvas.height)
            : parkedTransform(this.canvas.width, this.canvas.height),
        },
      });
      requests.push({
        requestType: 'SetSceneItemEnabled',
        requestData: { sceneName: target, sceneItemId: commentaryId, sceneItemEnabled: true },
      });
    } else if (hostBox) {
      this.emit('log', 'Kommentar-Szene ist nicht in den Programm-Szenen – „OBS einrichten“ erneut ausführen');
    }
    for (const feed of this.spec.feeds) {
      const itemId = this.itemIds.get(`${target}|${feedInputName(feed.id)}`);
      if (itemId === undefined) continue;
      const slot = slotByFeed.get(feed.id);
      if (slot) {
        requests.push({
          requestType: 'SetSceneItemTransform',
          requestData: {
            sceneName: target,
            sceneItemId: itemId,
            sceneItemTransform: slotTransform(slot, this.canvas.width, this.canvas.height),
          },
        });
      }
      requests.push({
        requestType: 'SetSceneItemEnabled',
        requestData: { sceneName: target, sceneItemId: itemId, sceneItemEnabled: !!slot },
      });
    }
    // Feeds, die nicht mehr zur Produktion gehören, ausblenden
    const known = new Set(this.spec.feeds.map((f) => feedInputName(f.id)));
    for (const [key, itemId] of this.itemIds) {
      const [scene, source] = key.split('|');
      if (scene === target && source.startsWith('ueB Feed ') && !known.has(source)) {
        requests.push({
          requestType: 'SetSceneItemEnabled',
          requestData: { sceneName: target, sceneItemId: itemId, sceneItemEnabled: false },
        });
      }
    }
    // Eigene Quellen, die nur in bestimmten Layouts zu sehen sind (z. B. der Chat in „Haupt + 1“)
    for (const name of this.spec.layoutSources ?? []) {
      const itemId = await this.ensureProgramItem(target, name);
      if (itemId === null) continue;
      requests.push({
        requestType: 'SetSceneItemEnabled',
        requestData: {
          sceneName: target,
          sceneItemId: itemId,
          sceneItemEnabled: !fullHost && (layout.obsSources ?? []).includes(name),
        },
      });
    }
    await this.batch(requests);
    if (this.status.studioMode) {
      await this.call('SetCurrentPreviewScene', { sceneName: target });
      await this.call('TriggerStudioModeTransition');
    } else {
      await this.call('SetCurrentProgramScene', { sceneName: target });
    }
  }

  /**
   * Szenen-Element einer eigenen Quelle in der Programm-Szene. Fehlt es dort, aber liegt es in der anderen
   * Programm-Szene (dort hat man es eingerichtet), wird es mit gleicher Position und Größe übernommen –
   * ganz oben, damit es nicht unter dem Overlay verschwindet. null: in keiner der beiden Szenen.
   */
  private async ensureProgramItem(scene: string, sourceName: string): Promise<number | null> {
    const idIn = (sceneName: string) =>
      this.call<{ sceneItemId: number }>('GetSceneItemId', { sceneName, sourceName }).then(
        (r) => r.sceneItemId,
        () => null,
      );
    const own = await idIn(scene);
    if (own !== null) return own;
    const other = scene === SCENE_A ? SCENE_B : SCENE_A;
    const otherId = await idIn(other);
    if (otherId === null) {
      if (!this.missingLayoutSources.has(sourceName)) {
        this.missingLayoutSources.add(sourceName);
        this.emit('log', `Quelle „${sourceName}“ fürs Layout nicht in „${SCENE_A}“ oder „${SCENE_B}“ gefunden`);
      }
      return null;
    }
    const { sceneItemTransform } = await this.call<{ sceneItemTransform: Record<string, unknown> }>(
      'GetSceneItemTransform',
      { sceneName: other, sceneItemId: otherId },
    );
    const { sceneItemId } = await this.call<{ sceneItemId: number }>('CreateSceneItem', {
      sceneName: scene,
      sourceName,
      sceneItemEnabled: false,
    });
    // Nur setzbare Werte übernehmen (Breite/Höhe ergeben sich aus Quelle und Skalierung)
    const { width: _w, height: _h, sourceWidth: _sw, sourceHeight: _sh, ...transform } = sceneItemTransform ?? {};
    await this.call('SetSceneItemTransform', { sceneName: scene, sceneItemId, sceneItemTransform: transform });
    const { sceneItems } = await this.call<{ sceneItems: unknown[] }>('GetSceneItemList', { sceneName: scene });
    await this.call('SetSceneItemIndex', { sceneName: scene, sceneItemId, sceneItemIndex: sceneItems.length - 1 });
    this.itemIds.set(`${scene}|${sourceName}`, sceneItemId);
    this.emit('log', `Quelle „${sourceName}“ nach „${scene}“ übernommen`);
    return sceneItemId;
  }

  /** Liegt die Quelle/Szene in beiden Programm-Szenen? */
  hasProgramItem(sourceName: string): boolean {
    return this.itemIds.has(`${SCENE_A}|${sourceName}`) && this.itemIds.has(`${SCENE_B}|${sourceName}`);
  }

  /** Namen aller Szenen in OBS (für die Auswahl der Kommentar-Szene). */
  async listScenes(): Promise<string[]> {
    if (!this.active) throw new Error('OBS ist nicht verbunden');
    const names = await this.sceneNames();
    return [...names].filter((n) => n !== SCENE_A && n !== SCENE_B);
  }

  /** Standbild einer Quelle oder Szene als JPEG (für die Vorschau in der Regie). */
  /** Audio-Follow: nur die angegebenen Feeds sind hörbar. */
  async setAudible(audibleFeedIds: Set<string>): Promise<void> {
    if (!this.active || !this.spec) return;
    const requests = this.spec.feeds
      .filter((f) => this.itemIds.has(`${SCENE_A}|${feedInputName(f.id)}`))
      .map((f) => ({ inputName: feedInputName(f.id), heard: audibleFeedIds.has(f.id) }));
    await this.setHeard(requests);
  }

  /**
   * Schaltet Runner-Quellen hörbar oder still, ohne sie stummzuschalten: Eine stummgeschaltete Quelle meldet
   * in OBS keinen Pegel mehr. Still heißt daher „auf keiner Audiospur“ – sie läuft weiter, ihr Pegel kommt
   * in der Regie an (ausgegraut), aber sie ist weder im Stream noch in der Aufnahme. Beim Öffnen kommen die
   * Spuren zurück, die sie vorher in OBS hatte (sonst die einer anderen offenen Runner-Quelle, sonst alle).
   */
  private async setHeard(list: Array<{ inputName: string; heard: boolean }>): Promise<void> {
    if (!list.length) return;
    for (const { inputName } of list) {
      if (this.onTracks.has(inputName)) continue;
      const res = await this.call<{ inputAudioTracks: Tracks }>('GetInputAudioTracks', { inputName }).catch(() => null);
      if (hasTrack(res?.inputAudioTracks)) this.onTracks.set(inputName, { ...res.inputAudioTracks });
    }
    const fallback = [...this.onTracks.values()][0] ?? ALL_TRACKS;
    const requests: Req[] = list.flatMap(({ inputName, heard }) => [
      { requestType: 'SetInputMute', requestData: { inputName, inputMuted: false } },
      {
        requestType: 'SetInputAudioTracks',
        requestData: { inputName, inputAudioTracks: heard ? (this.onTracks.get(inputName) ?? fallback) : NO_TRACKS },
      },
    ]);
    await this.batch(requests);
  }

  /** Pegel (dB) von Spielton (Feed-Quellen) und Runner-Mikros; der Kommentar bleibt, wie er ist. */
  async setLevels(gameDb: number, micDb: number): Promise<void> {
    if (!this.active || !this.spec) return;
    const { inputs } = await this.call<{ inputs: Array<{ inputName: string }> }>('GetInputList');
    const existing = new Set(inputs.map((i) => i.inputName));
    const requests: Req[] = [];
    for (const f of this.spec.feeds) {
      if (f.source && existing.has(feedInputName(f.id)))
        requests.push({
          requestType: 'SetInputVolume',
          requestData: { inputName: feedInputName(f.id), inputVolumeDb: gameDb },
        });
      if (f.micUrl && existing.has(micInputName(f.id)))
        requests.push({
          requestType: 'SetInputVolume',
          requestData: { inputName: micInputName(f.id), inputVolumeDb: micDb },
        });
    }
    await this.batch(requests);
  }

  /**
   * Kommentar-Szene mit genau einer Bildquelle (der Kamera): diese füllt die ganze Szene, damit sie im
   * Raster, als Overlay und im Vollbild nicht klein in einer Ecke sitzt oder angeschnitten ist. Szenen mit
   * mehreren Bildquellen (eigener Aufbau) bleiben unangetastet. Gibt den Namen der angepassten Quelle zurück.
   */
  async fitCommentaryCamera(scene: string): Promise<string | null> {
    const { sceneItems } = await this.call<{
      sceneItems: Array<{
        sceneItemId: number;
        sourceName: string;
        inputKind?: string | null;
        sceneItemEnabled?: boolean;
        sceneItemTransform?: Record<string, unknown>;
      }>;
    }>('GetSceneItemList', { sceneName: scene });
    const visual = sceneItems.filter(
      (i) => i.sceneItemEnabled !== false && !(i.inputKind && AUDIO_ONLY.test(i.inputKind)),
    );
    if (visual.length !== 1) return null;
    const item = visual[0];
    const want = {
      positionX: 0,
      positionY: 0,
      alignment: 5,
      rotation: 0,
      boundsType: 'OBS_BOUNDS_SCALE_INNER',
      boundsAlignment: 0,
      boundsWidth: this.canvas.width,
      boundsHeight: this.canvas.height,
      cropLeft: 0,
      cropRight: 0,
      cropTop: 0,
      cropBottom: 0,
    };
    const t = item.sceneItemTransform ?? {};
    if (Object.entries(want).every(([k, v]) => t[k] === v)) return null;
    await this.call('SetSceneItemTransform', {
      sceneName: scene,
      sceneItemId: item.sceneItemId,
      sceneItemTransform: want,
    });
    return item.sourceName;
  }

  /** Ton-Quellen der Kommentar-Szene (ohne Kamera und Bilder), siehe NON_COMMENTARY_AUDIO. */
  async commentaryAudioInputs(): Promise<string[]> {
    const scene = this.spec?.commentaryScene?.trim();
    if (!this.active || !scene) return [];
    const { sceneItems } = await this.call<{
      sceneItems: Array<{ sourceName: string; inputKind?: string | null }>;
    }>('GetSceneItemList', { sceneName: scene });
    return sceneItems.filter((i) => !!i.inputKind && !NON_COMMENTARY_AUDIO.test(i.inputKind)).map((i) => i.sourceName);
  }

  /**
   * Kommentar-Ton: hörbar (mit festem Pegel), solange der Kommentar im Programm ist, sonst stumm. Im Programm
   * drückt er per Ducking Spielton und Runner-Mikros herunter, damit die Kommentatoren immer obenauf liegen.
   * Gibt die gefundenen Kommentar-Tonquellen zurück.
   */
  async setCommentaryAudio(onAir: boolean, opts: { db: number; duck: boolean }): Promise<string[]> {
    if (!this.active || !this.spec) return [];
    const sources = await this.commentaryAudioInputs();
    for (const inputName of sources) {
      // Einzeln: eine Quelle ohne Ton (z. B. Browserquelle ohne Audio) soll die anderen nicht aufhalten
      await this.call('SetInputMute', { inputName, inputMuted: !onAir }).catch(() => undefined);
      await this.call('SetInputVolume', { inputName, inputVolumeDb: opts.db }).catch(() => undefined);
    }

    const sidechain = sources[0];
    const { inputs } = await this.call<{ inputs: Array<{ inputName: string }> }>('GetInputList');
    const existing = new Set(inputs.map((i) => i.inputName));
    const targets = this.spec.feeds
      .flatMap((f) => [f.source ? feedInputName(f.id) : null, f.micUrl ? micInputName(f.id) : null])
      .filter((n): n is string => !!n && existing.has(n));
    const enabled = onAir && opts.duck && !!sidechain;
    for (const sourceName of targets) {
      if (sidechain && this.duckFilters.get(sourceName) !== sidechain) {
        const exists = await this.call('GetSourceFilter', { sourceName, filterName: DUCK_FILTER }).then(
          () => true,
          () => false,
        );
        if (exists) {
          await this.call('SetSourceFilterSettings', {
            sourceName,
            filterName: DUCK_FILTER,
            filterSettings: duckSettings(sidechain),
          });
        } else {
          await this.call('CreateSourceFilter', {
            sourceName,
            filterName: DUCK_FILTER,
            filterKind: 'compressor_filter',
            filterSettings: duckSettings(sidechain),
          });
        }
        this.duckFilters.set(sourceName, sidechain);
      }
      if (this.duckFilters.has(sourceName)) {
        await this.call('SetSourceFilterEnabled', {
          sourceName,
          filterName: DUCK_FILTER,
          filterEnabled: enabled,
        }).catch(() => undefined);
      }
    }
    return sources;
  }

  /** Runner-Mikros: nur die angegebenen sind offen, alle anderen stumm. */
  async setMics(openFeedIds: Set<string>): Promise<void> {
    if (!this.active || !this.spec) return;
    const { inputs } = await this.call<{ inputs: Array<{ inputName: string }> }>('GetInputList');
    const existing = new Set(inputs.map((i) => i.inputName));
    const requests = this.spec.feeds
      .filter((f) => f.micUrl && existing.has(micInputName(f.id)))
      .map((f) => ({ inputName: micInputName(f.id), heard: openFeedIds.has(f.id) }));
    await this.setHeard(requests);
  }

  /** Wiedergabestatus der Medienquellen (Fallback, wenn kein Ingest-Server abgefragt wird). */
  async mediaStatus(): Promise<Map<string, boolean>> {
    const result = new Map<string, boolean>();
    if (!this.active || !this.spec) return result;
    for (const feed of this.spec.feeds) {
      if (feed.source?.kind !== 'media') continue;
      try {
        const s = await this.call<{ mediaState: string }>('GetMediaInputStatus', { inputName: feedInputName(feed.id) });
        result.set(feed.id, s.mediaState === 'OBS_MEDIA_STATE_PLAYING');
      } catch {
        /* Quelle existiert (noch) nicht */
      }
    }
    return result;
  }
}
