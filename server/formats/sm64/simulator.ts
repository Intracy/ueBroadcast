import type { RunSnapshot, Sm64Split } from '../../../shared/sm64';

/**
 * Spielweise eines simulierten Runners: Tempo im Verhältnis zur PB, wie stark es schwankt,
 * wie oft er resettet (früh / später im Run) und wie lange er zwischen Runs pausiert.
 */
export interface SimProfile {
  name: string;
  form: number;
  spread: number;
  resetEarly: number;
  resetLate: number;
  breakMs: [number, number];
  /** Verzögerter Start bei einer frischen Simulation */
  startMs: [number, number];
}

export const SIM_PROFILES: SimProfile[] = [
  // Jagt die Bestzeit: schnell, resettet bei schlechtem Start oft, kurze Pausen
  {
    name: 'Bestzeit-Jäger',
    form: 0.96,
    spread: 0.06,
    resetEarly: 0.12,
    resetLate: 0.03,
    breakMs: [20_000, 90_000],
    startMs: [0, 30_000],
  },
  // Bringt fast jeden Run ins Ziel, Tempo knapp über PB
  {
    name: 'Konstant',
    form: 1.01,
    spread: 0.03,
    resetEarly: 0.02,
    resetLate: 0.004,
    breakMs: [60_000, 180_000],
    startMs: [0, 60_000],
  },
  // Langsamer, aber spielt ohne Pause Run um Run
  {
    name: 'Grinder',
    form: 1.08,
    spread: 0.04,
    resetEarly: 0.01,
    resetLate: 0.003,
    breakMs: [10_000, 40_000],
    startMs: [0, 20_000],
  },
  // Mal sehr gut, mal schlecht, resettet öfter mitten im Run
  {
    name: 'Wackelig',
    form: 1.0,
    spread: 0.12,
    resetEarly: 0.06,
    resetLate: 0.03,
    breakMs: [30_000, 120_000],
    startMs: [30_000, 120_000],
  },
  // Gute Runs, aber lange Pausen dazwischen
  {
    name: 'Pausenmacher',
    form: 1.02,
    spread: 0.05,
    resetEarly: 0.03,
    resetLate: 0.01,
    breakMs: [5 * 60_000, 15 * 60_000],
    startMs: [60_000, 5 * 60_000],
  },
  // Fängt spät an, dann solide
  {
    name: 'Spätstarter',
    form: 1.04,
    spread: 0.05,
    resetEarly: 0.04,
    resetLate: 0.01,
    breakMs: [60_000, 4 * 60_000],
    startMs: [15 * 60_000, 30 * 60_000],
  },
];

interface SimRunner {
  feedId: string;
  pbMs: number;
  profile: SimProfile;
  /** Form des Tages: < 1 schneller als PB */
  form: number;
  phase: 'idle' | 'running';
  idx: number;
  ms: number;
  targets: number[];
  idleLeftMs: number;
}

export interface SimulatorOptions {
  splits: Sm64Split[];
  runners: Array<{ feedId: string; pbMs: number }>;
  speed: number;
  random?: () => number;
  emit: (feedId: string, snap: RunSnapshot) => void;
}

/**
 * Simuliert Runner mit LiveSplit-artigen Snapshots – für Demos, Proben und Tests
 * ohne echte Streams. Läuft um den Faktor `speed` schneller als Echtzeit.
 */
export class Sm64Simulator {
  private runners: SimRunner[];
  private timer: NodeJS.Timeout | null = null;
  private readonly rnd: () => number;

  constructor(private readonly opts: SimulatorOptions) {
    this.rnd = opts.random ?? Math.random;
    this.runners = opts.runners.map((r, i) => ({
      feedId: r.feedId,
      pbMs: r.pbMs,
      profile: SIM_PROFILES[i % SIM_PROFILES.length],
      form: SIM_PROFILES[i % SIM_PROFILES.length].form,
      phase: 'idle',
      idx: 0,
      ms: 0,
      targets: [],
      idleLeftMs: 0,
    }));
  }

  /** Startet die Runner versetzt mitten in ihren Runs, damit sofort etwas passiert. */
  warmStart(): void {
    const n = this.opts.splits.length;
    for (const r of this.runners) {
      if (this.rnd() < 0.15) {
        r.phase = 'idle';
        r.idleLeftMs = this.rnd() * 5 * 60_000;
        continue;
      }
      this.beginRun(r);
      r.idx = Math.floor(this.rnd() * Math.max(1, n - 3));
      r.ms = r.idx > 0 ? r.targets[r.idx - 1] + this.rnd() * 30_000 : this.rnd() * 60_000;
      this.emitRunning(r);
    }
  }

  /**
   * Frischer Start: alle Runner stehen am Anfang (noch kein Run), jeder mit eigener Spielweise
   * (Profile gemischt) und versetztem Start.
   */
  freshStart(): Array<{ feedId: string; profile: string }> {
    const order = SIM_PROFILES.map((p) => ({ p, k: this.rnd() })).sort((a, b) => a.k - b.k);
    return this.runners.map((r, i) => {
      r.profile = order[i % order.length].p;
      r.form = r.profile.form + (this.rnd() - 0.5) * 0.02;
      r.phase = 'idle';
      r.idx = 0;
      r.ms = 0;
      r.targets = [];
      const [a, b] = r.profile.startMs;
      r.idleLeftMs = a + this.rnd() * (b - a);
      this.opts.emit(r.feedId, { phase: 'NotRunning', splitIndex: -1, currentMs: 0 });
      return { feedId: r.feedId, profile: r.profile.name };
    });
  }

  private breakMs(r: SimRunner): number {
    const [a, b] = r.profile.breakMs;
    return a + this.rnd() * (b - a);
  }

  start(intervalMs = 500): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(intervalMs * this.opts.speed), intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private beginRun(r: SimRunner): void {
    const { splits } = this.opts;
    let prevAt = 0;
    let acc = 0;
    const p = r.profile;
    // Tagesform pendelt um das Tempo des Profils
    r.form = Math.min(p.form + p.spread, Math.max(p.form - p.spread, r.form + (this.rnd() - 0.5) * p.spread * 0.5));
    r.targets = splits.map((s, i) => {
      const at = s.pbAt ?? (i + 1) / splits.length;
      const segment = r.pbMs * (at - prevAt) * (r.form + (this.rnd() - 0.5) * p.spread);
      prevAt = at;
      acc += Math.max(5_000, segment);
      return Math.round(acc);
    });
    r.phase = 'running';
    r.idx = 0;
    r.ms = 0;
  }

  private emitRunning(r: SimRunner): void {
    this.opts.emit(r.feedId, { phase: 'Running', splitIndex: r.idx, currentMs: r.ms, rate: this.opts.speed });
  }

  /** Spielt `dtMs` virtuelle Zeit für alle Runner ab. */
  tick(dtMs: number): void {
    const n = this.opts.splits.length;
    for (const r of this.runners) {
      if (r.phase === 'idle') {
        r.idleLeftMs -= dtMs;
        if (r.idleLeftMs <= 0) {
          this.beginRun(r);
          this.emitRunning(r);
        }
        continue;
      }
      r.ms += dtMs;
      let splitDone = false;
      while (r.idx < n && r.ms >= r.targets[r.idx]) {
        // Reset-Wahrscheinlichkeit pro Split, am Anfang höher
        const resetChance = r.idx < 3 ? r.profile.resetEarly : r.profile.resetLate;
        if (this.rnd() < resetChance) {
          this.opts.emit(r.feedId, { phase: 'NotRunning', splitIndex: -1, currentMs: 0 });
          r.phase = 'idle';
          r.idleLeftMs = this.breakMs(r);
          splitDone = false;
          break;
        }
        r.idx += 1;
        splitDone = true;
      }
      if (r.phase === 'idle') continue;
      if (r.idx >= n) {
        const final = r.targets[n - 1];
        this.opts.emit(r.feedId, {
          phase: 'Ended',
          splitIndex: n,
          currentMs: final,
          finalMs: final,
          rate: this.opts.speed,
        });
        r.phase = 'idle';
        r.idleLeftMs = this.breakMs(r);
        if (final < r.pbMs) r.pbMs = final;
        continue;
      }
      if (splitDone || this.rnd() < 0.1) this.emitRunning(r);
    }
  }
}
