// Score V3 des „70 Star Invitational“: Performance (70 %) + Grind (30 %), max. 10.000 Punkte.
// Reine Rechenfunktionen ohne Zustand – Server (Tabelle) und Regie (Anzeige) nutzen dieselbe Logik.

export type Sm64Class = 'PRO' | 'CHALLENGER' | 'ROOKIE';
export const SM64_CLASSES: Sm64Class[] = ['PRO', 'CHALLENGER', 'ROOKIE'];

/** Gesamte Spielzeit des Events in Minuten (2 Tage × 8 Stunden) – Bezugsgröße der Grind-Punkte */
export const SCORE_EVENT_MINUTES = 960;
export const SCORE_MAX_PERFORMANCE = 7000;
export const SCORE_MAX_GRIND = 3000;
/** Rohpunkte, die 7.000 Performance-Punkten entsprechen */
const RAW_PERFORMANCE_FULL = 4800;

/** Stützstellen: Abweichung zur Zielzeit in % → Performance-Rate; dazwischen linear. */
const RATE_POINTS: Array<[number, number]> = [
  [-10, 150],
  [-5, 125],
  [0, 100],
  [10, 75],
  [20, 50],
  [30, 25],
];

/** Performance-Rate (25–150) für eine Abweichung zur Zielzeit in Prozent. */
export function performanceRate(deviationPct: number): number {
  const first = RATE_POINTS[0];
  const last = RATE_POINTS[RATE_POINTS.length - 1];
  if (!Number.isFinite(deviationPct)) return last[1];
  if (deviationPct <= first[0]) return first[1];
  if (deviationPct >= last[0]) return last[1];
  for (let i = 1; i < RATE_POINTS.length; i++) {
    const [x1, y1] = RATE_POINTS[i];
    if (deviationPct <= x1) {
      const [x0, y0] = RATE_POINTS[i - 1];
      return y0 + ((deviationPct - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return last[1];
}

/** Abweichung der Event-Bestzeit zur Zielzeit in Prozent (negativ = schneller). */
export function deviationPct(bestMs: number, targetMs: number): number {
  return (bestMs / targetMs - 1) * 100;
}

export interface ScoreRunInput {
  id: string;
  feedId: string;
  /** Run-Zeit in ms */
  ms: number;
  /** Abschlusszeitpunkt (ms seit 1970) – bestimmt die Reihenfolge */
  at: number;
}

export interface ScoreRunResult {
  id: string;
  feedId: string;
  /** Event-Bestzeit nach diesem Run */
  bestMs: number;
  deviationPct: number;
  rate: number;
  /** Anrechenbare Dauer in Minuten: min(Run-Zeit, Zielzeit) */
  creditedMin: number;
  performancePoints: number;
  grindPoints: number;
}

export interface RunnerScore {
  feedId: string;
  /** Ohne Zielzeit lässt sich nichts berechnen */
  targetMs: number | null;
  bestMs: number | null;
  deviationPct: number | null;
  /** Aktuelle Performance-Rate (gilt für den nächsten Run) */
  rate: number | null;
  finishes: number;
  /** Summe aller abgeschlossenen Run-Zeiten in ms */
  totalRunMs: number;
  /** Summe der anrechenbaren Run-Zeiten in ms */
  creditedMs: number;
  /** Gedeckelt bei 7.000 */
  performancePoints: number;
  /** Gedeckelt bei 3.000 */
  grindPoints: number;
  total: number;
}

export interface ScoreResult {
  runners: RunnerScore[];
  /** Punkte je Run (in Abschluss-Reihenfolge) */
  runs: ScoreRunResult[];
}

/**
 * Berechnet die Wertung aus der Run-Historie. Die Runs werden chronologisch abgearbeitet:
 * Jeder Run aktualisiert zuerst die Event-Bestzeit seines Runners und wird dann mit der daraus folgenden
 * Performance-Rate bewertet. Frühere Runs werden nie nachträglich aufgewertet.
 * Intern wird ungerundet gerechnet; gedeckelt werden nur die Summen.
 */
export function computeScores(
  runners: ReadonlyArray<{ feedId: string; targetMs: number | null }>,
  runs: ReadonlyArray<ScoreRunInput>,
): ScoreResult {
  const targets = new Map(runners.map((r) => [r.feedId, validTarget(r.targetMs)]));
  const acc = new Map(
    runners.map((r) => [
      r.feedId,
      { best: null as number | null, finishes: 0, totalRunMs: 0, creditedMs: 0, rawPerf: 0, rawGrind: 0 },
    ]),
  );
  const ordered = runs
    .map((run, index) => ({ run, index }))
    .filter(({ run }) => acc.has(run.feedId) && Number.isFinite(run.ms) && run.ms > 0)
    // Gleiche Zeitpunkte: Reihenfolge der Meldung
    .sort((a, b) => a.run.at - b.run.at || a.index - b.index)
    .map(({ run }) => run);

  const results: ScoreRunResult[] = [];
  for (const run of ordered) {
    const a = acc.get(run.feedId)!;
    a.best = a.best === null ? run.ms : Math.min(a.best, run.ms);
    a.finishes += 1;
    a.totalRunMs += run.ms;
    const target = targets.get(run.feedId) ?? null;
    if (target === null) continue;
    const dev = deviationPct(a.best, target);
    const rate = performanceRate(dev);
    const creditedMs = Math.min(run.ms, target);
    const minutes = creditedMs / 60_000;
    const performancePoints = ((minutes / 30) * rate * SCORE_MAX_PERFORMANCE) / RAW_PERFORMANCE_FULL;
    const grindPoints = (minutes / SCORE_EVENT_MINUTES) * SCORE_MAX_GRIND;
    a.creditedMs += creditedMs;
    a.rawPerf += performancePoints;
    a.rawGrind += grindPoints;
    results.push({
      id: run.id,
      feedId: run.feedId,
      bestMs: a.best,
      deviationPct: dev,
      rate,
      creditedMin: minutes,
      performancePoints,
      grindPoints,
    });
  }

  return {
    runs: results,
    runners: runners.map((r) => {
      const a = acc.get(r.feedId)!;
      const target = targets.get(r.feedId) ?? null;
      const dev = target !== null && a.best !== null ? deviationPct(a.best, target) : null;
      const performancePoints = Math.min(SCORE_MAX_PERFORMANCE, a.rawPerf);
      const grindPoints = Math.min(SCORE_MAX_GRIND, a.rawGrind);
      return {
        feedId: r.feedId,
        targetMs: target,
        bestMs: a.best,
        deviationPct: dev,
        rate: dev !== null ? performanceRate(dev) : null,
        finishes: a.finishes,
        totalRunMs: a.totalRunMs,
        creditedMs: a.creditedMs,
        performancePoints,
        grindPoints,
        total: performancePoints + grindPoints,
      };
    }),
  };
}

function validTarget(ms: number | null | undefined): number | null {
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** Punkte für die Anzeige: ganze Zahl mit Tausenderpunkt („4.213“). */
export function formatPoints(points: number): string {
  return Math.round(points).toLocaleString('de-DE');
}

/** Abweichung für die Anzeige: „−4,2 %“ / „+12,0 %“. */
export function formatDeviation(pct: number | null): string {
  if (pct === null) return '–';
  const s = Math.abs(pct).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${pct < 0 ? '−' : pct > 0 ? '+' : '±'}${s} %`;
}
