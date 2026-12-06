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
          <img
            key={i}
            className="ev-deco"
            src={starUrl(s.color)}
            alt=""
            style={{
              left: `${s.x * 100}%`,
              top: `${s.y * 100}%`,
              width: s.size,
              height: s.size,
              animationDelay: `${s.delay}s`,
            }}
          />
        ))}
      {spots?.logo && branding.logo && (
        <img className="ev-logo" src={branding.logo} alt="" style={rectStyle(spots.logo)} />
      )}
      {spots?.partner && branding.partnerLogo && (
        <img className="ev-partner" src={branding.partnerLogo} alt="" style={rectStyle(spots.partner)} />
      )}
      {children}
      <div className="ev-scan" aria-hidden />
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
