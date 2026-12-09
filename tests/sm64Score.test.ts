import { describe, expect, it } from 'vitest';
import { computeScores, formatDeviation, formatPoints, performanceRate } from '../shared/sm64Score';
import { Sm64Engine } from '../server/formats/sm64/engine';
import { DEFAULT_SPLITS } from '../server/formats/sm64/splits';
import { assignDemoClasses, demoHistory, sm64Format } from '../server/formats/sm64';
import type { Sm64State } from '../shared/sm64';

const MIN = 60_000;

describe('Performance-Rate', () => {
  it('trifft die Stützstellen der Tabelle', () => {
    expect(performanceRate(-10)).toBe(150);
    expect(performanceRate(-5)).toBe(125);
    expect(performanceRate(0)).toBe(100);
    expect(performanceRate(10)).toBe(75);
    expect(performanceRate(20)).toBe(50);
    expect(performanceRate(30)).toBe(25);
  });

  it('interpoliert linear und begrenzt auf 25–150', () => {
    expect(performanceRate(-7.5)).toBeCloseTo(137.5);
    expect(performanceRate(5)).toBeCloseTo(87.5);
    expect(performanceRate(25)).toBeCloseTo(37.5);
    expect(performanceRate(-40)).toBe(150);
    expect(performanceRate(80)).toBe(25);
  });
});

describe('Score V3', () => {
  it('rechnet einen Run wie in der Spezifikation', () => {
    // Zielzeit 60:00, Run 54:00 → Abweichung −10 % → Rate 150
    const { runners, runs } = computeScores(
      [{ feedId: 'a', targetMs: 60 * MIN }],
      [{ id: '1', feedId: 'a', ms: 54 * MIN, at: 1 }],
    );
    // anrechenbar 54 min; Rohpunkte 54/30 × 150 = 270 → 270/4800 × 7000 = 393,75
    expect(runs[0].rate).toBe(150);
    expect(runs[0].performancePoints).toBeCloseTo(393.75);
    // Grind 54/960 × 3000 = 168,75
    expect(runs[0].grindPoints).toBeCloseTo(168.75);
    expect(runners[0].total).toBeCloseTo(562.5);
    expect(runners[0].deviationPct).toBeCloseTo(-10);
  });

  it('rechnet höchstens die Zielzeit als Dauer an', () => {
    // Run 70 min bei Ziel 60 min: Abweichung +16,67 % → Rate 58,33, Dauer 60 min
    const { runs, runners } = computeScores(
      [{ feedId: 'a', targetMs: 60 * MIN }],
      [{ id: '1', feedId: 'a', ms: 70 * MIN, at: 1 }],
    );
    expect(runs[0].creditedMin).toBe(60);
    expect(runs[0].rate).toBeCloseTo(58.333, 2);
    expect(runs[0].grindPoints).toBeCloseTo(187.5);
    expect(runners[0].creditedMs).toBe(60 * MIN);
    expect(runners[0].totalRunMs).toBe(70 * MIN);
  });

  it('wertet frühere Runs nach einer neuen Bestzeit nicht auf', () => {
    // 1. Run 66 min (+10 % → 75), 2. Run 54 min (−10 % → 150), 3. Run 60 min (Bestzeit bleibt 54 → 150)
    const { runs, runners } = computeScores(
      [{ feedId: 'a', targetMs: 60 * MIN }],
      [
        { id: '3', feedId: 'a', ms: 60 * MIN, at: 30 },
        { id: '1', feedId: 'a', ms: 66 * MIN, at: 10 },
        { id: '2', feedId: 'a', ms: 54 * MIN, at: 20 },
      ],
    );
    expect(runs.map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(runs.map((r) => Math.round(r.rate * 1000) / 1000)).toEqual([75, 150, 150]);
    // Run 1: 60/30 × 75 = 150 roh; Run 2: 54/30 × 150 = 270; Run 3: 60/30 × 150 = 300 → 720 roh
    expect(runners[0].performancePoints).toBeCloseTo((720 / 4800) * 7000);
    expect(runners[0].finishes).toBe(3);
    expect(runners[0].bestMs).toBe(54 * MIN);
  });

  it('deckelt Performance bei 7.000 und Grind bei 3.000', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: String(i), feedId: 'a', ms: 50 * MIN, at: i }));
    const { runners } = computeScores([{ feedId: 'a', targetMs: 60 * MIN }], many);
    expect(runners[0].performancePoints).toBe(7000);
    expect(runners[0].grindPoints).toBe(3000);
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

  it('formatiert Punkte und Abweichung für die Anzeige', () => {
    expect(formatPoints(4213.6)).toBe('4.214');
    expect(formatDeviation(-4.25)).toBe('−4,3 %');
    expect(formatDeviation(12)).toBe('+12,0 %');
    expect(formatDeviation(null)).toBe('–');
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
    // Beta: 328,1 + 140,6 = 468,8; Alpha: 218,8 + 187,5 = 406,3; Gamma ohne Zielzeit hinten
    expect(board.map((r) => r.feedId)).toEqual(['r2', 'r1', 'r3']);
    expect(board[0].value).toBe(formatPoints(board[0].score.total));
    expect(board[2].value).toBe('–');
    expect(board[0].scoreClass).toBe('ROOKIE');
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
