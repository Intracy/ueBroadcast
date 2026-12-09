// Scoring V4 des „70 Star Invitational“: Performance (60 %) + Grind (40 %), max. 10.000 Punkte.
// Eins zu eins nach der Referenzimplementierung scoring_v4.py / scoring_v4.js (Formel-Export V4).
// Reine Rechenfunktionen ohne Zustand – Server (Tabelle) und Regie (Anzeige) nutzen dieselbe Logik.

export type Sm64Class = 'PRO' | 'CHALLENGER' | 'ROOKIE';
export const SM64_CLASSES: Sm64Class[] = ['PRO', 'CHALLENGER', 'ROOKIE'];

/** Gesamte Spielzeit des Events in Minuten (2 Tage × 8 Stunden) */
export const SCORE_EVENT_MINUTES = 960;
export const SCORE_MAX_PERFORMANCE = 6000;
export const SCORE_MAX_GRIND = 4000;
/** Höchster Performance-Faktor – Bezugsgröße der Performance-Punkte */
export const SCORE_RATE_MAX = 1.15;
/** Sonntags-Zielzeit: höchstens ±5 % um die ursprüngliche Zielzeit */
export const SCORE_RECAL_LIMIT = 0.05;

/** Stützstellen: Abweichung zur Zielzeit in % → Performance-Faktor; dazwischen linear, außerhalb konstant. */
const RATE_POINTS: Array<[number, number]> = [
  [-15, 1.15],
  [-5, 1.0],
  [5, 1.0],
  [25, 0.7],
];

/** Performance-Faktor (0,70–1,15) für eine Abweichung zur Zielzeit in Prozent. */
export function performanceRate(deviationPct: number): number {
  const first = RATE_POINTS[0];
  const last = RATE_POINTS[RATE_POINTS.length - 1];
  if (Number.isNaN(deviationPct)) return last[1];
  if (deviationPct <= first[0]) return first[1];
  if (deviationPct >= last[0]) return last[1];
  for (let i = 0; i < RATE_POINTS.length - 1; i++) {
    const [x0, y0] = RATE_POINTS[i];
    const [x1, y1] = RATE_POINTS[i + 1];
    if (deviationPct >= x0 && deviationPct <= x1) return y0 + ((y1 - y0) * (deviationPct - x0)) / (x1 - x0);
  }
  return last[1];
}

/** Referenzzeit: Durchschnitt der (bis zu) 3 schnellsten Zeiten. */
export function best3Avg(times: readonly number[]): number {
  const best = [...times].sort((a, b) => a - b).slice(0, 3);
  return best.reduce((s, x) => s + x, 0) / best.length;
}

/** Sonntags-Zielzeit: Schnitt der besten 3 Samstags-Runs, begrenzt auf ±5 % um die Zielzeit. */
export function day2Target(targetMs: number, saturdayMs: readonly number[]): number {
  if (!saturdayMs.length) return targetMs;
  return Math.min(
    Math.max(best3Avg(saturdayMs), targetMs * (1 - SCORE_RECAL_LIMIT)),
    targetMs * (1 + SCORE_RECAL_LIMIT),
  );
}

/** Abweichung der Referenzzeit zur Zielzeit in Prozent (negativ = schneller). */
export function deviationPct(refMs: number, targetMs: number): number {
  return (refMs / targetMs - 1) * 100;
}

export interface ScoreRunInput {
  id: string;
  feedId: string;
  /** Run-Zeit in ms */
  ms: number;
  /** Abschlusszeitpunkt (ms seit 1970) – bestimmt die Reihenfolge */
  at: number;
  /** Kalendertag (YYYY-MM-DD). Der erste Tag mit Runs ist Event-Tag 1 (Samstag), jeder spätere Tag 2 (Sonntag). */
  day?: string;
}

export interface ScoreRunResult {
  id: string;
  feedId: string;
  /** Event-Tag: 1 = Samstag, 2 = Sonntag */
  eventDay: 1 | 2;
  /** Zielzeit, die für diesen Run galt (am Sonntag angepasst) */
  targetMs: number;
  /** Referenzzeit nach diesem Run (Schnitt der besten 3 bisherigen Runs) */
  refMs: number;
  deviationPct: number;
  rate: number;
  /** Anrechenbare Dauer in Minuten: min(Run-Zeit, Zielzeit) */
  creditedMin: number;
  /** Punkte, die dieser Run gebracht hat (vor den Deckeln) */
  performancePoints: number;
  grindPoints: number;
  /** Stand nach diesem Run (gedeckelt) */
  performanceTotal: number;
  grindTotal: number;
  total: number;
}

export interface RunnerScore {
  feedId: string;
  /** Ursprüngliche Zielzeit; ohne Zielzeit lässt sich nichts berechnen */
  targetMs: number | null;
  /** Zielzeit, die heute gilt (sonntags angepasst) */
  dayTargetMs: number | null;
  /** Schnellster abgeschlossener Run */
  bestMs: number | null;
  /** Referenzzeit: Schnitt der besten 3 Runs (Grundlage des Faktors) */
  refMs: number | null;
  deviationPct: number | null;
  /** Aktueller Performance-Faktor (gilt für den nächsten Run) */
  rate: number | null;
  finishes: number;
  /** Summe aller abgeschlossenen Run-Zeiten in ms */
  totalRunMs: number;
  /** Summe der anrechenbaren Run-Zeiten in ms */
  creditedMs: number;
  /** Gedeckelt bei 6.000 */
  performancePoints: number;
  /** Gedeckelt bei 4.000 */
  grindPoints: number;
  total: number;
}

export interface ScoreResult {
  runners: RunnerScore[];
  /** Punkte je Run (in Abschluss-Reihenfolge) */
  runs: ScoreRunResult[];
}

/**
 * Berechnet die Wertung aus der kompletten Run-Historie (bei jeder Korrektur neu, nie inkrementell).
 * Je Runner chronologisch: Run zur Liste, Referenzzeit = Schnitt der besten 3, Faktor aus der Abweichung zur
 * Zielzeit des Tages, Punkte für min(Run-Zeit, Zielzeit). Frühere Runs werden nie nachträglich verändert.
 * `today` (YYYY-MM-DD) bestimmt, welche Zielzeit in der Übersicht als „heute“ gilt.
 */
export function computeScores(
  runners: ReadonlyArray<{ feedId: string; targetMs: number | null }>,
  runs: ReadonlyArray<ScoreRunInput>,
  today?: string,
): ScoreResult {
  const known = new Set(runners.map((r) => r.feedId));
  const ordered = runs
    .map((run, index) => ({ run, index }))
    .filter(({ run }) => known.has(run.feedId) && Number.isFinite(run.ms) && run.ms > 0)
    // Gleiche Zeitpunkte: Reihenfolge der Meldung
    .sort((a, b) => a.run.at - b.run.at || a.index - b.index)
    .map(({ run }) => run);

  // Event-Tag: der erste Kalendertag mit Runs ist Samstag (1), alles danach Sonntag (2)
  const days = ordered.map((r) => r.day).filter((d): d is string => typeof d === 'string');
  const firstDay = days.length ? days.reduce((a, b) => (b < a ? b : a)) : null;
  const eventDay = (day: string | undefined): 1 | 2 => (firstDay && day && day > firstDay ? 2 : 1);

  const results: ScoreRunResult[] = [];
  const summary = runners.map((r): RunnerScore => {
    const target = validTarget(r.targetMs);
    const own = ordered.filter((x) => x.feedId === r.feedId);
    const saturday = own.filter((x) => eventDay(x.day) === 1).map((x) => x.ms);
    const targets = target === null ? null : { 1: target, 2: day2Target(target, saturday) };
    const seen: number[] = [];
    let perf = 0;
    let grind = 0;
    let creditedMs = 0;
    for (const run of own) {
      seen.push(run.ms);
      if (!targets) continue;
      const day = eventDay(run.day);
      const t = targets[day];
      const ref = best3Avg(seen);
      const dev = deviationPct(ref, t);
      const f = performanceRate(dev);
      const durMs = Math.min(run.ms, t);
      const dur = durMs / 60_000;
      const performancePoints = ((dur * f) / (SCORE_EVENT_MINUTES * SCORE_RATE_MAX)) * SCORE_MAX_PERFORMANCE;
      const grindPoints = (dur / SCORE_EVENT_MINUTES) * SCORE_MAX_GRIND;
      perf += performancePoints;
      grind += grindPoints;
      creditedMs += durMs;
      const p = Math.min(perf, SCORE_MAX_PERFORMANCE);
      const g = Math.min(grind, SCORE_MAX_GRIND);
      results.push({
        id: run.id,
        feedId: run.feedId,
        eventDay: day,
        targetMs: t,
        refMs: ref,
        deviationPct: dev,
        rate: f,
        creditedMin: dur,
        performancePoints,
        grindPoints,
        performanceTotal: p,
        grindTotal: g,
        total: p + g,
      });
    }
    const ref = seen.length ? best3Avg(seen) : null;
    const dayTarget = targets ? targets[eventDay(today ?? days[days.length - 1])] : null;
    const dev = ref !== null && dayTarget !== null ? deviationPct(ref, dayTarget) : null;
    const performancePoints = Math.min(perf, SCORE_MAX_PERFORMANCE);
    const grindPoints = Math.min(grind, SCORE_MAX_GRIND);
    return {
      feedId: r.feedId,
      targetMs: target,
      dayTargetMs: dayTarget,
      bestMs: seen.length ? Math.min(...seen) : null,
      refMs: ref,
      deviationPct: dev,
      rate: dev !== null ? performanceRate(dev) : null,
      finishes: seen.length,
      totalRunMs: seen.reduce((s, x) => s + x, 0),
      creditedMs,
      performancePoints,
      grindPoints,
      total: performancePoints + grindPoints,
    };
  });

  results.sort((a, b) => ordered.findIndex((x) => x.id === a.id) - ordered.findIndex((x) => x.id === b.id));
  return { runners: summary, runs: results };
}

function validTarget(ms: number | null | undefined): number | null {
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** Punkte für die Anzeige: ganze Zahl mit Tausenderpunkt („4.213“). */
export function formatPoints(points: number): string {
  return Math.round(points).toLocaleString('de-DE');
}

/** Faktor für die Anzeige: „1,15“. */
export function formatRate(rate: number | null): string {
  return rate === null ? '–' : rate.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Abweichung für die Anzeige: „−4,2 %“ / „+12,0 %“. */
export function formatDeviation(pct: number | null): string {
  if (pct === null) return '–';
  const s = Math.abs(pct).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${pct < 0 ? '−' : pct > 0 ? '+' : '±'}${s} %`;
}
