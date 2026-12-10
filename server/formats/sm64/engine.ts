import type {
  RunSnapshot,
  Sm64LeaderboardRow,
  Sm64Run,
  Sm64RunView,
  Sm64Runner,
  Sm64Scoring,
  Sm64Split,
  Sm64State,
} from '../../../shared/sm64';
import { computeScores, formatPoints, type ScoreResult, type Sm64Class } from '../../../shared/sm64Score';
import { formatDelta, formatDuration } from '../../../shared/format';
import type { FormatContext } from '../types';
import { ActionError } from '../types';
import { liveMs } from './radar';
import { progressLabel, runProgress } from '../../../shared/sm64Categories';

export interface EngineOptions {
  /** Kategorie-Kennung (z. B. „70“) – gespeicherte Runs anderer Kategorien werden nicht übernommen */
  category?: string;
  goalStars: number;
  splits: Sm64Split[];
  scoring: Sm64Scoring;
  runners: Array<{
    feedId: string;
    name: string;
    pbMs: number | null;
    targetMs?: number | null;
    scoreClass?: Sm64Class | null;
  }>;
}

interface RunFlags {
  endphase: boolean;
  pbPace: boolean;
  /** Im Run wurde ein Split übersprungen – er zählt nicht */
  skipped?: boolean;
  /** PB vor dem Zieleinlauf (falls das Ziel in LiveSplit rückgängig gemacht wird) */
  pbBefore?: number | null;
  /** Ziel gemeldet, ohne dass der Run verfolgt wurde – nur einmal melden */
  ignoredEnd?: boolean;
}

const localDay = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Run-Logik für SM64: wandelt LiveSplit-Snapshots (Relay, Simulator, manuelle Bedienung)
 * in Runner-Zustände, zählt Sterne, erkennt PBs/Event-Bestzeiten und löst Alarme aus.
 */
export class Sm64Engine {
  readonly splits: Sm64Split[];
  readonly goalStars: number;
  readonly category: string;
  scoring: Sm64Scoring;
  runners: Sm64Runner[];
  eventBest: Sm64State['eventBest'] = null;
  day: string;
  /** Alle gewerteten (abgeschlossenen) Runs in Meldungs-Reihenfolge */
  runs: Sm64Run[] = [];
  private runSeq = 0;
  /** Simulation wurde frisch gestartet: keine Vorgeschichte mehr anlegen (auch nach Neustart) */
  freshSimulation = false;
  private flags = new Map<string, RunFlags>();
  /** Je Runner im laufenden Run: LiveSplit-Splitstand und Sterne aus den eigenen Split-Namen */
  private live = new Map<string, LiveSplitTrack>();

  constructor(
    opts: EngineOptions,
    private readonly ctx: Pick<FormatContext, 'now' | 'alert' | 'log' | 'changed'>,
  ) {
    this.splits = opts.splits;
    this.goalStars = opts.goalStars;
    this.category = opts.category ?? '70';
    this.scoring = opts.scoring;
    const now = ctx.now();
    this.day = localDay(now);
    this.runners = opts.runners.map((r) => ({
      feedId: r.feedId,
      name: r.name,
      phase: 'idle',
      splitIndex: 0,
      splitName: this.splits[0]?.name ?? null,
      stars: 0,
      currentMs: 0,
      at: now,
      rate: 1,
      deltaMs: null,
      pbMs: r.pbMs,
      targetMs: r.targetMs ?? null,
      scoreClass: r.scoreClass ?? null,
      bestEventMs: null,
      bestTodayMs: null,
      finishedRuns: 0,
      finishedToday: 0,
      resets: 0,
      totalStars: 0,
      lastFinishMs: null,
      lastFinishAt: null,
      source: null,
      lastDataAt: null,
    }));
  }

  /** Event-Statistik auf null: Läufe, Resets, Sterne gesamt, Bestzeiten. PBs und laufende Runs bleiben. */
  resetStats(): void {
    this.runs = [];
    this.eventBest = null;
    for (const r of this.runners) {
      r.bestEventMs = null;
      r.bestTodayMs = null;
      r.finishedRuns = 0;
      r.finishedToday = 0;
      r.resets = 0;
      r.totalStars = 0;
      r.lastFinishMs = null;
      r.lastFinishAt = null;
    }
  }

  /** Alles auf Anfang: Statistik leer, kein laufender Run, Eventtag ab heute. PBs und Zielzeiten bleiben. */
  resetAll(): void {
    this.resetStats();
    this.flags.clear();
    this.runSeq = 0;
    const now = this.ctx.now();
    this.day = localDay(now);
    for (const r of this.runners) {
      Object.assign(r, {
        phase: 'idle',
        splitIndex: 0,
        splitName: this.splits[0]?.name ?? null,
        stars: 0,
        currentMs: 0,
        at: now,
        rate: 1,
        deltaMs: null,
      });
    }
  }

  runner(feedId: string): Sm64Runner {
    const r = this.runners.find((x) => x.feedId === feedId);
    if (!r) throw new ActionError(`Unbekannter Runner "${feedId}"`);
    return r;
  }

  private rollDay(now: number): void {
    const day = localDay(now);
    if (day === this.day) return;
    this.day = day;
    for (const r of this.runners) {
      r.finishedToday = 0;
      r.bestTodayMs = null;
    }
    this.ctx.log('sm64', `Neuer Eventtag ${day}`);
  }

  /** Verarbeitet einen Zustand, wie ihn LiveSplit meldet. Gibt true zurück, wenn sich etwas Wesentliches geändert hat. */
  applySnapshot(feedId: string, snap: RunSnapshot, source: string): boolean {
    const r = this.runner(feedId);
    const now = this.ctx.now();
    this.rollDay(now);
    r.source = source;
    r.lastDataAt = now;
    const n = this.splits.length;
    const wasActive = r.phase === 'running' || r.phase === 'paused';
    let significant = false;

    switch (snap.phase) {
      case 'NotRunning': {
        if (wasActive) {
          this.reset(r);
          significant = true;
        }
        break;
      }
      case 'Running':
      case 'Paused': {
        // Letzten Split in LiveSplit rückgängig gemacht: Ziel zurücknehmen, der Run läuft weiter
        if (
          r.phase === 'finished' &&
          snap.splitIndex > 0 &&
          r.lastFinishMs !== null &&
          snap.currentMs >= r.lastFinishMs - 2000
        ) {
          this.revertFinish(r, now);
          significant = true;
        } else if (!wasActive) {
          this.startRun(r, now);
          significant = true;
        }
        if (snap.skippedSplit) this.runFlags(r).skipped = true;
        const target = Math.max(0, Math.min(n - 1, snap.splitIndex));
        if (target > r.splitIndex) {
          for (let k = r.splitIndex; k < target; k++) {
            this.completeSplit(r, k, snap.currentMs, k === target - 1 ? snap.deltaMs : undefined);
          }
          significant = true;
        } else if (target < r.splitIndex) {
          // Split rückgängig gemacht
          r.splitIndex = target;
          r.stars = target > 0 ? this.splits[target - 1].stars : 0;
          r.splitName = this.splits[target]?.name ?? null;
          significant = true;
        }
        // Sterne aus den Split-Namen des Runners (z. B. „BoB (8)“), wenn er sie dort führt
        const named = this.trackLiveSplit(r, snap);
        if (named !== null && named !== r.stars) {
          r.stars = named;
          significant = true;
        }
        // Eigener Split-Name des Runners (aus LiveSplit) hat Vorrang vor dem Namen der Standard-Route
        if (snap.splitName) r.splitName = snap.splitName;
        const phase = snap.phase === 'Running' ? 'running' : 'paused';
        if (r.phase !== phase) significant = true;
        r.phase = phase;
        r.currentMs = snap.currentMs;
        r.at = now;
        r.rate = snap.rate ?? 1;
        break;
      }
      case 'Ended': {
        if (r.phase === 'finished') break;
        const flags = this.runFlags(r);
        if (!wasActive) {
          // Ziel ohne verfolgten Run (z. B. altes Ergebnis in LiveSplit oder Relay erst im Ziel verbunden):
          // nicht werten, die Regie kann ihn bei Bedarf nachtragen
          if (!flags.ignoredEnd) {
            flags.ignoredEnd = true;
            this.ctx.alert(
              'warning',
              `${r.name}: LiveSplit meldet ein Ziel (${formatDuration(snap.finalMs ?? snap.currentMs)}), der Run wurde aber nicht verfolgt – zählt nicht, bei Bedarf unter „Runs“ nachtragen`,
              { feedId: r.feedId, key: `untracked-end-${r.feedId}`, cooldownMs: 10 * 60_000 },
            );
          }
          break;
        }
        if (flags.skipped || snap.skippedSplit) {
          // Nicht alle Splits gespielt: wie ein Reset, der Run zählt nicht
          this.ctx.alert('warning', `${r.name}: Run mit übersprungenem Split beendet – zählt nicht`, {
            feedId: r.feedId,
          });
          this.reset(r);
          flags.ignoredEnd = true;
          significant = true;
          break;
        }
        for (let k = r.splitIndex; k < n; k++)
          this.completeSplit(r, k, snap.currentMs, k === n - 1 ? snap.deltaMs : undefined);
        this.finish(r, snap.finalMs ?? snap.currentMs, now);
        significant = true;
        break;
      }
    }
    return significant;
  }

  private runFlags(r: Sm64Runner): RunFlags {
    let flags = this.flags.get(r.feedId);
    if (!flags) {
      flags = { endphase: false, pbPace: false };
      this.flags.set(r.feedId, flags);
    }
    return flags;
  }

  /** Ziel in LiveSplit rückgängig gemacht: gewerteten Run wieder entfernen, Run läuft im letzten Split weiter. */
  private revertFinish(r: Sm64Runner, now: number): void {
    const flags = this.runFlags(r);
    const last = this.runs
      .filter((x) => x.feedId === r.feedId && x.source !== 'admin')
      .reduce<Sm64Run | null>((acc, x) => (!acc || x.at >= acc.at ? x : acc), null);
    if (last) {
      this.runs = this.runs.filter((x) => x !== last);
      this.afterRunsChanged([r.feedId], { [r.feedId]: -1 });
    }
    if (flags.pbBefore !== undefined) r.pbMs = flags.pbBefore;
    r.phase = 'running';
    r.splitIndex = this.splits.length;
    r.at = now;
    this.ctx.log('run', `${r.name}: Ziel in LiveSplit zurückgenommen – Run läuft weiter, zählt noch nicht`);
  }

  /**
   * Verfolgt den Splitstand, wie LiveSplit ihn meldet (unabhängig von der Länge der Standard-Route), und liest
   * die Sternzahl aus dem Namen des gerade abgeschlossenen Splits. Jeder Runner hat eigene Splits: Die Vorlage
   * der Kategorie kennt seine Route nicht. Gibt die Sterne laut Split-Namen zurück, oder null, solange kein
   * Split-Name dieses Runs eine Sternzahl trug (dann gilt weiter die Vorlage).
   */
  private trackLiveSplit(r: Sm64Runner, snap: RunSnapshot): number | null {
    const raw = Math.max(0, snap.splitIndex);
    let lv = this.live.get(r.feedId);
    if (!lv) {
      lv = { idx: 0, name: null, named: false, starsAt: [0] };
      this.live.set(r.feedId, lv);
    }
    if (raw > lv.idx) {
      const before = lv.starsAt[lv.idx] ?? 0;
      // Nur bei genau einem neuen Split wissen wir, wie er hieß (der Name kam mit der Meldung davor)
      const parsed = raw === lv.idx + 1 && lv.name ? starsFromSplitName(lv.name, before, this.goalStars) : null;
      if (parsed !== null) lv.named = true;
      for (let k = lv.idx + 1; k <= raw; k++) lv.starsAt[k] = k === raw && parsed !== null ? parsed : before;
    } else if (raw < lv.idx) {
      // Split in LiveSplit rückgängig gemacht
      lv.starsAt.length = raw + 1;
    }
    lv.idx = raw;
    if (snap.splitName) lv.name = snap.splitName;
    return lv.named ? (lv.starsAt[raw] ?? 0) : null;
  }

  private startRun(r: Sm64Runner, now: number): void {
    this.live.delete(r.feedId);
    r.phase = 'running';
    r.splitIndex = 0;
    r.splitName = this.splits[0]?.name ?? null;
    r.stars = 0;
    r.currentMs = 0;
    r.at = now;
    r.deltaMs = null;
    this.flags.set(r.feedId, { endphase: false, pbPace: false });
    this.ctx.log('run', `${r.name} startet einen Run`);
  }

  private completeSplit(r: Sm64Runner, k: number, currentMs: number, deltaMs: number | null | undefined): void {
    const split = this.splits[k];
    r.splitIndex = k + 1;
    r.stars = split.stars;
    r.splitName = this.splits[k + 1]?.name ?? null;
    if (deltaMs !== undefined) {
      r.deltaMs = deltaMs;
    } else if (r.pbMs !== null && split.pbAt !== undefined) {
      r.deltaMs = Math.round(currentMs - r.pbMs * split.pbAt);
    }
    const flags = this.flags.get(r.feedId) ?? { endphase: false, pbPace: false };
    this.flags.set(r.feedId, flags);
    const n = this.splits.length;
    const progress = runProgress(r.stars, r.splitIndex, this.goalStars, n);
    const label = progressLabel(r.stars, r.splitIndex, this.goalStars, n);
    const remaining =
      this.goalStars >= 16 ? `noch ${this.goalStars - r.stars} Sterne` : `noch ${n - r.splitIndex} Splits`;
    if (progress >= 0.85 && !flags.endphase && r.splitIndex < n) {
      flags.endphase = true;
      this.ctx.alert('highlight', `${r.name} in der Endphase – ${label}`, {
        feedId: r.feedId,
        key: `endphase-${r.feedId}`,
        cooldownMs: 10 * 60_000,
      });
    }
    if (r.deltaMs !== null && r.deltaMs < 0 && progress >= 0.5 && !flags.pbPace && r.splitIndex < n) {
      flags.pbPace = true;
      this.ctx.alert('highlight', `${r.name} auf PB-Pace (${formatDelta(r.deltaMs)}), ${remaining}`, {
        feedId: r.feedId,
        key: `pbpace-${r.feedId}`,
        cooldownMs: 10 * 60_000,
        marker: true,
      });
    }
  }

  private reset(r: Sm64Runner): void {
    this.live.delete(r.feedId);
    r.totalStars += r.stars;
    r.resets += 1;
    this.ctx.log('run', `${r.name}: Reset bei ${r.stars} Sternen (${formatDuration(r.currentMs)})`);
    r.phase = 'reset';
    r.splitIndex = 0;
    r.splitName = this.splits[0]?.name ?? null;
    r.stars = 0;
    r.currentMs = 0;
    r.deltaMs = null;
  }

  private finish(r: Sm64Runner, ms: number, now: number): void {
    this.runFlags(r).pbBefore = r.pbMs;
    r.phase = 'finished';
    r.currentMs = ms;
    r.at = now;
    r.stars = this.goalStars;
    r.totalStars += this.goalStars;
    r.finishedRuns += 1;
    r.finishedToday += 1;
    r.lastFinishMs = ms;
    r.lastFinishAt = now;
    this.runs.push(this.newRun(r.feedId, ms, now, r.source ?? 'manual'));
    if (r.pbMs !== null) r.deltaMs = ms - r.pbMs;
    const time = formatDuration(ms, true);
    this.ctx.log('run', `${r.name} im Ziel: ${time}`);

    const newPb = r.pbMs === null || ms < r.pbMs;
    if (newPb) {
      const gain = r.pbMs !== null ? ` (${formatDelta(ms - r.pbMs)})` : '';
      r.pbMs = ms;
      this.ctx.alert('highlight', `Neue PB für ${r.name}: ${time}${gain}`, { feedId: r.feedId, marker: true });
    } else {
      this.ctx.alert('info', `${r.name} im Ziel: ${time}`, { feedId: r.feedId });
    }
    if (r.bestEventMs === null || ms < r.bestEventMs) r.bestEventMs = ms;
    if (r.bestTodayMs === null || ms < r.bestTodayMs) r.bestTodayMs = ms;
    if (!this.eventBest || ms < this.eventBest.ms) {
      const hadBest = this.eventBest !== null;
      this.eventBest = { feedId: r.feedId, name: r.name, ms, at: now };
      if (hadBest)
        this.ctx.alert('highlight', `Neue Event-Bestzeit: ${r.name} mit ${time}!`, { feedId: r.feedId, marker: true });
    }
  }

  // ------------------------------------------------------------ manuelle Bedienung

  /** Baut aus dem aktuellen Zustand einen Snapshot für manuelle Aktionen. */
  manual(feedId: string, action: string): void {
    const r = this.runner(feedId);
    const now = this.ctx.now();
    const ms = Math.round(liveMs(r, now));
    const active = r.phase === 'running' || r.phase === 'paused';
    const n = this.splits.length;
    const send = (snap: RunSnapshot) => this.applySnapshot(feedId, snap, 'manual');
    switch (action) {
      case 'start':
        if (active) throw new ActionError(`${r.name} läuft bereits`);
        send({ phase: 'Running', splitIndex: 0, currentMs: 0 });
        break;
      case 'split':
        if (!active) throw new ActionError(`${r.name} hat keinen laufenden Run`);
        if (r.splitIndex >= n - 1) send({ phase: 'Ended', splitIndex: n, currentMs: ms, finalMs: ms });
        else send({ phase: r.phase === 'paused' ? 'Paused' : 'Running', splitIndex: r.splitIndex + 1, currentMs: ms });
        break;
      case 'undo':
        if (!active || r.splitIndex === 0) throw new ActionError('Nichts rückgängig zu machen');
        send({ phase: r.phase === 'paused' ? 'Paused' : 'Running', splitIndex: r.splitIndex - 1, currentMs: ms });
        break;
      case 'pause':
        if (!active) throw new ActionError(`${r.name} hat keinen laufenden Run`);
        send({ phase: r.phase === 'paused' ? 'Running' : 'Paused', splitIndex: r.splitIndex, currentMs: ms });
        break;
      case 'reset':
        if (!active) throw new ActionError(`${r.name} hat keinen laufenden Run`);
        send({ phase: 'NotRunning', splitIndex: -1, currentMs: 0 });
        break;
      case 'finish':
        if (!active) throw new ActionError(`${r.name} hat keinen laufenden Run`);
        send({ phase: 'Ended', splitIndex: n, currentMs: ms, finalMs: ms });
        break;
      default:
        throw new ActionError(`Unbekannte Run-Aktion "${action}"`);
    }
  }

  // ------------------------------------------------------------ Auswertung

  /** Gesammelte Sterne inkl. des laufenden Runs. */
  static collected(r: Sm64Runner): number {
    return r.totalStars + (r.phase === 'running' || r.phase === 'paused' ? r.stars : 0);
  }

  // ------------------------------------------------------------ Run-Historie (Score)

  private newRun(feedId: string, ms: number, at: number, source: string): Sm64Run {
    this.runSeq += 1;
    return {
      id: `${feedId}-${at.toString(36)}-${this.runSeq}`,
      feedId,
      ms: Math.round(ms),
      at,
      day: localDay(at),
      source,
    };
  }

  /** Scoring V4 aus der kompletten Run-Historie (chronologisch, ohne rückwirkende Aufwertung). */
  score(): ScoreResult {
    return computeScores(
      this.runners.map((r) => ({ feedId: r.feedId, targetMs: r.targetMs })),
      this.runs,
      this.day,
    );
  }

  /** Runs für die Regie, neueste zuerst, mit den Punkten zum Zeitpunkt des Abschlusses. */
  runViews(score = this.score()): Sm64RunView[] {
    const points = new Map(score.runs.map((p) => [p.id, p]));
    const names = new Map(this.runners.map((r) => [r.feedId, r.name]));
    return [...this.runs]
      .sort((a, b) => b.at - a.at)
      .map((run) => {
        const p = points.get(run.id);
        return {
          ...run,
          name: names.get(run.feedId) ?? run.feedId,
          points: p
            ? {
                eventDay: p.eventDay,
                targetMs: p.targetMs,
                refMs: p.refMs,
                rate: p.rate,
                performance: p.performancePoints,
                grind: p.grindPoints,
                total: p.total,
              }
            : null,
        };
      });
  }

  /** Regie: abgeschlossenen Run nachtragen. */
  addRun(feedId: string, ms: number, at?: number): Sm64Run {
    const r = this.runner(feedId);
    checkRunMs(ms);
    const when = at ?? this.ctx.now();
    if (!Number.isFinite(when) || when <= 0) throw new ActionError('Ungültiger Abschlusszeitpunkt');
    const run = this.newRun(feedId, ms, when, 'admin');
    this.runs.push(run);
    this.afterRunsChanged([r.feedId], { [r.feedId]: 1 });
    this.ctx.log('sm64', `Run nachgetragen: ${r.name} ${formatDuration(run.ms, true)}`);
    return run;
  }

  /** Simulation: abgeschlossene Runs als Vorgeschichte eintragen (ohne einzelne Logbuch-Einträge). */
  seedRuns(runs: Array<{ feedId: string; ms: number; at: number }>, source = 'simulation'): void {
    const delta: Record<string, number> = {};
    for (const x of [...runs].sort((a, b) => a.at - b.at)) {
      this.runner(x.feedId);
      checkRunMs(x.ms);
      this.runs.push(this.newRun(x.feedId, x.ms, x.at, source));
      delta[x.feedId] = (delta[x.feedId] ?? 0) + 1;
    }
    if (!runs.length) return;
    this.afterRunsChanged(Object.keys(delta), delta);
    this.ctx.log('sm64', `Simulation: ${runs.length} abgeschlossene Runs als Vorgeschichte angelegt`);
  }

  /** Regie: Run korrigieren (Zeit, Runner oder Abschlusszeitpunkt). */
  updateRun(id: string, patch: { ms?: number; feedId?: string; at?: number }): void {
    const run = this.runs.find((x) => x.id === id);
    if (!run) throw new ActionError('Run nicht gefunden');
    const before = run.feedId;
    if (patch.ms !== undefined) {
      checkRunMs(patch.ms);
      run.ms = Math.round(patch.ms);
    }
    if (patch.feedId !== undefined) run.feedId = this.runner(patch.feedId).feedId;
    if (patch.at !== undefined) {
      if (!Number.isFinite(patch.at) || patch.at <= 0) throw new ActionError('Ungültiger Abschlusszeitpunkt');
      run.at = patch.at;
      run.day = localDay(patch.at);
    }
    const delta: Record<string, number> = {};
    if (before !== run.feedId) {
      delta[before] = -1;
      delta[run.feedId] = 1;
    }
    this.afterRunsChanged([before, run.feedId], delta);
    this.ctx.log('sm64', `Run korrigiert: ${this.runner(run.feedId).name} ${formatDuration(run.ms, true)}`);
  }

  /** Regie: Run löschen (zählt dann weder für Bestzeit noch für Punkte). */
  deleteRun(id: string): void {
    const run = this.runs.find((x) => x.id === id);
    if (!run) throw new ActionError('Run nicht gefunden');
    this.runs = this.runs.filter((x) => x !== run);
    this.afterRunsChanged([run.feedId], { [run.feedId]: -1 });
    this.ctx.log('sm64', `Run gelöscht: ${this.runner(run.feedId).name} ${formatDuration(run.ms, true)}`);
  }

  /** Nach einer Korrektur: Bestzeiten aus der Historie neu bestimmen, Zähler um die Differenz anpassen. */
  private afterRunsChanged(feedIds: string[], finishDelta: Record<string, number>): void {
    for (const feedId of new Set(feedIds)) {
      const r = this.runner(feedId);
      const own = this.runs.filter((x) => x.feedId === feedId);
      const d = finishDelta[feedId] ?? 0;
      r.finishedRuns = Math.max(0, r.finishedRuns + d);
      r.totalStars = Math.max(0, r.totalStars + d * this.goalStars);
      const today = own.filter((x) => x.day === this.day);
      r.finishedToday = today.length;
      r.bestEventMs = own.length ? Math.min(...own.map((x) => x.ms)) : null;
      r.bestTodayMs = today.length ? Math.min(...today.map((x) => x.ms)) : null;
      const last = own.reduce<Sm64Run | null>((acc, x) => (!acc || x.at >= acc.at ? x : acc), null);
      r.lastFinishMs = last?.ms ?? null;
      r.lastFinishAt = last?.at ?? null;
    }
    const best = this.runs.reduce<Sm64Run | null>((acc, x) => (!acc || x.ms < acc.ms ? x : acc), null);
    this.eventBest = best
      ? { feedId: best.feedId, name: this.runner(best.feedId).name, ms: best.ms, at: best.at }
      : null;
  }

  leaderboard(score = this.score()): Sm64LeaderboardRow[] {
    const rows = this.runners.map((r) => ({ r }));
    const col = Sm64Engine.collected;
    const scores = new Map(score.runners.map((x) => [x.feedId, x]));
    // Wertbar: Zielzeit vorhanden und mindestens ein gewerteter Run
    const scored = (r: Sm64Runner) => {
      const x = scores.get(r.feedId);
      return x && x.targetMs !== null && x.finishes > 0 ? x.total : null;
    };
    // Ohne Zeit hinten einsortieren (Infinity − Infinity wäre NaN)
    const byTime = (a: Sm64Runner, b: Sm64Runner) => {
      if (a.bestEventMs === null || b.bestEventMs === null) {
        return (a.bestEventMs === null ? 1 : 0) - (b.bestEventMs === null ? 1 : 0);
      }
      return a.bestEventMs - b.bestEventMs;
    };
    const cmp: Record<Sm64Scoring, (a: Sm64Runner, b: Sm64Runner) => number> = {
      bestTime: (a, b) => byTime(a, b) || col(b) - col(a),
      finishedRuns: (a, b) => b.finishedRuns - a.finishedRuns || byTime(a, b) || col(b) - col(a),
      totalStars: (a, b) => col(b) - col(a) || b.finishedRuns - a.finishedRuns,
      score: (a, b) => {
        const sa = scored(a);
        const sb = scored(b);
        if (sa === null || sb === null)
          return (sa === null ? 1 : 0) - (sb === null ? 1 : 0) || byTime(a, b) || col(b) - col(a);
        return sb - sa || byTime(a, b);
      },
    };
    rows.sort((a, b) => cmp[this.scoring](a.r, b.r));
    return rows.map(({ r }, i) => ({
      rank: i + 1,
      feedId: r.feedId,
      name: r.name,
      // Wertung „Beste Zeit“: nur die beste Event-Zeit, ohne fertigen Run ein Strich
      value:
        this.scoring === 'bestTime'
          ? r.bestEventMs !== null
            ? formatDuration(r.bestEventMs, true)
            : '–'
          : this.scoring === 'finishedRuns'
            ? `${r.finishedRuns} Runs`
            : this.scoring === 'score'
              ? scored(r) !== null
                ? formatPoints(scored(r)!)
                : '–'
              : `${col(r)} ★`,
      bestEventMs: r.bestEventMs,
      finishedRuns: r.finishedRuns,
      totalStars: col(r),
      score: scores.get(r.feedId)!,
      scoreClass: r.scoreClass,
    }));
  }

  serialize(): unknown {
    return {
      category: this.category,
      runners: this.runners,
      eventBest: this.eventBest,
      day: this.day,
      scoring: this.scoring,
      runs: this.runs,
      freshSimulation: this.freshSimulation || undefined,
    };
  }

  restore(data: unknown): void {
    const d = data as {
      runners?: Sm64Runner[];
      eventBest?: Sm64State['eventBest'];
      day?: string;
      scoring?: Sm64Scoring;
      category?: string;
      runs?: Sm64Run[];
      freshSimulation?: boolean;
    };
    if (d?.freshSimulation) this.freshSimulation = true;
    // Andere Kategorie (Zeiten, PBs und Sterne passen nicht): mit leerer Tabelle starten
    if ((d?.category ?? '70') !== this.category) {
      if (d?.scoring) this.scoring = d.scoring;
      return;
    }
    if (Array.isArray(d?.runners)) {
      for (const saved of d.runners) {
        const r = this.runners.find((x) => x.feedId === saved.feedId);
        if (!r) continue;
        Object.assign(r, {
          pbMs: saved.pbMs ?? r.pbMs,
          bestEventMs: saved.bestEventMs ?? null,
          bestTodayMs: saved.bestTodayMs ?? null,
          finishedRuns: saved.finishedRuns ?? 0,
          finishedToday: saved.finishedToday ?? 0,
          resets: saved.resets ?? 0,
          totalStars: saved.totalStars ?? 0,
          lastFinishMs: saved.lastFinishMs ?? null,
        });
      }
    }
    if (Array.isArray(d?.runs)) {
      const known = new Set(this.runners.map((r) => r.feedId));
      this.runs = d.runs
        .filter(
          (x) =>
            x &&
            typeof x.id === 'string' &&
            known.has(x.feedId) &&
            typeof x.ms === 'number' &&
            x.ms > 0 &&
            typeof x.at === 'number',
        )
        .map((x) => ({ ...x, day: typeof x.day === 'string' ? x.day : localDay(x.at), source: x.source ?? 'relay' }));
      this.runSeq = this.runs.length;
    }
    if (d?.eventBest) this.eventBest = d.eventBest;
    if (typeof d?.day === 'string') this.day = d.day;
    if (d?.scoring) this.scoring = d.scoring;
    this.rollDay(this.ctx.now());
  }
}

interface LiveSplitTrack {
  /** Splitindex laut LiveSplit */
  idx: number;
  /** Name des aktuellen Splits laut LiveSplit (der als Nächstes abgeschlossen wird) */
  name: string | null;
  /** Mindestens ein Split-Name dieses Runs trug eine Sternzahl */
  named: boolean;
  /** Sterne nach Split k (Index = Anzahl abgeschlossener Splits) */
  starsAt: number[];
}

/**
 * Sternzahl aus einem LiveSplit-Split-Namen, wie Mario-64-Runner sie oft führen: „BoB (8)“, „WF 15“, „[20] BitDW“,
 * „Lobby 8★“. Genommen wird die letzte Zahl, die zum Lauf passt: nicht kleiner als die Sterne davor und nicht
 * über dem Ziel (so bleibt z. B. „Bowser 2“ bei 30 Sternen ohne Wirkung). Uhrzeiten wie „1:23“ zählen nicht.
 */
export function starsFromSplitName(name: string, before: number, goalStars: number): number | null {
  const max = Math.max(goalStars, 120);
  const text = name.replace(/\d+[:.]\d+([:.]\d+)?/g, ' ');
  const nums = (text.match(/\d+/g) ?? []).map(Number).filter((n) => n >= before && n <= max && n > 0);
  return nums.length ? nums[nums.length - 1] : null;
}

function checkRunMs(ms: unknown): asserts ms is number {
  // Plausibel: 1 Sekunde bis 24 Stunden
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 1000 || ms > 86_400_000)
    throw new ActionError('Ungültige Run-Zeit');
}
