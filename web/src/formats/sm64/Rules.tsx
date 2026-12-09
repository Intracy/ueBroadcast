import type { CSSProperties, ReactNode } from 'react';

// Regeln des 70 Star Invitational als Folien (1920×1080). Jedes Element mit „rl-el“ fliegt einzeln herein
// bzw. hinaus; `from` gibt die Richtung, `d` die Reihenfolge (leicht versetzt).

type From = 'top' | 'bottom' | 'left' | 'right' | 'zoom';

function El({
  from = 'bottom',
  d = 0,
  className = '',
  style,
  children,
}: {
  from?: From;
  d?: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <div className={`rl-el from-${from} ${className}`} style={{ ...style, '--d': d } as CSSProperties}>
      {children}
    </div>
  );
}

function Star({ color, size, n }: { color: 'yellow' | 'orange' | 'pink' | 'purple'; size: number; n?: number }) {
  return (
    <span className={`rl-star ${color}`} style={{ width: size, height: size }}>
      {n !== undefined && <b style={{ fontSize: size * 0.42 }}>{n}</b>}
    </span>
  );
}

function RulesOverview() {
  const items: Array<{ color: 'yellow' | 'orange' | 'pink'; text: ReactNode }> = [
    { color: 'yellow', text: 'Erster Run des Tages muss ins Ziel' },
    {
      color: 'orange',
      text: (
        <>
          Danach:
          <br />
          Runs &amp; Resets nach Belieben
        </>
      ),
    },
    { color: 'pink', text: 'Nur beendete Runs zählen' },
  ];
  return (
    <div className="rl-s1">
      <El from="left" d={0}>
        <h1 className="rl-title">Die Regeln</h1>
      </El>
      <El from="left" d={1} className="rl-rule" />
      <div className="rl-s1-cols">
        {items.map((it, i) => (
          <div key={i} className="rl-s1-col">
            <El from="zoom" d={2 + i}>
              <Star color={it.color} size={330} n={i + 1} />
            </El>
            <El from="bottom" d={3 + i} className="rl-s1-text">
              {it.text}
            </El>
          </div>
        ))}
      </div>
    </div>
  );
}

function RulesScoring() {
  return (
    <div className="rl-s2">
      <El from="top" d={0}>
        <h1 className="rl-title">So wird gewertet</h1>
      </El>
      <El from="top" d={1} className="rl-sub">
        Jeder hat eine eigene Zielzeit
      </El>
      <div className="rl-bars">
        <El from="left" d={2} className="rl-bar-wrap perf">
          <div className="rl-bar perf">
            <span className="rl-chrome">Performance 70&nbsp;%</span>
          </div>
        </El>
        <El from="right" d={3} className="rl-bar-wrap grind">
          <div className="rl-bar grind">
            <span className="rl-chrome">Grind 30&nbsp;%</span>
          </div>
        </El>
      </div>
      <El from="bottom" d={4} className="rl-max">
        <Star color="yellow" size={190} />
        <span>
          max. <strong>10.000</strong> Punkte
        </span>
      </El>
    </div>
  );
}

function RulesDetail() {
  return (
    <div className="rl-s3">
      <div className="rl-s3-col">
        <El from="left" d={0}>
          <h1 className="rl-title tilt">Performance</h1>
        </El>
        <El from="left" d={1} className="rl-s3-text">
          Schneller als deine Zielzeit
          <br />= mehr Punkte pro Run
        </El>
        <div className="rl-s3-stars">
          <El from="zoom" d={2} className="rl-s3-star">
            <Star color="purple" size={150} />
            <span>
              +30&nbsp;%
              <br />
              ×0,25
            </span>
          </El>
          <El from="zoom" d={3} className="rl-s3-star">
            <Star color="pink" size={210} />
            <span>
              Zielzeit
              <br />
              ×1
            </span>
          </El>
          <El from="zoom" d={4} className="rl-s3-star">
            <Star color="yellow" size={280} />
            <span>
              −10&nbsp;%
              <br />
              ×1,5
            </span>
          </El>
        </div>
      </div>
      <El from="top" d={1} className="rl-divider" />
      <div className="rl-s3-col">
        <El from="right" d={0}>
          <h1 className="rl-title big">Grind</h1>
        </El>
        <El from="right" d={1} className="rl-s3-text">
          Jede Minute im Run zählt
        </El>
        <El from="zoom" d={3} className="rl-s3-grind">
          <Star color="orange" size={400} />
        </El>
      </div>
    </div>
  );
}

function RulesStrategy() {
  return (
    <div className="rl-s4">
      <El from="top" d={0}>
        <h1 className="rl-title">Worauf es ankommt</h1>
      </El>
      <div className="rl-s4-row">
        <El from="zoom" d={1}>
          <Star color="yellow" size={300} n={1} />
        </El>
        <El from="left" d={2} className="rl-s4-text">
          <strong>Früh eine starke Bestzeit holen</strong>
          <small>zählt nur für folgende Runs – nicht rückwirkend</small>
        </El>
        <El from="left" d={3} className="rl-arrow" />
        <El from="zoom" d={4}>
          <Star color="pink" size={300} n={2} />
        </El>
        <El from="right" d={5} className="rl-s4-text">
          <strong>Dann so viele Runs wie möglich beenden</strong>
        </El>
      </div>
    </div>
  );
}

/** Folien 1–4 der Regeln, in dieser Reihenfolge. */
export const SM64_RULES = [RulesOverview, RulesScoring, RulesDetail, RulesStrategy];
