// Datenmodell des Formats „SM64 Marathon“ (Super Mario 64, 70 Stars).

import type { RunnerScore, Sm64Class } from './sm64Score';

export interface Sm64Split {
  name: string;
  /** Sterne insgesamt nach Abschluss dieses Splits */
  stars: number;
  /** Anteil der PB-Zeit am Ende dieses Splits (0–1), für Delta ohne LiveSplit-Delta */
  pbAt?: number;
}

export type Sm64Phase = 'idle' | 'running' | 'paused' | 'finished' | 'reset';

export type Sm64Scoring = 'bestTime' | 'finishedRuns' | 'totalStars' | 'score';

export interface Sm64Runner {
  feedId: string;
  name: string;
  phase: Sm64Phase;
  /** Index des aktuellen (noch offenen) Splits; = Anzahl abgeschlossener Splits */
  splitIndex: number;
  splitName: string | null;
  stars: number;
  /** Laufzeit in ms zum Zeitpunkt `at` */
  currentMs: number;
  at: number;
  /** Uhr-Geschwindigkeit (Simulation > 1) */
  rate: number;
  /** Abstand zur PB am letzten Split (negativ = schneller) */
  deltaMs: number | null;
  pbMs: number | null;
  /** Individuelle Zielzeit für den Score (Einstellungen → Runner) */
  targetMs: number | null;
  /** Klasse für Anzeige und Kommunikation, ohne Einfluss auf die Punkte */
  scoreClass: Sm64Class | null;
  bestEventMs: number | null;
  bestTodayMs: number | null;
  finishedRuns: number;
  finishedToday: number;
  resets: number;
  /** Summe aller erreichten Sterne über alle Runs des Events */
  totalStars: number;
  lastFinishMs: number | null;
  lastFinishAt: number | null;
  /** Quelle der letzten Daten: relay | manual | simulation */
  source: string | null;
  lastDataAt: number | null;
}

export interface Sm64LeaderboardRow {
  rank: number;
  feedId: string;
  name: string;
  value: string;
  bestEventMs: number | null;
  finishedRuns: number;
  totalStars: number;
  /** Scoring V4 dieses Runners (immer berechnet, auch wenn eine andere Wertung aktiv ist) */
  score: RunnerScore;
  scoreClass: Sm64Class | null;
}

/** Ein abgeschlossener, gewerteter Run (Grundlage des Scores). */
export interface Sm64Run {
  id: string;
  feedId: string;
  /** Run-Zeit in ms */
  ms: number;
  /** Abschlusszeitpunkt */
  at: number;
  /** Eventtag (YYYY-MM-DD) */
  day: string;
  /** relay | manual | simulation | admin */
  source: string;
}

/** Run mit den Punkten, die er beim Abschluss bekommen hat (für die Run-Liste der Regie). */
export interface Sm64RunView extends Sm64Run {
  name: string;
  /** null = Runner hat keine Zielzeit */
  points: {
    /** Event-Tag: 1 = Samstag, 2 = Sonntag */
    eventDay: 1 | 2;
    /** Zielzeit, die für diesen Run galt */
    targetMs: number;
    /** Referenzzeit (Schnitt der besten 3) nach diesem Run */
    refMs: number;
    rate: number;
    performance: number;
    grind: number;
    /** Gesamtstand des Runners nach diesem Run */
    total: number;
  } | null;
}

export interface Sm64State {
  scoring: Sm64Scoring;
  /** Speedrun-Kategorie, z. B. { id: '70', label: '70 Star' } */
  category: { id: string; label: string };
  goalStars: number;
  splits: Sm64Split[];
  runners: Sm64Runner[];
  leaderboard: Sm64LeaderboardRow[];
  eventBest: { feedId: string; name: string; ms: number; at: number } | null;
  /** Alle gewerteten Runs, neueste zuerst */
  runs: Sm64RunView[];
  day: string;
  simulationSpeed: number | null;
}

/** Snapshot, wie ihn das Split-Relay aus LiveSplit liefert. */
export interface RunSnapshot {
  phase: 'NotRunning' | 'Running' | 'Paused' | 'Ended';
  /** LiveSplit-Splitindex: −1 = nicht gestartet, sonst Index des aktuellen Splits */
  splitIndex: number;
  currentMs: number;
  deltaMs?: number | null;
  finalMs?: number | null;
  /** Uhr-Geschwindigkeit, nur für Simulation */
  rate?: number;
  /** Name des aktuellen Splits aus den eigenen LiveSplit-Splits des Runners */
  splitName?: string;
  /** Im laufenden Run wurde mindestens ein Split übersprungen (LiveSplit „Skip Split“) – der Run zählt nicht */
  skippedSplit?: boolean;
}
