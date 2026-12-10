// Wo im Hintergrund eines Programmbilds Event-Logo und Veranstalter-Logo Platz haben.
import type { Branding, CommentaryInfo, Composition, GraphicsState, LayoutDef } from '../../../shared/types';
import { HOST_FEED_ID, TICKER_RESERVE, boardBand, hostOf, hostRect, type Rect } from '../../../shared/host';
import { logoSpot } from '../../../shared/logoSpot';

export interface BackdropSpots {
  logo: Rect | null;
  partner: Rect | null;
}

/** Seitenverhältnis des Veranstalter-Logos (ue media Wort-Bild-Marke) */
const PARTNER_ASPECT = 1375.5 / 530;

const px = (x: number, y: number, w: number, h: number): Rect => ({
  x: x / 1920,
  y: y / 1080,
  w: w / 1920,
  h: h / 1080,
});

/** Flächen, die über dem Hintergrund liegen: Kacheln, Kommentar-Bild, Tabellen, Ticker, Bauchbinde. */
export function coveredAreas(args: {
  layout: LayoutDef | undefined;
  comp: Composition;
  commentary: CommentaryInfo | null;
  graphics: GraphicsState | null;
  /** Format hat Tabellendaten (Band) */
  hasBoard: boolean;
  /** Format hat eine Seiten-Tabelle */
  hasSideBoard: boolean;
  tickerOn: boolean;
}): Rect[] {
  const { layout, comp, commentary, graphics: g, hasBoard, hasSideBoard, tickerOn } = args;
  const areas: Rect[] = [...(layout?.slots ?? [])];
  const host = hostOf(comp);
  if (commentary && host.mode === 'pip') {
    const box = hostRect(layout, host, commentary.size, tickerOn ? TICKER_RESERVE : 0);
    if (box) areas.push(box);
  }
  if (tickerOn) areas.push({ x: 0, y: 1 - TICKER_RESERVE, w: 1, h: TICKER_RESERVE });
  const solo = !!g?.soloStats && hasBoard && soloFeedId(layout, comp) !== null;
  if ((g?.miniBoard || solo) && hasBoard) areas.push(miniBoardRect(tickerOn));
  if (g?.lowerThird.visible) areas.push(px(72, 760, 860, 200));
  else if (g?.boardStrip && hasBoard && !g.miniBoard) {
    const band = boardBand(layout, tickerOn);
    if (band) areas.push(band);
  }
  if (g?.leaderboard && hasSideBoard) areas.push(px(1300, 100, 600, 760));
  return areas;
}

/** Logo-Plätze im Hintergrund. Ohne Kacheln (Pause) oder im Kommentar-Vollbild: keine. */
export function backdropSpots(
  branding: Branding,
  covered: Rect[],
  layout: LayoutDef | undefined,
  comp: Composition,
): BackdropSpots {
  if (!layout || layout.slots.length === 0 || layout.noLogos || hostOf(comp).mode === 'full')
    return { logo: null, partner: null };
  // Event-Logo groß und mittig in der größten Lücke, Veranstalter-Logo klein und möglichst unten rechts
  // Etwas kleiner, mit mehr Luft zum Rand, und mittig in der freien Fläche
  const logo = branding.logo
    ? logoSpot(covered, { padding: 0.2, maxWidth: 520, minWidth: 180, centerInArea: true })
    : null;
  const gap = 32;
  const around = logo
    ? [{ x: logo.x - gap / 1920, y: logo.y - gap / 1080, w: logo.w + (2 * gap) / 1920, h: logo.h + (2 * gap) / 1080 }]
    : [];
  const partner = branding.partnerLogo
    ? logoSpot([...covered, ...around], {
        aspect: PARTNER_ASPECT,
        minWidth: 150,
        maxWidth: 240,
        padding: 0.2,
        prefer: { x: 0.94, y: 0.94 },
        preferWeight: 300,
      })
    : null;
  return { logo, partner };
}

/**
 * Einzelansicht: der eine Runner, der allein im Bild ist (Layout mit genau einem Slot, kein Kommentar-Vollbild).
 * Sonst null – dann werden keine Solo-Stats gezeigt.
 */
export function soloFeedId(layout: LayoutDef | undefined, comp: Composition): string | null {
  if (!layout || layout.slots.length !== 1 || hostOf(comp).mode === 'full') return null;
  const feedId = comp.slots[layout.slots[0].id];
  return feedId && feedId !== HOST_FEED_ID ? feedId : null;
}

/** Fläche der Mini-Tabelle (Lower Third, wie .ovb-lower in boards.css): 96 px Rand, 118 px hoch. */
export function miniBoardRect(tickerOn: boolean): Rect {
  return px(96, 1080 - (tickerOn ? 96 : 40) - 118, 1920 - 192, 118);
}
