// Wohin das Event-Logo im Hintergrund kommt: in die größte freie Fläche, die die Kacheln eines Layouts lassen.
import type { Rect } from './host';

/** Seitenverhältnis des Event-Logos (Breite / Höhe), Standard: 70-Star-Logo */
export const LOGO_ASPECT = 1400 / 620;

const W = 1920;
const H = 1080;
const CELL = 24; // Raster in Pixeln (1920 und 1080 sind Vielfache von 24)
const COLS = W / CELL;
const ROWS = H / CELL;

export interface LogoSpotOptions {
  aspect?: number;
  /** Kleinste sinnvolle Logobreite in Pixeln (darunter: kein Logo) */
  minWidth?: number;
  /** Größte Logobreite in Pixeln */
  maxWidth?: number;
  /** Abstand zum Rand der freien Fläche, Anteil der kleineren Seite */
  padding?: number;
  /** Bevorzugte Lage (0–1); Standard: Bildmitte */
  prefer?: { x: number; y: number };
  /** Wie stark die bevorzugte Lage zählt (Pixel Logobreite je Bildbreite Abstand) */
  preferWeight?: number;
  /** Logo mittig in die gefundene freie Fläche setzen (statt zur bevorzugten Lage zu rücken) */
  centerInArea?: boolean;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Sucht die freie Fläche, in die das Logo am größten passt. `blocked` sind belegte Flächen (0–1),
 * etwa Kacheln, Kommentar-Bild, Tabellen-Band oder Ticker. Liefert die Logo-Fläche (0–1) oder `null`.
 */
export function logoSpot(blocked: Rect[], opts: LogoSpotOptions = {}): Rect | null {
  const aspect = opts.aspect ?? LOGO_ASPECT;
  const minWidth = opts.minWidth ?? 200;
  const maxWidth = opts.maxWidth ?? 620;
  const padding = opts.padding ?? 0.12;
  const prefer = opts.prefer ?? { x: 0.5, y: 0.5 };
  const preferWeight = opts.preferWeight ?? 2;

  // Belegte Zellen markieren (eine Zelle gilt als belegt, sobald eine Fläche sie berührt)
  const free: boolean[][] = Array.from({ length: ROWS }, () => new Array<boolean>(COLS).fill(true));
  for (const r of blocked) {
    if (r.w <= 0 || r.h <= 0) continue;
    const c0 = Math.max(0, Math.floor((r.x * W + 0.5) / CELL));
    const c1 = Math.min(COLS, Math.ceil((r.x * W + r.w * W - 0.5) / CELL));
    const r0 = Math.max(0, Math.floor((r.y * H + 0.5) / CELL));
    const r1 = Math.min(ROWS, Math.ceil((r.y * H + r.h * H - 0.5) / CELL));
    for (let y = r0; y < r1; y++) for (let x = c0; x < c1; x++) free[y][x] = false;
  }

  // Für jede Zeile als Unterkante: Höhe freier Zellen darüber, dann alle Spannen links→rechts prüfen
  const heights = new Array<number>(COLS).fill(0);
  let best: { w: number; rect: Rect } | null = null;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) heights[x] = free[y][x] ? heights[x] + 1 : 0;
    for (let left = 0; left < COLS; left++) {
      let minH = Infinity;
      for (let right = left; right < COLS; right++) {
        minH = Math.min(minH, heights[right]);
        if (minH === 0) break;
        const areaW = (right - left + 1) * CELL;
        const areaH = minH * CELL;
        const pad = Math.min(areaW, areaH) * padding;
        const fitW = Math.min(areaW - 2 * pad, (areaH - 2 * pad) * aspect, maxWidth);
        if (fitW < minWidth) continue;
        // Größe zählt, bei ähnlicher Größe gewinnt die Fläche näher an der bevorzugten Lage
        const cx = (left * CELL + areaW / 2) / W;
        const cy = ((y + 1 - minH) * CELL + areaH / 2) / H;
        const score = fitW - Math.hypot(cx - prefer.x, cy - prefer.y) * preferWeight;
        if (!best || score > best.w) {
          const fitH = fitW / aspect;
          // Innerhalb der Fläche zur bevorzugten Lage hin rücken (Mitte, wenn sie mittig liegt)
          const slackX = areaW - fitW - 2 * pad;
          const slackY = areaH - fitH - 2 * pad;
          const ax = opts.centerInArea
            ? left * CELL + (areaW - fitW) / 2
            : left * CELL + pad + slackX * clamp01((prefer.x * W - left * CELL - pad - fitW / 2) / Math.max(1, slackX));
          const ay = opts.centerInArea
            ? (y + 1 - minH) * CELL + (areaH - fitH) / 2
            : (y + 1 - minH) * CELL +
              pad +
              slackY * clamp01((prefer.y * H - (y + 1 - minH) * CELL - pad - fitH / 2) / Math.max(1, slackY));
          best = { w: score, rect: { x: ax / W, y: ay / H, w: fitW / W, h: fitH / H } };
        }
      }
    }
  }
  return best?.rect ?? null;
}
