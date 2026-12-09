import { useState } from 'react';
import type { Sm64Runner, Sm64Scoring, Sm64State } from '../../../../shared/sm64';
import { formatDelta, formatDuration, parseDuration, timerValue } from '../../../../shared/format';
import { send } from '../../api';
import { DeltaText } from '../../components/bits';
import type { FormatPanelProps } from '..';
import type { FeedState, ProductionState } from '../../../../shared/types';
import type { BoardColumn, BoardData, BoardRow, BoardTone } from '../board';
import { RankBadge } from '../../overlay/EventBackdrop';
import { Dialog } from '../../components/Dialog';
import { progressLabel } from '../../../../shared/sm64Categories';
import { formatDeviation, formatPoints, formatRate } from '../../../../shared/sm64Score';
import type { Sm64LeaderboardRow, Sm64RunView } from '../../../../shared/sm64';

const SCORING_LABEL: Record<Sm64Scoring, string> = {
  bestTime: 'Beste Zeit',
  finishedRuns: 'Beendete Runs',
  totalStars: 'Gesammelte Sterne',
  score: 'Score',
};

const SOURCE_LABEL: Record<string, string> = {
  relay: 'Relay',
  manual: 'manuell',
  simulation: 'Simulation',
  admin: 'nachgetragen',
};

const PHASE_LABEL: Record<Sm64Runner['phase'], string> = {
  idle: 'wartet',
  running: 'läuft',
  paused: 'Pause',
  finished: 'im Ziel',
  reset: 'Reset',
};

/** Kein Bild vom Runner (VDO.Ninja meldet nichts bzw. Feed weg) und noch kein Run: „offline“ statt „wartet“. */
export function runnerOffline(r: Sm64Runner | undefined, feed: FeedState | undefined): boolean {
  return !!r && r.phase === 'idle' && (feed?.video === false || feed?.status === 'offline');
}

/** Status-Text des Runners; „wartet“ nur, wenn Bild da ist, aber LiveSplit fehlt oder noch kein Run läuft. */
export function phaseLabel(r: Sm64Runner, feed: FeedState | undefined): string {
  return runnerOffline(r, feed) ? 'offline' : PHASE_LABEL[r.phase];
}

export function sm64TileDetail(formatState: unknown, feedId: string, feed?: FeedState): string | null {
  const s = formatState as Sm64State;
  const r = s?.runners?.find((x) => x.feedId === feedId);
  if (!r) return null;
  if (r.phase === 'running' || r.phase === 'paused') return r.splitName;
  if (r.phase === 'finished') return `Ziel ${formatDuration(r.lastFinishMs, true)}`;
  return phaseLabel(r, feed);
}

function runnerTimer(r: Sm64Runner) {
  return { baseMs: r.currentMs, running: r.phase === 'running', at: r.at, rate: r.rate };
}

export function Sm64Panel({ production, now, offset }: FormatPanelProps) {
  const s = production.formatState as Sm64State;
  const [freshAsk, setFreshAsk] = useState(false);
  return (
    <div className="sm64">
      <Dialog
        open={freshAsk}
        icon="warning"
        tone="danger"
        headline="Simulation frisch starten?"
        confirmLabel="Neu starten"
        onConfirm={() => send('format.simulation.fresh')}
        onClose={() => setFreshAsk(false)}
      >
        Alle simulierten Runs, Punkte und Statistiken werden gelöscht. Danach beginnen alle Runner bei 0 – jeder mit
        eigener Spielweise (schnell und riskant, konstant, Grinder, wackelig, mit langen Pausen, Spätstarter). Der
        Live-Betrieb ist davon nicht betroffen.
      </Dialog>
      <div className="sm64-head">
        {s.category && (
          <span className="pill" title="Kategorie – in den Einstellungen änderbar">
            {s.category.label}
          </span>
        )}
        <label className="field inline">
          <span>Wertung</span>
          <select value={s.scoring} onChange={(e) => send('format.scoring', { mode: e.target.value })}>
            {Object.entries(SCORING_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {s.eventBest && (
          <span className="pill good">
            Event-Bestzeit: {s.eventBest.name} {formatDuration(s.eventBest.ms, true)}
          </span>
        )}
        <span className="muted small">Eventtag {s.day}</span>
        {s.simulationSpeed && <span className="pill warn">Simulation × {s.simulationSpeed}</span>}
        {s.simulationSpeed && (
          <button className="mini" onClick={() => setFreshAsk(true)} title="Simulation bei 0 neu beginnen">
            Simulation neu starten
          </button>
        )}
      </div>
      <div className={`sm64-grid ${s.scoring === 'score' ? 'stacked' : ''}`}>
        {s.scoring === 'score' ? (
          <ScoreTable rows={s.leaderboard} />
        ) : (
          <table className="data">
            <thead>
              <tr>
                <th>#</th>
                <th>Runner</th>
                <th>{SCORING_LABEL[s.scoring]}</th>
                <th title="Beendete Runs">Runs</th>
                <th title="Gesammelte Sterne">★</th>
              </tr>
            </thead>
            <tbody>
              {s.leaderboard.map((row) => (
                <tr key={row.feedId}>
                  <td>{row.rank}</td>
                  <td>{row.name}</td>
                  <td className="num">{row.value}</td>
                  <td className="num">{row.finishedRuns}</td>
                  <td className="num">{row.totalStars}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <table className="data runs">
          <thead>
            <tr>
              <th>Runner</th>
              <th>Status</th>
              <th>Split</th>
              <th>★</th>
              <th>Zeit</th>
              <th>Δ PB</th>
              <th>PB</th>
              <th>Steuerung</th>
            </tr>
          </thead>
          <tbody>
            {s.runners.map((r) => (
              <RunnerRow
                key={r.feedId}
                r={r}
                feed={production.feeds.find((f) => f.id === r.feedId)}
                goal={s.goalStars}
                splitCount={s.splits.length}
                now={now}
                offset={offset}
              />
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Run-Daten kommen automatisch vom Split-Relay der Runner (LiveSplit). Die Knöpfe sind die manuelle Notlösung,
        falls ein Relay ausfällt.
      </p>
      <RunList state={s} />
    </div>
  );
}

/** Wertung „Score“: Punkte mit allen Werten, die in die Berechnung eingehen. */
function ScoreTable({ rows }: { rows: Sm64LeaderboardRow[] }) {
  const missing = rows.filter((r) => r.score.targetMs === null).map((r) => r.name);
  return (
    <div>
      <table className="data score-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Runner</th>
            <th>Klasse</th>
            <th title="Schnellster abgeschlossener Run des Events">Event-PB</th>
            <th title="Referenzzeit: Schnitt der besten 3 Runs – Grundlage des Faktors">Ø Top 3</th>
            <th title="Zielzeit, die heute gilt (Sonntag: an den Samstag angepasst, höchstens ±5 %)">Ziel</th>
            <th title="Abweichung der Referenzzeit zur Zielzeit">Abw.</th>
            <th title="Aktueller Performance-Faktor (0,70–1,15)">Faktor</th>
            <th title="Gewertete Runs">Runs</th>
            <th title="Performance-Punkte (max. 6.000)">Perf.</th>
            <th title="Grind-Punkte (max. 4.000)">Grind</th>
            <th>Score</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const x = row.score;
            return (
              <tr key={row.feedId}>
                <td>{row.rank}</td>
                <td>{row.name}</td>
                <td className={row.scoreClass ? `class-${CLASS_TONE[row.scoreClass]}` : ''}>{row.scoreClass ?? '–'}</td>
                <td className="num">{formatDuration(x.bestMs, true)}</td>
                <td className="num">{formatDuration(x.refMs === null ? null : Math.round(x.refMs), true)}</td>
                <td
                  className={`num ${x.targetMs === null ? 'bad-text' : ''}`}
                  title={
                    x.targetMs !== null && x.dayTargetMs !== x.targetMs
                      ? `Sonntags-Ziel (ursprünglich ${formatDuration(x.targetMs)})`
                      : undefined
                  }
                >
                  {x.dayTargetMs === null ? 'fehlt' : formatDuration(Math.round(x.dayTargetMs))}
                  {x.targetMs !== null && x.dayTargetMs !== x.targetMs ? ' *' : ''}
                </td>
                <td className="num">{formatDeviation(x.deviationPct)}</td>
                <td className="num">{formatRate(x.rate)}</td>
                <td className="num">{x.finishes}</td>
                <td className="num">{formatPoints(x.performancePoints)}</td>
                <td className="num">{formatPoints(x.grindPoints)}</td>
                <td className="num">
                  <strong>{row.value}</strong>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.some((r) => r.score.targetMs !== null && r.score.dayTargetMs !== r.score.targetMs) && (
        <p className="muted small">
          * Sonntags-Ziel: Schnitt der besten 3 Samstags-Runs, höchstens ±5 % um die Zielzeit.
        </p>
      )}
      {missing.length > 0 && (
        <p className="small bad-text">
          Ohne Zielzeit (keine Punkte): {missing.join(', ')} – in den Einstellungen beim Runner eintragen.
        </p>
      )}
    </div>
  );
}

const fmtAt = (at: number) =>
  new Date(at).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

/** Gewertete Runs: nachtragen, korrigieren, löschen. Der Score wird danach aus der Historie neu berechnet. */
function RunList({ state }: { state: Sm64State }) {
  const runs = state.runs ?? [];
  const [feedId, setFeedId] = useState(state.runners[0]?.feedId ?? '');
  const [timeText, setTimeText] = useState('');
  /** Filter der Liste: '' = alle Runner */
  const [filter, setFilter] = useState('');
  const addMs = parseDuration(timeText);
  const shown = filter ? runs.filter((r) => r.feedId === filter) : runs;
  return (
    <details className="sm64-runs">
      <summary>
        Gewertete Runs <span className="muted">({runs.length})</span>
      </summary>
      <form
        className="row sm64-run-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (addMs === null || !feedId) return;
          send('format.runs.add', { feedId, ms: addMs });
          setTimeText('');
        }}
      >
        <span className="small">Run nachtragen:</span>
        <select value={feedId} onChange={(e) => setFeedId(e.target.value)} aria-label="Runner">
          {state.runners.map((r) => (
            <option key={r.feedId} value={r.feedId}>
              {r.name}
            </option>
          ))}
        </select>
        <input
          className="pb-input"
          value={timeText}
          onChange={(e) => setTimeText(e.target.value)}
          placeholder="58:37"
          aria-label="Run-Zeit"
          aria-invalid={timeText.trim() !== '' && addMs === null}
        />
        <button className="mini" type="submit" disabled={addMs === null || !feedId}>
          Hinzufügen
        </button>
        <span className="muted small">zählt mit jetzigem Zeitpunkt</span>
      </form>
      {runs.length > 0 && (
        <div className="row sm64-run-filter">
          <span className="small">Anzeigen:</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Runs nach Runner filtern">
            <option value="">Alle Runner ({runs.length})</option>
            {state.runners.map((r) => {
              const n = runs.filter((x) => x.feedId === r.feedId).length;
              return (
                <option key={r.feedId} value={r.feedId}>
                  {r.name} ({n})
                </option>
              );
            })}
          </select>
          {filter && (
            <button className="mini" type="button" onClick={() => setFilter('')}>
              Filter aufheben
            </button>
          )}
        </div>
      )}
      {runs.length === 0 ? (
        <p className="muted small">Noch keine abgeschlossenen Runs.</p>
      ) : shown.length === 0 ? (
        <p className="muted small">Von diesem Runner gibt es noch keine gewerteten Runs.</p>
      ) : (
        <table className="data">
          <thead>
            <tr>
              <th>Abschluss</th>
              <th>Runner</th>
              <th>Zeit</th>
              <th>Quelle</th>
              <th title="Event-Tag und Referenzzeit (Ø Top 3) nach diesem Run">Tag · Ø Top 3</th>
              <th title="Performance-Faktor dieses Runs">Faktor</th>
              <th title="Performance-Punkte dieses Runs">Perf.</th>
              <th title="Grind-Punkte dieses Runs">Grind</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((run) => (
              <RunRow key={run.id} run={run} />
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}

function RunRow({ run }: { run: Sm64RunView }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <tr>
      <td>{fmtAt(run.at)}</td>
      <td>{run.name}</td>
      <td className="num">
        {edit === null ? (
          <button className="link" title="Zeit korrigieren" onClick={() => setEdit(formatDuration(run.ms, true))}>
            {formatDuration(run.ms, true)}
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ms = parseDuration(edit);
              // Unverändert abgeschickt: nichts tun (sonst gingen die Hundertstel verloren)
              if (ms !== null && edit.trim() !== formatDuration(run.ms, true))
                send('format.runs.update', { id: run.id, ms });
              setEdit(null);
            }}
          >
            <input
              className="pb-input"
              autoFocus
              value={edit}
              onChange={(e) => setEdit(e.target.value)}
              onBlur={() => setEdit(null)}
            />
          </form>
        )}
      </td>
      <td className="muted">{SOURCE_LABEL[run.source] ?? run.source}</td>
      <td className="num">
        {run.points
          ? `${run.points.eventDay === 1 ? 'Sa' : 'So'} · ${formatDuration(Math.round(run.points.refMs), true)}`
          : '–'}
      </td>
      <td className="num">{run.points ? formatRate(run.points.rate) : '–'}</td>
      <td className="num">{run.points ? formatPoints(run.points.performance) : '–'}</td>
      <td className="num">{run.points ? formatPoints(run.points.grind) : '–'}</td>
      <td className="controls">
        {confirm ? (
          <>
            <button className="mini danger" onClick={() => send('format.runs.delete', { id: run.id })}>
              Löschen
            </button>
            <button className="mini" onClick={() => setConfirm(false)}>
              Abbrechen
            </button>
          </>
        ) : (
          <button className="mini" title="Run löschen" onClick={() => setConfirm(true)}>
            ✕
          </button>
        )}
      </td>
    </tr>
  );
}

function RunnerRow({
  r,
  feed,
  goal,
  splitCount,
  now,
  offset,
}: {
  r: Sm64Runner;
  feed: FeedState | undefined;
  goal: number;
  splitCount: number;
  now: number;
  offset: number;
}) {
  const [editPb, setEditPb] = useState<string | null>(null);
  const active = r.phase === 'running' || r.phase === 'paused';
  const act = (a: string) => send(`format.run.${a}`, { feedId: r.feedId });
  const time = r.phase === 'idle' || r.phase === 'reset' ? null : timerValue(runnerTimer(r), now, offset);
  return (
    <tr className={`phase-${r.phase}`}>
      <td>
        <strong>{r.name}</strong>
        {r.source && (
          <small className="muted block">
            {r.source === 'relay' ? 'Relay' : r.source === 'manual' ? 'manuell' : 'Simulation'}
          </small>
        )}
      </td>
      <td className={runnerOffline(r, feed) ? 'bad-text' : ''}>{phaseLabel(r, feed)}</td>
      <td className="split">{active ? r.splitName : '–'}</td>
      <td className="num">{progressLabel(r.stars, r.splitIndex, goal, splitCount).replace(' ★', '')}</td>
      <td className="num">{formatDuration(time)}</td>
      <td className="num">
        <DeltaText ms={r.deltaMs} />
      </td>
      <td className="num">
        {editPb === null ? (
          <button className="link" title="PB ändern" onClick={() => setEditPb(r.pbMs ? formatDuration(r.pbMs) : '')}>
            {formatDuration(r.pbMs)}
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const ms = parseDuration(editPb);
              send('format.runner.pb', { feedId: r.feedId, pbMs: ms });
              setEditPb(null);
            }}
          >
            <input
              className="pb-input"
              autoFocus
              value={editPb}
              onChange={(e) => setEditPb(e.target.value)}
              onBlur={() => setEditPb(null)}
              placeholder="52:13"
            />
          </form>
        )}
      </td>
      <td className="controls">
        {!active ? (
          <button className="mini" onClick={() => act('start')}>
            Start
          </button>
        ) : (
          <>
            <button className="mini" onClick={() => act('split')}>
              Split
            </button>
            <button className="mini" onClick={() => act('undo')} disabled={r.splitIndex === 0}>
              ↶
            </button>
            <button className="mini" onClick={() => act('pause')}>
              {r.phase === 'paused' ? '▶' : '❚❚'}
            </button>
            <button className="mini" onClick={() => act('finish')}>
              Ziel
            </button>
            <button className="mini danger" onClick={() => act('reset')}>
              Reset
            </button>
          </>
        )}
      </td>
    </tr>
  );
}

/** Tabelle für das Overlay (Pausen-Slate und eingeblendetes Leaderboard). */
export function Sm64Board({ production }: FormatPanelProps) {
  const s = production.formatState as Sm64State;
  return (
    <div className="ov-board">
      <div className="ov-board-head">
        <span>Tabelle</span>
        <small>{SCORING_LABEL[s.scoring]}</small>
      </div>
      <ol>
        {s.leaderboard.slice(0, 10).map((row) => (
          <li key={row.feedId}>
            <span className="rank">
              <RankBadge rank={row.rank} size="sm" />
            </span>
            <span className="name">{row.name}</span>
            <span className={`value ${row.value === '–' ? 'none' : ''}`}>{row.value}</span>
          </li>
        ))}
      </ol>
      {s.eventBest && (
        <div className="ov-board-foot">
          Event-Bestzeit · {s.eventBest.name} · {formatDuration(s.eventBest.ms, true)}
        </div>
      )}
    </div>
  );
}

/** Tabellendaten für Band, Vollbild-Grafik und Lower Third. */
export function sm64BoardData(production: ProductionState, now: number, offset: number): BoardData | null {
  const s = production.formatState as Sm64State | null;
  if (!s?.leaderboard?.length) return null;
  const runners = new Map(s.runners.map((r) => [r.feedId, r]));
  const feeds = new Map(production.feeds.map((f) => [f.id, f]));
  if (s.scoring === 'score') return scoreBoardData(s, now, offset, feeds);
  const columns: BoardColumn[] = [
    { key: 'status', label: 'Status' },
    { key: 'stars', label: s.goalStars >= 16 ? 'Sterne' : 'Fortschritt', numeric: true },
    { key: 'time', label: 'Zeit', numeric: true },
    { key: 'delta', label: 'Δ PB', numeric: true },
    { key: 'pb', label: 'PB', numeric: true },
  ];
  // Spalte weglassen, die schon als Wertung vorne steht
  if (s.scoring !== 'bestTime') columns.push({ key: 'best', label: 'Event-Best', numeric: true });
  if (s.scoring !== 'finishedRuns') columns.push({ key: 'runs', label: 'Runs', numeric: true });
  columns.push({ key: 'resets', label: 'Resets', numeric: true });
  if (s.scoring !== 'totalStars') columns.push({ key: 'total', label: '★ gesamt', numeric: true });

  const rows: BoardRow[] = s.leaderboard.map((row) => {
    const r = runners.get(row.feedId);
    const active = !!r && (r.phase === 'running' || r.phase === 'paused');
    const time = r && r.phase !== 'idle' && r.phase !== 'reset' ? timerValue(runnerTimer(r), now, offset) : null;
    const feed = feeds.get(row.feedId);
    const offline = runnerOffline(r, feed);
    const detail = !r
      ? ''
      : active
        ? `${progressLabel(r.stars, r.splitIndex, s.goalStars, s.splits.length)} · ${formatDuration(time)}`
        : r.phase === 'finished'
          ? `Ziel ${formatDuration(r.lastFinishMs, true)}`
          : phaseLabel(r, feed);
    return {
      feedId: row.feedId,
      rank: row.rank,
      name: row.name,
      value: row.value,
      detail,
      // Vor dem ersten Run: Status statt „0/70 ★“
      stars: r && r.phase !== 'idle' ? progressLabel(r.stars, r.splitIndex, s.goalStars, s.splits.length) : undefined,
      offline,
      time: active ? formatDuration(time) : undefined,
      active,
      cells: {
        status: { text: r ? phaseLabel(r, feed) : '–', tone: offline ? 'bad' : active ? 'good' : 'muted' },
        stars: {
          text: r ? progressLabel(r.stars, r.splitIndex, s.goalStars, s.splits.length).replace(' ★', '') : '–',
          tone: 'accent',
        },
        time: { text: formatDuration(time) },
        delta: {
          text: active && r?.deltaMs != null ? formatDelta(r.deltaMs) : '–',
          tone: active && r?.deltaMs != null ? (r.deltaMs < 0 ? 'good' : 'bad') : 'muted',
        },
        pb: { text: formatDuration(r?.pbMs ?? null) },
        best: { text: formatDuration(row.bestEventMs, true) },
        runs: { text: String(row.finishedRuns) },
        resets: { text: String(r?.resets ?? 0) },
        total: { text: `${row.totalStars} ★` },
      },
    };
  });

  return {
    title: 'Tabelle',
    badge: s.category?.label,
    valueLabel: SCORING_LABEL[s.scoring],
    columns,
    rows,
    // Solo-Stats: Fortschritt und Zeit des laufenden Runs, dann die Event-Werte (fehlende Spalten fallen weg)
    soloColumns: ['stars', 'time', 'delta', 'pb', 'best', 'runs', 'total'],
    footer: s.eventBest ? `Event-Bestzeit · ${s.eventBest.name} · ${formatDuration(s.eventBest.ms, true)}` : undefined,
  };
}

/** Farbe der Wertungsklasse: PRO Gold, CHALLENGER Silber, ROOKIE Bronze */
const CLASS_TONE: Record<string, BoardTone> = { PRO: 'gold', CHALLENGER: 'silver', ROOKIE: 'bronze' };

/** Score-Tabelle für Band, Vollbild-Grafik und Lower Third: Rang · Challenger · Klasse · Event-PB · Finishes · Punkte. */
function scoreBoardData(s: Sm64State, now: number, offset: number, feeds: Map<string, FeedState>): BoardData {
  const runners = new Map(s.runners.map((r) => [r.feedId, r]));
  const columns: BoardColumn[] = [
    { key: 'class', label: 'Klasse' },
    { key: 'best', label: 'Event-PB', numeric: true },
    { key: 'runs', label: 'Finishes', numeric: true },
    { key: 'perf', label: 'Performance', numeric: true },
    { key: 'grind', label: 'Grind', numeric: true },
  ];
  const rows: BoardRow[] = s.leaderboard.map((row) => {
    const r = runners.get(row.feedId);
    const active = !!r && (r.phase === 'running' || r.phase === 'paused');
    const time = r && active ? timerValue(runnerTimer(r), now, offset) : null;
    const x = row.score;
    const feed = feeds.get(row.feedId);
    const offline = runnerOffline(r, feed);
    const detail = active
      ? `${progressLabel(r!.stars, r!.splitIndex, s.goalStars, s.splits.length)} · ${formatDuration(time)}`
      : r?.phase === 'idle'
        ? phaseLabel(r, feed)
        : x.bestMs !== null
          ? `PB ${formatDuration(x.bestMs, true)} · ${x.finishes} ${x.finishes === 1 ? 'Finish' : 'Finishes'}`
          : r
            ? phaseLabel(r, feed)
            : '';
    return {
      feedId: row.feedId,
      rank: row.rank,
      name: row.name,
      value: row.value,
      detail,
      // Vor dem ersten Run: Status statt „0/70 ★“
      stars: r && r.phase !== 'idle' ? progressLabel(r.stars, r.splitIndex, s.goalStars, s.splits.length) : undefined,
      offline,
      time: active ? formatDuration(time) : undefined,
      active,
      cells: {
        class: {
          text: row.scoreClass ?? '–',
          tone: row.scoreClass ? CLASS_TONE[row.scoreClass] : 'muted',
        },
        best: { text: formatDuration(x.bestMs, true), tone: x.bestMs === null ? 'muted' : undefined },
        runs: { text: String(x.finishes) },
        perf: { text: formatPoints(x.performancePoints), tone: 'muted' },
        grind: { text: formatPoints(x.grindPoints), tone: 'muted' },
      },
    };
  });
  return {
    title: 'Tabelle',
    badge: s.category?.label,
    valueLabel: 'Punkte',
    columns,
    rows,
    soloColumns: ['class', 'best', 'runs', 'perf', 'grind'],
    footer: s.eventBest ? `Event-Bestzeit · ${s.eventBest.name} · ${formatDuration(s.eventBest.ms, true)}` : undefined,
  };
}
