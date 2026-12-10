// Gemeinsame Typen für Server, Regie-Oberfläche und Overlays.
import type { HostPlacement } from './host';
import type { MicMode } from './mics';

export type FeedStatus = 'live' | 'offline' | 'unknown';

/** Ein Bildzuspieler: Runner-Stream, Kamera, Zuspieler … */
export interface FeedState {
  id: string;
  label: string;
  status: FeedStatus;
  bitrateKbps: number | null;
  /** WebRTC-Vorschau (z. B. MediaMTX-Seite) für die Multiview, falls vorhanden */
  previewUrl: string | null;
  /** Woher das Signal kommt: Stream über Ingest-Server, Browser-Link (VDO.Ninja) oder noch keins */
  sourceKind: 'media' | 'browser' | 'none';
  onProgram: boolean;
  inPreview: boolean;
  lastProgramAt: number | null;
  /** Getrennter Mikrofon-Link des Runners (VDO.Ninja); null = keiner hinterlegt */
  mic: { mode: MicMode; open: boolean } | null;
  /** Spielton des Runners auf Sendung */
  game: { mode: MicMode; open: boolean };
  /** Profilbild (Twitch) als Adresse auf diesem Server; null = keins */
  avatar: string | null;
  /** Bild, das unter dem Feed liegt und erscheint, solange kein Signal kommt */
  offlineImage: string | null;
  /** Letzte Meldung des Split-Relays (Server-Zeit) und ob LiveSplit dabei erreichbar war; null = noch nie */
  relay: { at: number; livesplit: boolean } | null;
  /**
   * Kommt Bild vom Runner an? Browser-Links (VDO.Ninja) prüft die Regie im Hintergrund und meldet es;
   * null = unbekannt (noch nicht geprüft). Nur zur Anzeige – Failover und Autopilot richten sich nach `status`.
   */
  video?: boolean | null;
}

/** Slot in einem Layout, Koordinaten relativ zur Leinwand (0–1). */
export interface SlotDef {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutDef {
  id: string;
  name: string;
  /** Tastenkürzel in der Regie (ein Zeichen) */
  hotkey?: string;
  slots: SlotDef[];
  /** Slot, in dem die Kommentar-Kamera fest liegt (lässt sich nicht neu belegen) */
  hostSlot?: string;
  /** Keine Logos (Event, Veranstalter) in der freien Fläche – sie bleibt leer */
  noLogos?: boolean;
  /**
   * Eigene OBS-Quellen (z. B. eine Chat-Browserquelle), die nur in diesem Layout zu sehen sind. Die Quelle legt man
   * einmal in eine der Programm-Szenen; ueBroadcast übernimmt sie in die andere und blendet sie je nach Layout ein.
   */
  obsSources?: string[];
}

/** Belegung eines Layouts: Slot-ID → Feed-ID */
export interface Composition {
  layoutId: string;
  slots: Record<string, string | null>;
  /** Kommentar-Bild: aus, Overlay über dem Hauptbild oder Vollbild */
  host?: HostPlacement;
}

/** Feste Kommentar-Szene aus OBS (Kamera der Kommentatoren). */
export interface CommentaryInfo {
  obsScene: string;
  label: string;
  /** Größe des Overlays in Prozent der Breite des Hauptbilds */
  size: number;
}

/** Ein laufender oder stehender Timer, der im Browser hochgerechnet wird. */
export interface TimerInfo {
  /** Stand in Millisekunden zum Zeitpunkt `at` */
  baseMs: number;
  running: boolean;
  /** Server-Zeitstempel (ms) */
  at: number;
  /** Geschwindigkeitsfaktor, 1 = Echtzeit (Simulation kann schneller laufen) */
  rate: number;
}

/**
 * Was ein Format über einen Feed weiß: Spannung (Score), Gründe, Kennzahlen.
 * Daraus entstehen Highlight-Radar, Kachel-Infos und Slot-Beschriftungen.
 */
export interface FeedInsight {
  feedId: string;
  score: number;
  reasons: string[];
  /** Kurzer Status, z. B. „läuft“, „Reset“ */
  status: string;
  /** Hauptkennzahl, z. B. „47/70 ★“ */
  stats: string | null;
  /** Abstand zur Bestzeit in ms (negativ = schneller) */
  deltaMs: number | null;
  timer: TimerInfo | null;
  /** Vorschlag für ein Duell-Layout */
  partnerFeedId: string | null;
}

export type AlertLevel = 'info' | 'highlight' | 'warning' | 'critical';

export interface Alert {
  id: string;
  at: number;
  level: AlertLevel;
  text: string;
  feedId: string | null;
}

export interface LogEntry {
  at: number;
  kind: string;
  text: string;
}

export interface LowerThird {
  visible: boolean;
  title: string;
  subtitle: string;
}

export interface GraphicsState {
  slotLabels: boolean;
  /** Tabelle rechts über den Feeds */
  leaderboard: boolean;
  /** Tabellen-Band im freien Platz unter den Feeds (Duell, Haupt + 3 …) */
  boardStrip: boolean;
  /** Tabelle als Vollbild-Grafik mit allen Stats */
  boardFull: boolean;
  /** Tabelle als Lower Third, solange der Kommentar im Vollbild ist */
  hostBoard: boolean;
  /** Mini-Tabelle (die besten fünf) als Lower Third über jeder Szene */
  miniBoard: boolean;
  /** Solo-Stats: Tabellenzeile des Runners als Lower Third, solange nur er im Bild ist (Einzelansicht) */
  soloStats: boolean;
  /** Bauchbinde mit den Namen der Kommentatoren (im Kommentar-Vollbild automatisch an) */
  hostNames?: boolean;
  /** Regeln als Vollbild-Folien: aktuelle Folie (ab 0), null = ausgeblendet */
  rules?: number | null;
  ticker: boolean;
  lowerThird: LowerThird;
}

export interface ObsStatus {
  mode: 'obs' | 'simulation';
  connected: boolean;
  url: string | null;
  studioMode: boolean;
  programScene: string | null;
  setupDone: boolean;
  /** Virtuelle Kamera von OBS läuft (liefert das Live-Bild der Kommentar-Szene an die Regie) */
  virtualCam: boolean;
  error: string | null;
}

export interface ProductionSummary {
  id: string;
  name: string;
  format: string;
  formatName: string;
  description: string;
  feedCount: number;
}

export interface FormatInfo {
  id: string;
  name: string;
  description: string;
}

/** Erscheinungsbild der Sendegrafik einer Produktion (Logos, Pausentext). Pfade relativ zum Server oder als URL. */
export interface Branding {
  /** Event-Logo: im Hintergrund der Kachel-Layouts, auf Pause und Vollbild-Tabelle */
  logo?: string;
  /** Logo des Veranstalters, klein unten rechts */
  partnerLogo?: string;
  /** Großes Wort auf dem Pausenbild, z. B. „Pause“ */
  pauseTitle?: string;
  /** Zusatz auf dem Pausenbild, z. B. „es geht gleich weiter!“ */
  pauseText?: string;
  /** Video für die Pause-Szene (läuft im Loop, bildfüllend, ersetzt die Pausengrafik) */
  pauseVideo?: string;
  /** Video für die Starting-Soon-Szene (Loop) */
  startingVideo?: string;
  /** Stinger-Video (WebM mit Alpha) für den Take mit Transition */
  stinger?: string;
  /** Ab wann (ms) der Stinger das Bild verdeckt – dann wird umgeschnitten (Standard 800) */
  stingerCutMs?: number;
}

/** Laufender Stinger: Overlay spielt das Video ab `at` (Server-Zeit) */
export interface StingerPlay {
  id: number;
  at: number;
  cutMs: number;
}

export interface ProductionState {
  id: string;
  name: string;
  format: string;
  formatName: string;
  description: string;
  simulation: boolean;
  feeds: FeedState[];
  layouts: LayoutDef[];
  preview: Composition;
  program: Composition;
  lastTakeAt: number | null;
  audioFollow: boolean;
  autopilot: boolean;
  autopilotLayoutId: string;
  graphics: GraphicsState;
  alerts: Alert[];
  log: LogEntry[];
  insights: FeedInsight[];
  formatState: unknown;
  commentary: CommentaryInfo | null;
  branding: Branding;
  /** Take mit Stinger-Transition (Haken über dem Take-Knopf) */
  stingerTake: boolean;
  stingerPlay: StingerPlay | null;
}

export interface AppState {
  version: string;
  /** Kennung des ausgelieferten Web-Builds; ändert sie sich, laden Regie und Overlay neu */
  build: string | null;
  serverTime: number;
  obs: ObsStatus;
  twitch: { configured: boolean; title: string | null };
  productions: ProductionSummary[];
  formats: FormatInfo[];
  /** Fehler beim Laden der Produktions-Konfigurationen */
  configErrors: string[];
  production: ProductionState | null;
}

export interface ClientAction {
  type: 'action';
  action: string;
  payload?: unknown;
}

/** Pegel je Runner in dB (−60 = Stille); null = keine Quelle in OBS */
export type AudioLevels = Record<string, { game: number | null; mic: number | null }>;

export type ServerMessage =
  | { type: 'state'; state: AppState }
  | { type: 'error'; message: string }
  | { type: 'ok'; action: string }
  | { type: 'levels'; levels: AudioLevels };
