import type { RunSnapshot, Sm64Scoring, Sm64State } from '../../../shared/sm64';
import type { FeedInsight } from '../../../shared/types';
import { ActionError, type FormatDefinition, type FormatInstance } from '../types';
import { Sm64Engine } from './engine';
import { scoreRunner } from './radar';
import { Sm64Simulator } from './simulator';
import { validateSplits } from './splits';
import { categoryOf, sm64Category } from '../../../shared/sm64Categories';
import { SM64_CLASSES, type Sm64Class } from '../../../shared/sm64Score';

const SCORINGS: Sm64Scoring[] = ['bestTime', 'finishedRuns', 'totalStars', 'score'];
const PHASES = new Set(['NotRunning', 'Running', 'Paused', 'Ended']);

function parseSnapshot(data: unknown): RunSnapshot {
  const d = data as Record<string, unknown>;
  if (!d || typeof d !== 'object' || typeof d.phase !== 'string' || !PHASES.has(d.phase)) {
    throw new ActionError('Snapshot braucht "phase" (NotRunning | Running | Paused | Ended)');
  }
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  return {
    phase: d.phase as RunSnapshot['phase'],
    splitIndex: num(d.splitIndex, -1),
    currentMs: num(d.currentMs, 0),
    deltaMs: d.deltaMs === null ? null : typeof d.deltaMs === 'number' ? d.deltaMs : undefined,
    finalMs: typeof d.finalMs === 'number' ? d.finalMs : undefined,
    splitName: typeof d.splitName === 'string' && d.splitName.trim() ? d.splitName.trim().slice(0, 60) : undefined,
    skippedSplit: d.skippedSplit === true ? true : undefined,
  };
}

/** Pseudo-zufällige, aber pro Runner stabile Demo-PB in der typischen Spanne der Kategorie. */
function demoPb(index: number, [min, max]: [number, number] = [47, 72]): number {
  const x = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
  return Math.round((min + (x - Math.floor(x)) * (max - min)) * 60_000);
}

export const sm64Format: FormatDefinition = {
  id: 'sm64-marathon',
  name: 'SM64 Speedrun-Marathon',
  description:
    'Mehrere Remote-Runner spielen Super Mario 64 parallel (0, 1, 16, 70 oder 120 Star). Highlight-Radar, Sterne-Zähler, PB-Pace, Leaderboard.',

  create(config, ctx): FormatInstance {
    const fc = config.formatConfig ?? {};
    const category = sm64Category(categoryOf(fc));
    // Eigene Splits aus der Konfiguration haben Vorrang vor der Vorlage der Kategorie
    const custom = Array.isArray(fc.splits) && fc.splits.length > 0;
    const splits = validateSplits(fc.splits, category.splits);
    const goalStars = custom
      ? typeof fc.goalStars === 'number'
        ? fc.goalStars
        : splits[splits.length - 1].stars
      : category.goalStars;
    const scoring = SCORINGS.includes(fc.scoring as Sm64Scoring) ? (fc.scoring as Sm64Scoring) : 'bestTime';
    const runners = config.feeds.map((f, i) => {
      const pb = f.meta?.pbMs;
      const pbMs = typeof pb === 'number' ? pb : ctx.simulation ? demoPb(i, category.demoPbMin) : null;
      const target = f.meta?.targetMs;
      const cls = f.meta?.scoreClass;
      return {
        feedId: f.id,
        name: typeof f.meta?.runner === 'string' ? (f.meta.runner as string) : f.label,
        pbMs,
        // Simulation ohne Zielzeit: PB als Zielzeit, damit der Score etwas zeigt
        targetMs: typeof target === 'number' && target > 0 ? target : ctx.simulation ? pbMs : null,
        scoreClass: SM64_CLASSES.includes(cls as Sm64Class) ? (cls as Sm64Class) : null,
      };
    });
    if (ctx.simulation) assignDemoClasses(runners);
    const engine = new Sm64Engine({ category: category.id, goalStars, splits, scoring, runners }, ctx);

    let simulator: Sm64Simulator | null = null;
    if (ctx.simulation) {
      simulator = new Sm64Simulator({
        splits,
        speed: ctx.simulationSpeed,
        runners: runners.map((r, i) => ({ feedId: r.feedId, pbMs: r.pbMs ?? demoPb(i, category.demoPbMin) })),
        emit: (feedId, snap) => {
          if (engine.applySnapshot(feedId, snap, 'simulation')) ctx.changed();
        },
      });
    }

    return {
      start() {
        // Simulation ohne bisherige Runs: Vorgeschichte anlegen, damit Score und Tabelle sofort Werte zeigen
        if (simulator && engine.runs.length === 0 && !engine.freshSimulation)
          engine.seedRuns(demoHistory(runners, ctx.now()));
        if (simulator) {
          // Frisch gestartete Simulation ohne Runs: wieder alle am Anfang, sonst mitten in den Runs weiter
          if (engine.freshSimulation && engine.runs.length === 0) simulator.freshStart();
          else simulator.warmStart();
          simulator.start();
        }
      },
      stop() {
        simulator?.stop();
      },
      getState(): Sm64State {
        const score = engine.score();
        return {
          scoring: engine.scoring,
          category: { id: category.id, label: category.label },
          goalStars,
          splits,
          runners: engine.runners,
          leaderboard: engine.leaderboard(score),
          eventBest: engine.eventBest,
          runs: engine.runViews(score),
          day: engine.day,
          simulationSpeed: simulator ? ctx.simulationSpeed : null,
        };
      },
      getInsights(): FeedInsight[] {
        const now = ctx.now();
        const feeds = new Map(ctx.feeds().map((f) => [f.id, f]));
        return engine.runners.map((r) =>
          scoreRunner(r, { now, goalStars, splitCount: splits.length, runners: engine.runners, feeds }),
        );
      },
      handleAction(action, payload) {
        const p = (payload ?? {}) as Record<string, unknown>;
        if (action.startsWith('run.')) {
          if (typeof p.feedId !== 'string') throw new ActionError('Parameter "feedId" fehlt');
          engine.manual(p.feedId, action.slice(4));
          return;
        }
        switch (action) {
          case 'scoring':
            if (!SCORINGS.includes(p.mode as Sm64Scoring)) throw new ActionError('Unbekannter Wertungsmodus');
            engine.scoring = p.mode as Sm64Scoring;
            ctx.log('sm64', `Wertung: ${engine.scoring}`);
            return;
          case 'runner.pb': {
            if (typeof p.feedId !== 'string') throw new ActionError('Parameter "feedId" fehlt');
            const r = engine.runner(p.feedId);
            r.pbMs = typeof p.pbMs === 'number' && p.pbMs > 0 ? Math.round(p.pbMs) : null;
            ctx.log('sm64', `PB von ${r.name} gesetzt`);
            return;
          }
          case 'runs.add': {
            if (typeof p.feedId !== 'string') throw new ActionError('Parameter "feedId" fehlt');
            engine.addRun(p.feedId, Number(p.ms), typeof p.at === 'number' ? p.at : undefined);
            return;
          }
          case 'runs.update': {
            if (typeof p.id !== 'string') throw new ActionError('Parameter "id" fehlt');
            engine.updateRun(p.id, {
              ms: typeof p.ms === 'number' ? p.ms : undefined,
              feedId: typeof p.feedId === 'string' ? p.feedId : undefined,
              at: typeof p.at === 'number' ? p.at : undefined,
            });
            return;
          }
          case 'runs.delete': {
            if (typeof p.id !== 'string') throw new ActionError('Parameter "id" fehlt');
            engine.deleteRun(p.id);
            return;
          }
          case 'simulation.fresh': {
            // Simulation neu: alle bei 0, jeder mit eigener Spielweise
            if (!simulator) throw new ActionError('Nur im Simulationsmodus');
            engine.resetAll();
            engine.freshSimulation = true;
            const profiles = simulator.freshStart();
            ctx.log(
              'sm64',
              `Simulation frisch gestartet: ${profiles
                .map((x) => `${engine.runner(x.feedId).name} (${x.profile})`)
                .join(', ')}`,
            );
            return;
          }
          case 'stats.reset':
            engine.resetStats();
            ctx.log('sm64', 'Event-Statistik zurückgesetzt (Läufe, Resets, Sterne, Bestzeiten)');
            return;
          default:
            throw new ActionError(`Unbekannte SM64-Aktion "${action}"`);
        }
      },
      ingest(feedId, data) {
        engine.applySnapshot(feedId, parseSnapshot(data), 'relay');
      },
      serialize: () => engine.serialize(),
      restore: (data) => engine.restore(data),
    };
  },
};

type DemoRunner = { feedId: string; pbMs: number | null; scoreClass: Sm64Class | null };

/** Simulation: Runner ohne Klasse nach PB einteilen – schnellstes Drittel PRO, dann CHALLENGER, dann ROOKIE. */
export function assignDemoClasses(runners: DemoRunner[]): void {
  const open = runners.filter((r) => r.scoreClass === null);
  const sorted = [...open].sort((a, b) => (a.pbMs ?? Infinity) - (b.pbMs ?? Infinity));
  sorted.forEach((r, i) => {
    const third = (i * 3) / Math.max(1, sorted.length);
    r.scoreClass = third < 1 ? 'PRO' : third < 2 ? 'CHALLENGER' : 'ROOKIE';
  });
}

/**
 * Simulation: 2–4 abgeschlossene Runs je Runner in den Stunden vor `now`, Zeiten rund um die PB
 * (−5 % bis +10 %). Runner ohne PB bekommen keine Vorgeschichte.
 */
export function demoHistory(
  runners: Array<{ feedId: string; pbMs: number | null }>,
  now: number,
  random: () => number = Math.random,
): Array<{ feedId: string; ms: number; at: number }> {
  const out: Array<{ feedId: string; ms: number; at: number }> = [];
  runners.forEach((r, i) => {
    if (!r.pbMs) return;
    const count = 2 + (i % 3);
    // Rückwärts von „jetzt“: Run, kurze Pause, Run …
    let at = now - (5 + random() * 20) * 60_000;
    const runs: Array<{ feedId: string; ms: number; at: number }> = [];
    for (let k = 0; k < count; k++) {
      const ms = Math.round(r.pbMs * (0.95 + random() * 0.15));
      runs.push({ feedId: r.feedId, ms, at });
      at -= ms + (3 + random() * 12) * 60_000;
    }
    out.push(...runs.reverse());
  });
  return out;
}
