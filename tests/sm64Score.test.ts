import { describe, expect, it } from 'vitest';
import {
  best3Avg,
  computeScores,
  day2Target,
  formatDeviation,
  formatPoints,
  formatRate,
  performanceRate,
} from '../shared/sm64Score';
import { Sm64Engine } from '../server/formats/sm64/engine';
import { DEFAULT_SPLITS } from '../server/formats/sm64/splits';
import { assignDemoClasses, demoHistory, sm64Format } from '../server/formats/sm64';
import type { Sm64State } from '../shared/sm64';

const MIN = 60_000;

// Testvektoren aus „SM64_Scoring_V4_Formel_Export.md“ (Abschnitt 6)
describe('Scoring V4: Faktor', () => {
  it('trifft die Werte der Faktor-Tabelle', () => {
    const table: Array<[number, number]> = [
      [-20, 1.15],
      [-15, 1.15],
      [-10, 1.075],
      [-5, 1.0],
      [0, 1.0],
      [5, 1.0],
      [15, 0.85],
      [25, 0.7],
      [30, 0.7],
    ];
    for (const [dev, f] of table) expect(performanceRate(dev)).toBeCloseTo(f, 4);
  });

  it('bildet die Referenzzeit aus den besten 3 und passt die Sonntags-Zielzeit an', () => {
    expect(best3Avg([52.3, 51.8, 53.0, 50.4])).toBeCloseTo(51.5, 4);
    expect(best3Avg([50])).toBe(50);
    expect(day2Target(50, [52.3, 51.8, 53.0, 50.4])).toBeCloseTo(51.5, 4);
    expect(day2Target(60, [50, 51, 52])).toBeCloseTo(57, 4); // unter 95 % → begrenzt
    expect(day2Target(50, [60, 61, 62])).toBeCloseTo(52.5, 4); // über 105 % → begrenzt
    expect(day2Target(50, [])).toBe(50);
  });
});

/** Testfall in ms umrechnen und je Run die Werte der Tabelle prüfen. */
function checkCase(
  targetMin: number,
  runs: Array<[1 | 2, number]>,
  expected: Array<[number, number, number, number, number, number, number, number]>,
) {
  const day = (d: 1 | 2) => (d === 1 ? '2026-12-12' : '2026-12-13');
  const input = runs.map(([d, t], i) => ({ id: String(i + 1), feedId: 'a', ms: t * MIN, at: i + 1, day: day(d) }));
  const res = computeScores([{ feedId: 'a', targetMs: targetMin * MIN }], input);
  expect(res.runs).toHaveLength(expected.length);
  res.runs.forEach((r, i) => {
    const [ziel, ref, abw, faktor, perf, grind, gesamt] = expected[i].slice(1);
    expect(r.targetMs / MIN).toBeCloseTo(ziel, 4);
    expect(r.refMs / MIN).toBeCloseTo(ref, 4);
    expect(r.deviationPct).toBeCloseTo(abw, 3);
    expect(r.rate).toBeCloseTo(faktor, 4);
    expect(r.performanceTotal).toBeCloseTo(perf, 3);
    expect(r.grindTotal).toBeCloseTo(grind, 3);
    expect(r.total).toBeCloseTo(gesamt, 3);
  });
  return res;
}

describe('Scoring V4: Testfälle', () => {
  it('Testfall A – Zielzeit 50, Sonntags-Ziel 51,5', () => {
    const res = checkCase(
      50,
      [
        [1, 52.3],
        [1, 51.8],
        [1, 53.0],
        [1, 50.4],
        [2, 51.2],
        [2, 49.7],
        [2, 50.9],
      ],
      [
        [1, 50, 52.3, 4.6, 1.0, 271.7391, 208.3333, 480.0725],
        [2, 50, 52.05, 4.1, 1.0, 543.4783, 416.6667, 960.1449],
        [3, 50, 52.3667, 4.7333, 1.0, 815.2174, 625.0, 1440.2174],
        [4, 50, 51.5, 3.0, 1.0, 1086.9565, 833.3333, 1920.2899],
        [5, 51.5, 51.1333, -0.712, 1.0, 1365.2174, 1046.6667, 2411.8841],
        [6, 51.5, 50.4333, -2.0712, 1.0, 1635.3261, 1253.75, 2889.0761],
        [7, 51.5, 50.3333, -2.2654, 1.0, 1911.9565, 1465.8333, 3377.7899],
      ],
    );
    // Übersicht am Sonntag: Stand nach dem letzten Run, Sonntags-Ziel
    const x = computeScores(
      [{ feedId: 'a', targetMs: 50 * MIN }],
      res.runs.map((r, i) => ({
        id: r.id,
        feedId: 'a',
        ms: [52.3, 51.8, 53, 50.4, 51.2, 49.7, 50.9][i] * MIN,
        at: i + 1,
        day: i < 4 ? '2026-12-12' : '2026-12-13',
      })),
      '2026-12-13',
    ).runners[0];
    expect(x.total).toBeCloseTo(3377.7899, 3);
    expect(x.dayTargetMs! / MIN).toBeCloseTo(51.5, 4);
    expect(x.refMs! / MIN).toBeCloseTo(50.3333, 4);
    expect(x.bestMs).toBe(49.7 * MIN);
    expect(x.finishes).toBe(7);
  });

  it('Testfall B – Zielzeit 60, Faktor über 1, Sonntags-Ziel auf 57 begrenzt', () => {
    checkCase(
      60,
      [
        [1, 50.0],
        [1, 51.0],
        [1, 52.0],
        [2, 49.0],
      ],
      [
        [1, 60, 50.0, -16.6667, 1.15, 312.5, 208.3333, 520.8333],
        [2, 60, 50.5, -15.8333, 1.15, 631.25, 420.8333, 1052.0833],
        [3, 60, 51.0, -15.0, 1.15, 956.25, 637.5, 1593.75],
        [4, 57, 50.0, -12.2807, 1.1092, 1251.6376, 841.6667, 2093.3043],
      ],
    );
  });

  it('deckelt Performance bei 6.000 und Grind bei 4.000', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      id: String(i),
      feedId: 'a',
      ms: 50 * MIN,
      at: i,
      day: '2026-12-12',
    }));
    const { runners } = computeScores([{ feedId: 'a', targetMs: 60 * MIN }], many);
    expect(runners[0].performancePoints).toBe(6000);
    expect(runners[0].grindPoints).toBe(4000);
    expect(runners[0].total).toBe(10000);
  });

  it('vergibt ohne Zielzeit oder ohne Run keine Punkte', () => {
    const { runners } = computeScores(
      [
        { feedId: 'a', targetMs: null },
        { feedId: 'b', targetMs: 60 * MIN },
      ],
      [{ id: '1', feedId: 'a', ms: 55 * MIN, at: 1 }],
    );
    expect(runners[0]).toMatchObject({ total: 0, finishes: 1, bestMs: 55 * MIN, rate: null });
    expect(runners[1]).toMatchObject({ total: 0, finishes: 0, bestMs: null, rate: null });
  });

  it('rechnet nach einer Korrektur aus der kompletten Historie neu (Sonntags-Ziel folgt dem Samstag)', () => {
    const base = [
      { id: '1', feedId: 'a', ms: 50 * MIN, at: 1, day: '2026-12-12' },
      { id: '2', feedId: 'a', ms: 49 * MIN, at: 2, day: '2026-12-13' },
    ];
    const before = computeScores([{ feedId: 'a', targetMs: 60 * MIN }], base).runs[1];
    expect(before.targetMs / MIN).toBeCloseTo(57, 4);
    // Samstags-Run auf 62 min korrigiert → Sonntags-Ziel 62 (liegt innerhalb 57 bis 63)
    const after = computeScores([{ feedId: 'a', targetMs: 60 * MIN }], [{ ...base[0], ms: 62 * MIN }, base[1]]).runs[1];
    expect(after.targetMs / MIN).toBeCloseTo(62, 4);
  });

  it('formatiert Punkte, Faktor und Abweichung für die Anzeige', () => {
    expect(formatPoints(4213.6)).toBe('4.214');
    expect(formatRate(1.10916)).toBe('1,11');
    expect(formatRate(null)).toBe('–');
    expect(formatDeviation(-4.25)).toBe('−4,3 %');
    expect(formatDeviation(12)).toBe('+12,0 %');
  });
});

describe('Score in der SM64-Engine', () => {
  function setup() {
    let now = Date.UTC(2026, 11, 12, 12);
    const engine = new Sm64Engine(
      {
        goalStars: 70,
        splits: DEFAULT_SPLITS,
        scoring: 'score',
        runners: [
          { feedId: 'r1', name: 'Alpha', pbMs: null, targetMs: 60 * MIN, scoreClass: 'PRO' },
          { feedId: 'r2', name: 'Beta', pbMs: null, targetMs: 50 * MIN, scoreClass: 'ROOKIE' },
          { feedId: 'r3', name: 'Gamma', pbMs: null },
        ],
      },
      { now: () => now, alert: () => undefined, log: () => undefined, changed: () => undefined },
    );
    const finish = (feedId: string, ms: number) => {
      engine.applySnapshot(feedId, { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
      now += ms;
      engine.applySnapshot(feedId, { phase: 'Ended', splitIndex: 15, currentMs: ms, finalMs: ms }, 'relay');
    };
    return { engine, finish, tick: (ms: number) => (now += ms) };
  }

  it('protokolliert Zieleinläufe als Runs und sortiert nach Punkten', () => {
    const { engine, finish } = setup();
    finish('r1', 66 * MIN);
    finish('r2', 45 * MIN);
    finish('r3', 40 * MIN);
    expect(engine.runs).toHaveLength(3);
    expect(engine.runs[0]).toMatchObject({ feedId: 'r1', ms: 66 * MIN, source: 'relay' });
    const board = engine.leaderboard();
    // V4: Alpha 60 min angerechnet × 0,925 → 301,6 + 250 = 551,6; Beta 45 min × 1,075 → 262,9 + 187,5 = 450,4
    // Gamma ohne Zielzeit hinten
    expect(board.map((r) => r.feedId)).toEqual(['r1', 'r2', 'r3']);
    expect(board[0].score.total).toBeCloseTo(551.63, 1);
    expect(board[1].score.total).toBeCloseTo(450.41, 1);
    expect(board[0].value).toBe(formatPoints(board[0].score.total));
    expect(board[2].value).toBe('–');
    expect(board[1].scoreClass).toBe('ROOKIE');
  });

  it('lässt Runs nachtragen, korrigieren und löschen und rechnet neu', () => {
    const { engine, finish } = setup();
    finish('r1', 66 * MIN);
    const added = engine.addRun('r1', 54 * MIN);
    expect(engine.runner('r1')).toMatchObject({ finishedRuns: 2, bestEventMs: 54 * MIN, totalStars: 140 });
    expect(engine.score().runners[0].finishes).toBe(2);

    engine.updateRun(added.id, { ms: 57 * MIN });
    expect(engine.runner('r1').bestEventMs).toBe(57 * MIN);
    expect(engine.eventBest).toMatchObject({ feedId: 'r1', ms: 57 * MIN });

    engine.updateRun(added.id, { feedId: 'r2' });
    expect(engine.runner('r1')).toMatchObject({ finishedRuns: 1, bestEventMs: 66 * MIN });
    expect(engine.runner('r2')).toMatchObject({ finishedRuns: 1, bestEventMs: 57 * MIN });

    engine.deleteRun(added.id);
    expect(engine.runner('r2')).toMatchObject({ finishedRuns: 0, bestEventMs: null, totalStars: 0 });
    expect(engine.runs).toHaveLength(1);
    expect(() => engine.addRun('r1', 0)).toThrow('Ungültige Run-Zeit');
    expect(() => engine.deleteRun('gibt-es-nicht')).toThrow('Run nicht gefunden');
  });

  it('behält die Run-Historie über einen Neustart', () => {
    const a = setup();
    a.finish('r1', 58 * MIN);
    a.engine.addRun('r2', 49 * MIN);
    const saved = JSON.parse(JSON.stringify(a.engine.serialize()));
    const b = setup();
    b.engine.restore(saved);
    expect(b.engine.runs).toHaveLength(2);
    expect(b.engine.score().runners.map((r) => Math.round(r.total))).toEqual(
      a.engine.score().runners.map((r) => Math.round(r.total)),
    );
    // Neue Runs nach dem Neustart bekommen eine eindeutige ID
    b.engine.addRun('r1', 59 * MIN);
    expect(new Set(b.engine.runs.map((r) => r.id)).size).toBe(3);
  });

  it('leert die Run-Historie beim Zurücksetzen der Statistik', () => {
    const { engine, finish } = setup();
    finish('r1', 58 * MIN);
    engine.resetStats();
    expect(engine.runs).toHaveLength(0);
    expect(engine.eventBest).toBeNull();
  });
});

describe('Score im Simulationsmodus', () => {
  const ctx = (simulation: boolean) => ({
    now: () => Date.UTC(2026, 11, 12, 15),
    alert: () => undefined,
    log: () => undefined,
    changed: () => undefined,
    simulation,
    simulationSpeed: 6,
    feeds: () => [],
  });
  const config = (feeds: Array<{ id: string; label: string; meta?: Record<string, unknown> }>) =>
    ({ id: 'x', name: 'x', format: 'sm64-marathon', feeds, formatConfig: { scoring: 'score' } }) as never;

  it('legt eine Vorgeschichte an und zeigt sofort Punkte, Zielzeiten und Klassen', () => {
    const inst = sm64Format.create(
      config([
        { id: 'r1', label: 'A' },
        { id: 'r2', label: 'B', meta: { scoreClass: 'ROOKIE', targetMs: 70 * MIN } },
        { id: 'r3', label: 'C' },
      ]),
      ctx(true) as never,
    );
    inst.start();
    inst.stop();
    const s = inst.getState() as Sm64State;
    expect(s.runs.length).toBeGreaterThanOrEqual(6);
    expect(s.runs.every((r) => r.source === 'simulation' && r.points !== null)).toBe(true);
    expect(s.leaderboard.every((row) => row.score.total > 0 && row.value !== '–')).toBe(true);
    // Eingetragene Werte haben Vorrang, sonst Demo-Werte
    const b = s.leaderboard.find((row) => row.feedId === 'r2')!;
    expect(b.scoreClass).toBe('ROOKIE');
    expect(b.score.targetMs).toBe(70 * MIN);
    expect(s.leaderboard.filter((row) => row.feedId !== 'r2').every((row) => row.scoreClass !== null)).toBe(true);
  });

  it('legt im Echtbetrieb weder Runs noch Klassen an', () => {
    const inst = sm64Format.create(config([{ id: 'r1', label: 'A', meta: { pbMs: 55 * MIN } }]), ctx(false) as never);
    inst.start();
    inst.stop();
    const s = inst.getState() as Sm64State;
    expect(s.runs).toHaveLength(0);
    expect(s.leaderboard[0].scoreClass).toBeNull();
    expect(s.leaderboard[0].score.targetMs).toBeNull();
  });

  it('verteilt Demo-Klassen nach PB und erzeugt plausible Zeiten', () => {
    const rs = [
      { feedId: 'a', pbMs: 60 * MIN, scoreClass: null },
      { feedId: 'b', pbMs: 50 * MIN, scoreClass: null },
      { feedId: 'c', pbMs: 70 * MIN, scoreClass: null },
    ];
    assignDemoClasses(rs);
    expect(rs.map((r) => r.scoreClass)).toEqual(['CHALLENGER', 'PRO', 'ROOKIE']);
    const now = Date.UTC(2026, 11, 12, 15);
    const hist = demoHistory(rs, now);
    expect(hist.every((h) => h.at < now && h.ms >= 0.95 * 50 * MIN && h.ms <= 1.1 * 70 * MIN)).toBe(true);
  });
});
