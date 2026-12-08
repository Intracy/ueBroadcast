import type { CSSProperties } from 'react';
import type { Rect } from '../../../shared/host';
import type { Branding } from '../../../shared/types';
import type { BoardData, BoardRow } from '../formats/board';
import { Backdrop, RankBadge } from './EventBackdrop';
import { Avatar } from '../components/Avatar';
import './boards.css';

/** Kompakte Karte eines Runners für Band und Lower Third. */
function BoardCard({ row, onAir }: { row: BoardRow; onAir: boolean }) {
  return (
    <div className={`ovb-card ${row.active ? 'active' : ''} ${onAir ? 'on-air' : ''} ${row.rank === 1 ? 'first' : ''}`}>
      <span className="ovb-rank">
        <RankBadge rank={row.rank} size="sm" />
      </span>
      <span className="ovb-name">
        {row.active && <i className="ovb-dot" aria-hidden />}
        <Avatar src={row.avatar} className="ovb-avatar" />
        <span className="ovb-name-text">{row.name}</span>
      </span>
      <span className={`ovb-value ${row.value === '–' ? 'none' : ''}`}>{row.value}</span>
      <span className="ovb-detail">{row.detail}</span>
    </div>
  );
}

function BoardLabel({ data, branding }: { data: BoardData; branding?: Branding }) {
  return (
    <div className={`ovb-label ${branding?.logo ? 'with-logo' : ''}`}>
      {branding?.logo && <img className="ovb-label-logo" src={branding.logo} alt="" />}
      <strong>{data.title}</strong>
      <small>{data.badge ? `${data.badge} · ${data.valueLabel}` : data.valueLabel}</small>
    </div>
  );
}

/**
 * Tabellen-Band im freien Platz unter den Feeds. Bis 6 Runner eine Reihe, darüber zwei,
 * sofern die Höhe reicht.
 */
export function BoardStrip({
  data,
  rect,
  onAir,
  branding,
}: {
  data: BoardData;
  rect: Rect;
  onAir: Set<string>;
  branding?: Branding;
}) {
  const heightPx = rect.h * 1080;
  const twoRows = data.rows.length > 6 && heightPx >= 160;
  const rows = twoRows ? 2 : 1;
  const shown = data.rows.slice(0, rows * 8);
  const cols = Math.ceil(shown.length / rows);
  const style: CSSProperties = {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.w * 100}%`,
    height: `${rect.h * 100}%`,
  };
  return (
    <div className={`ovb-strip ${twoRows ? 'two-rows' : 'one-row'}`} style={style}>
      <BoardLabel data={data} branding={heightPx >= 150 ? branding : undefined} />
      <div
        className="ovb-grid"
        style={{
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
        }}
      >
        {shown.map((row) => (
          <BoardCard key={row.feedId} row={row} onAir={onAir.has(row.feedId)} />
        ))}
      </div>
    </div>
  );
}

/** Tabelle als Lower Third über dem Kommentar-Vollbild: die besten fünf. */
export function BoardLower({
  data,
  onAir,
  tickerOn,
  branding,
}: {
  data: BoardData;
  onAir: Set<string>;
  tickerOn: boolean;
  branding?: Branding;
}) {
  return (
    <div className={`ovb-lower ${tickerOn ? 'above-ticker' : ''}`}>
      {branding?.logo ? (
        // Nur das Event-Logo, mittig – ohne Titel und Wertung
        <div className="ovb-label with-logo logo-only">
          <img className="ovb-label-logo" src={branding.logo} alt={data.title} />
        </div>
      ) : (
        <BoardLabel data={data} branding={branding} />
      )}
      <div
        className="ovb-grid"
        style={{ gridTemplateColumns: `repeat(${Math.min(5, data.rows.length)}, minmax(0, 1fr))` }}
      >
        {data.rows.slice(0, 5).map((row) => (
          <BoardCard key={row.feedId} row={row} onAir={onAir.has(row.feedId)} />
        ))}
      </div>
    </div>
  );
}

/** Vollbild-Grafik: komplette Tabelle mit allen Stats, auf dem Event-Hintergrund. */
export function BoardFull({
  data,
  eventName,
  onAir,
  branding = {},
}: {
  data: BoardData;
  eventName: string;
  onAir: Set<string>;
  branding?: Branding;
}) {
  const dense = data.rows.length > 10;
  return (
    <div className={`ovb-full ${dense ? 'dense' : ''}`}>
      <Backdrop branding={branding}>
        <div className="ovb-full-inner">
          <header className="ovb-full-head">
            {branding.logo ? (
              <img className="ovb-full-logo" src={branding.logo} alt={eventName} />
            ) : (
              <span className="ovb-kicker">{eventName}</span>
            )}
            <div className="ovb-full-title">
              <h1>{data.title}</h1>
              <span className="ovb-scoring">
                {data.badge ? `${data.badge} · ` : ''}Wertung: {data.valueLabel}
              </span>
            </div>
          </header>
          <div className="ovb-rule" />
          <table className="ovb-table">
            <thead>
              <tr>
                <th className="rank">#</th>
                <th className="name">Runner</th>
                <th className="num value">{data.valueLabel}</th>
                {data.columns.map((c) => (
                  <th key={c.key} className={c.numeric ? 'num' : ''}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, i) => (
                <tr
                  key={row.feedId}
                  className={`${row.active ? 'active' : ''} ${onAir.has(row.feedId) ? 'on-air' : ''} ${row.rank <= 3 ? `top top${row.rank}` : ''}`}
                  style={{ animationDelay: `${i * 45}ms` }}
                >
                  <td className="rank">
                    <RankBadge rank={row.rank} size={dense ? 'sm' : 'md'} />
                  </td>
                  <td className="name">
                    <span className="ovb-name-cell">
                      {row.active && <i className="ovb-dot" aria-hidden />}
                      <Avatar src={row.avatar} className="ovb-avatar" />
                      <span className="ovb-name-text">{row.name}</span>
                    </span>
                  </td>
                  <td className={`num value ${row.value === '–' ? 'none' : ''}`}>{row.value}</td>
                  {data.columns.map((c) => {
                    const cell = row.cells[c.key];
                    return (
                      <td key={c.key} className={`${c.numeric ? 'num' : ''} ${cell?.tone ?? ''}`}>
                        {cell?.text ?? '–'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <footer className="ovb-full-foot">
            <span>{data.footer}</span>
            {branding.partnerLogo && <img className="ovb-full-partner" src={branding.partnerLogo} alt="" />}
          </footer>
        </div>
      </Backdrop>
    </div>
  );
}
