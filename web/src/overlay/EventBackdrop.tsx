import type { CSSProperties, ReactNode } from 'react';
import type { Branding } from '../../../shared/types';
import type { Rect } from '../../../shared/host';
import type { BackdropSpots } from './backdrop';
// Montserrat lokal (OBS braucht kein Internet): Light, Medium, SemiBold, Bold, ExtraBold, Black + Kursiv
import '@fontsource/montserrat/300.css';
import '@fontsource/montserrat/500.css';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/600-italic.css';
import '@fontsource/montserrat/700.css';
import '@fontsource/montserrat/800.css';
import '@fontsource/montserrat/800-italic.css';
import '@fontsource/montserrat/900.css';
import '@fontsource/montserrat/900-italic.css';
import './boards.css';

type StarColor = 'yellow' | 'orange' | 'pink' | 'purple';

export const starUrl = (color: StarColor) => `/design/star-${color}.webp`;

/** Deko-Sterne wie auf dem Pausenbild: am Rand, damit sie in Lücken zwischen den Kacheln auftauchen. */
const DECO: Array<{ x: number; y: number; size: number; color: StarColor; delay: number }> = [
  { x: 0.035, y: 0.08, size: 56, color: 'purple', delay: 0 },
  { x: 0.385, y: 0.05, size: 48, color: 'purple', delay: 1.6 },
  { x: 0.505, y: 0.03, size: 58, color: 'pink', delay: 0.8 },
  { x: 0.61, y: 0.075, size: 44, color: 'yellow', delay: 2.4 },
  { x: 0.975, y: 0.3, size: 46, color: 'purple', delay: 1.1 },
  { x: 0.03, y: 0.82, size: 48, color: 'purple', delay: 2 },
  { x: 0.965, y: 0.8, size: 54, color: 'pink', delay: 0.4 },
  { x: 0.2, y: 0.93, size: 34, color: 'orange', delay: 2.9 },
  { x: 0.8, y: 0.94, size: 36, color: 'yellow', delay: 1.4 },
  // kleine Sterne dazwischen
  { x: 0.13, y: 0.22, size: 22, color: 'yellow', delay: 3.3 },
  { x: 0.27, y: 0.6, size: 20, color: 'pink', delay: 1.9 },
  { x: 0.45, y: 0.84, size: 24, color: 'purple', delay: 0.6 },
  { x: 0.72, y: 0.38, size: 20, color: 'orange', delay: 2.6 },
  { x: 0.87, y: 0.12, size: 26, color: 'yellow', delay: 1.2 },
  { x: 0.9, y: 0.62, size: 22, color: 'purple', delay: 3.8 },
  { x: 0.06, y: 0.5, size: 24, color: 'orange', delay: 2.2 },
  { x: 0.56, y: 0.48, size: 18, color: 'pink', delay: 4.1 },
];

const rectStyle = (r: Rect): CSSProperties => ({
  left: `${r.x * 100}%`,
  top: `${r.y * 100}%`,
  width: `${r.w * 100}%`,
  height: `${r.h * 100}%`,
});

/**
 * Event-Hintergrund (1920×1080): Schwarz mit warmem Schein unten links und violettem unten rechts,
 * Deko-Sterne, feine Scanlines; Logos in den freien Flächen.
 */
export function Backdrop({
  branding,
  spots,
  stars = true,
  children,
}: {
  branding: Branding;
  spots?: BackdropSpots;
  stars?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="ev-bg">
      {stars &&
        DECO.map((s, i) => (
          // Außen: langsames Schweben im Loop, innen: Funkeln
          <span
            key={i}
            className="ev-deco"
            style={
              {
                left: `${s.x * 100}%`,
                top: `${s.y * 100}%`,
                width: s.size,
                height: s.size,
                animationDuration: `${11 + (i % 5) * 2.3}s`,
                animationDelay: `${-s.delay * 3}s`,
                '--fx': `${(i % 2 ? 1 : -1) * (10 + (i % 3) * 6)}px`,
                '--fy': `${-14 - (i % 4) * 5}px`,
              } as CSSProperties
            }
          >
            <img src={starUrl(s.color)} alt="" style={{ animationDelay: `${s.delay}s` }} />
          </span>
        ))}
      {spots?.logo && branding.logo && (
        <CrtLogo src={branding.logo} className="ev-logo" style={rectStyle(spots.logo)} />
      )}
      {spots?.partner && branding.partnerLogo && (
        <img className="ev-partner" src={branding.partnerLogo} alt="" style={rectStyle(spots.partner)} />
      )}
      {children}
      <div className="ev-scan" aria-hidden />
    </div>
  );
}

/**
 * Event-Logo im Hintergrund mit Idle-Animation: leichtes Schweben, Scanlines, ein wandernder Lichtstreifen
 * und ab und zu ein kurzes Röhren-Flackern mit Farbversatz – wie auf einem alten CRT-Fernseher.
 * In Tabellen bleibt das Logo statisch (dort ein normales <img>).
 */
export function CrtLogo({ src, className, style }: { src: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={`crt-logo ${className ?? ''}`} style={{ ...style, '--logo': `url("${src}")` } as CSSProperties}>
      <img src={src} alt="" draggable={false} />
    </div>
  );
}

/** Platzierung als Stern-Abzeichen: 1 Gold, 2 Orange, 3 Pink, ab 4 schlicht. */
export function RankBadge({ rank, size = 'md' }: { rank: number; size?: 'sm' | 'md' | 'lg' }) {
  const color: StarColor | null = rank === 1 ? 'yellow' : rank === 2 ? 'orange' : rank === 3 ? 'pink' : null;
  if (!color) return <span className={`ev-rank plain ${size}`}>{rank}</span>;
  return (
    <span className={`ev-rank star ${size}`} style={{ backgroundImage: `url(${starUrl(color)})` }}>
      {rank}
    </span>
  );
}
