import { describe, expect, it } from 'vitest';
import type { AlertLevel, FeedState } from '../shared/types';
import { Sm64Engine, starsFromSplitName } from '../server/formats/sm64/engine';
import { scoreRunner } from '../server/formats/sm64/radar';
import { DEFAULT_SPLITS } from '../server/formats/sm64/splits';
import { Sm64Simulator } from '../server/formats/sm64/simulator';

function setup(pbMs: number | null = 3_000_000) {
  let now = 1_000_000;
  const alerts: Array<{ level: AlertLevel; text: string }> = [];
  const engine = new Sm64Engine(
    {
      goalStars: 70,
      splits: DEFAULT_SPLITS,
      scoring: 'bestTime',
      runners: [
        { feedId: 'r1', name: 'Alpha', pbMs },
        { feedId: 'r2', name: 'Beta', pbMs },
      ],
    },
    {
      now: () => now,
      alert: (level, text) => alerts.push({ level, text }),
      log: () => undefined,
      changed: () => undefined,
    },
  );
  return {
    engine,
    alerts,
    tick: (ms: number) => (now += ms),
    get now() {
      return now;
    },
  };
}

const feed = (id: string, extra: Partial<FeedState> = {}): FeedState => ({
  id,
  label: id,
  status: 'live',
  bitrateKbps: null,
  previewUrl: null,
  sourceKind: 'media',
  onProgram: false,
  inPreview: false,
  lastProgramAt: null,
  mic: null,
  game: { mode: 'auto', open: false },
  avatar: null,
  offlineImage: null,
  relay: null,
  ...extra,
});

describe('SM64-Run-Logik', () => {
  it('zählt Sterne über Splits und berechnet das Delta zur PB', () => {
    const t = setup();
    const { engine } = t;
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    expect(engine.runner('r1').phase).toBe('running');
    // BoB nach 170 s, PB-Anteil 6 % von 50 min = 180 s → 10 s schneller
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 1, currentMs: 170_000 }, 'relay');
    const r = engine.runner('r1');
    expect(r.stars).toBe(5);
    expect(r.splitName).toBe("Whomp's Fortress");
    expect(r.deltaMs).toBe(-10_000);
  });

  it('liest die Sterne aus den eigenen LiveSplit-Split-Namen des Runners', () => {
    const { engine } = setup();
    const snap = (splitIndex: number, splitName: string | undefined, currentMs: number) =>
      engine.applySnapshot('r1', { phase: 'Running', splitIndex, currentMs, splitName }, 'relay');
    snap(0, 'BoB + WF (8)', 0);
    // Nach dem ersten Split: 8 Sterne laut Name – nicht 5 wie in der Vorlage
    snap(1, 'CCM 13', 300_000);
    expect(engine.runner('r1').stars).toBe(8);
    expect(engine.runner('r1').splitName).toBe('CCM 13');
    snap(2, 'Bowser 1', 500_000);
    expect(engine.runner('r1').stars).toBe(13);
    // Split ohne passende Zahl („Bowser 1“ < 13): Sterne bleiben
    snap(3, '[20] LLL', 600_000);
    expect(engine.runner('r1').stars).toBe(13);
    snap(4, 'SSL', 700_000);
    expect(engine.runner('r1').stars).toBe(20);
    // Undo Split: zurück auf den Stand davor
    snap(3, '[20] LLL', 701_000);
    expect(engine.runner('r1').stars).toBe(13);
    // Mehr Splits als die Vorlage hat: zählt trotzdem weiter
    for (let k = 4; k <= 25; k++) snap(k, `Split ${20 + k}`, 700_000 + k * 1000);
    expect(engine.runner('r1').stars).toBe(44);
  });

  it('erkennt Sternzahlen in Split-Namen', () => {
    expect(starsFromSplitName('BoB (8)', 0, 70)).toBe(8);
    expect(starsFromSplitName('WF 15', 8, 70)).toBe(15);
    expect(starsFromSplitName('Bowser 2', 30, 70)).toBeNull();
    expect(starsFromSplitName('DDD 1:23', 30, 70)).toBeNull();
    expect(starsFromSplitName('Bob-omb Battlefield', 0, 70)).toBeNull();
    expect(starsFromSplitName('70 Star - Bowser in the Sky (70)', 63, 70)).toBe(70);
  });

  it('übernimmt das Delta aus LiveSplit, wenn geliefert', () => {
    const { engine } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 3, currentMs: 600_000, deltaMs: 4200 }, 'relay');
    expect(engine.runner('r1').stars).toBe(15);
    expect(engine.runner('r1').deltaMs).toBe(4200);
  });

  it('zählt Resets und behält gesammelte Sterne', () => {
    const { engine } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 2, currentMs: 400_000 }, 'relay');
    engine.applySnapshot('r1', { phase: 'NotRunning', splitIndex: -1, currentMs: 0 }, 'relay');
    const r = engine.runner('r1');
    expect(r.phase).toBe('reset');
    expect(r.resets).toBe(1);
    expect(r.totalStars).toBe(10);
    expect(r.stars).toBe(0);
  });

  it('erkennt PB und Event-Bestzeit beim Zieleinlauf', () => {
    const t = setup();
    const { engine, alerts } = t;
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    engine.applySnapshot('r1', { phase: 'Ended', splitIndex: 17, currentMs: 2_950_000, finalMs: 2_950_000 }, 'relay');
    expect(engine.runner('r1').pbMs).toBe(2_950_000);
    expect(engine.eventBest?.feedId).toBe('r1');
    expect(alerts.some((a) => a.text.includes('Neue PB für Alpha'))).toBe(true);

    engine.applySnapshot('r2', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    engine.applySnapshot('r2', { phase: 'Ended', splitIndex: 17, currentMs: 2_900_000, finalMs: 2_900_000 }, 'relay');
    expect(engine.eventBest?.feedId).toBe('r2');
    expect(alerts.some((a) => a.text.includes('Neue Event-Bestzeit'))).toBe(true);
    expect(engine.leaderboard().map((r) => r.feedId)).toEqual(['r2', 'r1']);
  });

  it('wertet nur durchgespielte Runs: Reset und übersprungene Splits zählen nicht', () => {
    const { engine, alerts } = setup();
    // Reset bei 40 Sternen: kein Run
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 10, currentMs: 1_500_000 }, 'relay');
    engine.applySnapshot('r1', { phase: 'NotRunning', splitIndex: -1, currentMs: 0 }, 'relay');
    expect(engine.runs).toHaveLength(0);
    // Split übersprungen und trotzdem ins Ziel: kein Run
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 5, currentMs: 700_000, skippedSplit: true }, 'relay');
    engine.applySnapshot(
      'r1',
      { phase: 'Ended', splitIndex: 17, currentMs: 2_900_000, finalMs: 2_900_000, skippedSplit: true },
      'relay',
    );
    expect(engine.runs).toHaveLength(0);
    expect(engine.runner('r1').finishedRuns).toBe(0);
    expect(alerts.some((a) => a.text.includes('übersprungenem Split'))).toBe(true);
    // Weitere Ziel-Meldungen desselben Laufs zählen auch nicht
    engine.applySnapshot('r1', { phase: 'Ended', splitIndex: 17, currentMs: 2_900_000, finalMs: 2_900_000 }, 'relay');
    expect(engine.runs).toHaveLength(0);
    // Vollständiger Run: zählt
    engine.applySnapshot('r1', { phase: 'NotRunning', splitIndex: -1, currentMs: 0 }, 'relay');
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    engine.applySnapshot('r1', { phase: 'Ended', splitIndex: 17, currentMs: 3_100_000, finalMs: 3_100_000 }, 'relay');
    expect(engine.runs).toHaveLength(1);
    expect(engine.runner('r1').finishedRuns).toBe(1);
  });

  it('wertet kein Ziel, dessen Run nicht verfolgt wurde', () => {
    const { engine, alerts } = setup();
    // Relay verbindet sich erst, als LiveSplit schon im Ziel steht
    engine.applySnapshot('r1', { phase: 'Ended', splitIndex: 17, currentMs: 2_800_000, finalMs: 2_800_000 }, 'relay');
    expect(engine.runs).toHaveLength(0);
    expect(engine.runner('r1').pbMs).toBe(3_000_000);
    expect(alerts.filter((a) => a.text.includes('nicht verfolgt'))).toHaveLength(1);
  });

  it('nimmt das Ziel zurück, wenn der letzte Split in LiveSplit rückgängig gemacht wird', () => {
    const { engine } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    engine.applySnapshot('r1', { phase: 'Ended', splitIndex: 17, currentMs: 2_950_000, finalMs: 2_950_000 }, 'relay');
    expect(engine.runs).toHaveLength(1);
    expect(engine.runner('r1').pbMs).toBe(2_950_000);
    // Versehentlicher Split: zurück in den letzten Split, dann Reset
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 16, currentMs: 2_952_000 }, 'relay');
    expect(engine.runs).toHaveLength(0);
    expect(engine.runner('r1')).toMatchObject({ phase: 'running', finishedRuns: 0, pbMs: 3_000_000 });
    engine.applySnapshot('r1', { phase: 'NotRunning', splitIndex: -1, currentMs: 0 }, 'relay');
    expect(engine.runs).toHaveLength(0);
    expect(engine.eventBest).toBeNull();
  });

  it('meldet PB-Pace und Endphase je Run nur einmal', () => {
    const { engine, alerts } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 8, currentMs: 1_400_000 }, 'relay'); // 34 ★
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 9, currentMs: 1_500_000 }, 'relay'); // 37 ★
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 15, currentMs: 2_500_000 }, 'relay'); // 63 ★
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 16, currentMs: 2_700_000 }, 'relay'); // 70 ★
    expect(alerts.filter((a) => a.text.includes('PB-Pace'))).toHaveLength(1);
    expect(alerts.filter((a) => a.text.includes('Endphase'))).toHaveLength(1);
  });

  it('erlaubt manuelle Bedienung als Notlösung', () => {
    const t = setup();
    const { engine } = t;
    engine.manual('r1', 'start');
    t.tick(200_000);
    engine.manual('r1', 'split');
    expect(engine.runner('r1').stars).toBe(5);
    expect(engine.runner('r1').currentMs).toBe(200_000);
    engine.manual('r1', 'undo');
    expect(engine.runner('r1').stars).toBe(0);
    engine.manual('r1', 'reset');
    expect(engine.runner('r1').phase).toBe('reset');
    expect(() => engine.manual('r1', 'split')).toThrow();
  });
});

describe('Highlight-Radar', () => {
  it('bewertet PB-Pace in der Endphase höher als einen frühen, langsamen Run', () => {
    const { engine, now } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 15, currentMs: 2_600_000, deltaMs: -20_000 }, 'relay');
    engine.applySnapshot('r2', { phase: 'Running', splitIndex: 2, currentMs: 500_000, deltaMs: 30_000 }, 'relay');
    const feeds = new Map([
      ['r1', feed('r1', { onProgram: true })],
      ['r2', feed('r2', { onProgram: true })],
    ]);
    const ctx = { now, goalStars: 70, splitCount: 17, runners: engine.runners, feeds };
    const hot = scoreRunner(engine.runner('r1'), ctx);
    const cold = scoreRunner(engine.runner('r2'), ctx);
    expect(hot.score).toBeGreaterThan(cold.score + 40);
    expect(hot.reasons.join()).toContain('PB-Pace');
    expect(hot.reasons.join()).toContain('Endphase');
  });

  it('erkennt Duelle und gibt Feeds ohne Signal keine Punkte', () => {
    const { engine, now } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 6, currentMs: 1_200_000 }, 'relay');
    engine.applySnapshot('r2', { phase: 'Running', splitIndex: 6, currentMs: 1_210_000 }, 'relay');
    const feeds = new Map([
      ['r1', feed('r1', { onProgram: true })],
      ['r2', feed('r2', { onProgram: true })],
    ]);
    const duel = scoreRunner(engine.runner('r1'), {
      now,
      goalStars: 70,
      splitCount: 17,
      runners: engine.runners,
      feeds,
    });
    expect(duel.partnerFeedId).toBe('r2');
    feeds.set('r1', feed('r1', { status: 'offline' }));
    expect(
      scoreRunner(engine.runner('r1'), { now, goalStars: 70, splitCount: 17, runners: engine.runners, feeds }).score,
    ).toBe(0);
  });

  it('gibt Runnern, die lange nicht im Bild waren, einen Bonus', () => {
    const { engine, now } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 4, currentMs: 900_000 }, 'relay');
    const ctx = (lastProgramAt: number) => ({
      now,
      goalStars: 70,
      splitCount: 17,
      runners: [engine.runner('r1')],
      feeds: new Map([['r1', feed('r1', { lastProgramAt })]]),
    });
    const recent = scoreRunner(engine.runner('r1'), ctx(now - 60_000));
    const long = scoreRunner(engine.runner('r1'), ctx(now - 20 * 60_000));
    expect(long.score).toBeGreaterThan(recent.score);
  });
});

describe('Simulator', () => {
  it('erzeugt plausible Runs mit Starts, Splits und Zieleinläufen', () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const phases = new Set<string>();
    let maxSplit = 0;
    const sim = new Sm64Simulator({
      splits: DEFAULT_SPLITS,
      runners: [
        { feedId: 'r1', pbMs: 3_000_000 },
        { feedId: 'r2', pbMs: 3_300_000 },
      ],
      speed: 1,
      random,
      emit: (_id, snap) => {
        phases.add(snap.phase);
        maxSplit = Math.max(maxSplit, snap.splitIndex);
      },
    });
    for (let i = 0; i < 20_000; i++) sim.tick(5_000); // ~28 Stunden virtuelle Zeit
    expect(phases).toContain('Running');
    expect(phases).toContain('Ended');
    expect(phases).toContain('NotRunning');
    expect(maxSplit).toBe(DEFAULT_SPLITS.length);
  });
});

describe('Tabelle', () => {
  it('sortiert Runner ohne Zieleinlauf nach gesammelten Sternen hinter die mit Zeit', () => {
    const { engine } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 2, currentMs: 300_000 }, 'relay');
    engine.applySnapshot('r2', { phase: 'Running', splitIndex: 6, currentMs: 900_000 }, 'relay');
    expect(engine.leaderboard().map((r) => r.feedId)).toEqual(['r2', 'r1']);
    engine.applySnapshot('r1', { phase: 'Ended', splitIndex: 17, currentMs: 3_100_000, finalMs: 3_100_000 }, 'relay');
    expect(engine.leaderboard().map((r) => r.feedId)).toEqual(['r1', 'r2']);
  });

  it('übernimmt den eigenen Split-Namen des Runners aus LiveSplit', () => {
    const { engine } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 3, currentMs: 400_000, splitName: 'BBH 19 ★' }, 'relay');
    expect(engine.runners.find((r) => r.feedId === 'r1')!.splitName).toBe('BBH 19 ★');
  });

  it('zeigt bei „Beste Zeit“ nur Zeiten – ohne fertigen Run einen Strich statt Sternen', () => {
    const { engine } = setup();
    engine.applySnapshot('r2', { phase: 'Running', splitIndex: 6, currentMs: 900_000 }, 'relay');
    expect(engine.leaderboard().map((r) => r.value)).toEqual(['–', '–']);
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    engine.applySnapshot('r1', { phase: 'Ended', splitIndex: 17, currentMs: 3_100_000, finalMs: 3_100_000 }, 'relay');
    const [first, second] = engine.leaderboard();
    expect(first.value).toMatch(/^51:40/);
    expect(second.value).toBe('–');
  });
});

describe('Simulation frisch starten', () => {
  it('setzt alle auf 0 und gibt jedem Runner eine eigene Spielweise', () => {
    const emitted: string[] = [];
    const sim = new Sm64Simulator({
      splits: DEFAULT_SPLITS,
      runners: Array.from({ length: 6 }, (_, i) => ({ feedId: `r${i + 1}`, pbMs: 3_000_000 })),
      speed: 1,
      random: () => 0.5,
      emit: (_id, snap) => emitted.push(snap.phase),
    });
    const profiles = sim.freshStart();
    expect(new Set(profiles.map((p) => p.profile)).size).toBe(6);
    expect(emitted.every((p) => p === 'NotRunning')).toBe(true);
  });

  it('Engine: resetAll löscht Runs und Fortschritt, PB bleibt', () => {
    const { engine } = setup();
    engine.applySnapshot('r1', { phase: 'Running', splitIndex: 0, currentMs: 0 }, 'relay');
    engine.applySnapshot('r1', { phase: 'Ended', splitIndex: 17, currentMs: 3_100_000, finalMs: 3_100_000 }, 'relay');
    engine.applySnapshot('r2', { phase: 'Running', splitIndex: 5, currentMs: 900_000 }, 'relay');
    engine.resetAll();
    expect(engine.runs).toHaveLength(0);
    expect(engine.runner('r1')).toMatchObject({ finishedRuns: 0, totalStars: 0, pbMs: 3_000_000, phase: 'idle' });
    expect(engine.runner('r2')).toMatchObject({ phase: 'idle', stars: 0, splitIndex: 0 });
  });
});
