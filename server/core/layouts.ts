import type { Composition, LayoutDef, SlotDef } from '../../shared/types';
import { HOST_FEED_ID } from '../../shared/host';

/**
 * Raster aus 16:9-Kacheln auf der 16:9-Leinwand. Auf dieser Leinwand ist eine Kachel genau dann 16:9,
 * wenn ihre normierte Breite gleich ihrer normierten Höhe ist. Das Raster wird mittig gesetzt,
 * eine unvollständige letzte Reihe ebenfalls.
 */
function grid16x9(cols: number, rows: number, count: number): SlotDef[] {
  const size = Math.min(1 / cols, 1 / rows);
  const top = (1 - rows * size) / 2;
  const slots: SlotDef[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const inRow = Math.min(cols, count - r * cols);
    const left = (1 - inRow * size) / 2;
    slots.push({ id: `s${i + 1}`, x: left + c * size, y: top + r * size, w: size, h: size });
  }
  return slots;
}

/** Standard-Layouts für Multi-Feed-Produktionen (16:9-Leinwand). */
const BASE_LAYOUTS: LayoutDef[] = [
  { id: 'single', name: 'Einzel', hotkey: 'q', slots: [{ id: 'main', x: 0, y: 0, w: 1, h: 1 }] },
  {
    id: 'duo',
    name: 'Duell',
    hotkey: 'w',
    slots: [
      // Zwei volle 16:9-Bilder nebeneinander, darunter Platz für Bauchbinde und Ticker
      { id: 'left', x: 0, y: 0.2, w: 0.5, h: 0.5 },
      { id: 'right', x: 0.5, y: 0.2, w: 0.5, h: 0.5 },
    ],
  },
  {
    id: 'featured',
    name: 'Haupt + 3',
    hotkey: 'e',
    slots: [
      // Hauptbild 3/4 und drei Nebenbilder 1/4 – alle 16:9; unten bleibt ein Band für Infos und Ticker
      { id: 'main', x: 0, y: 0, w: 0.75, h: 0.75 },
      { id: 'side1', x: 0.75, y: 0, w: 0.25, h: 0.25 },
      { id: 'side2', x: 0.75, y: 0.25, w: 0.25, h: 0.25 },
      { id: 'side3', x: 0.75, y: 0.5, w: 0.25, h: 0.25 },
    ],
  },
  {
    id: 'featured1',
    name: 'Haupt + 1',
    hotkey: 'x',
    noLogos: true,
    // In der freien Fläche oben rechts: die Browserquelle „Chat“ aus OBS, nur in diesem Layout
    obsSources: ['Chat'],
    slots: [
      // Wie „Haupt + 3“, aber nur das unterste Nebenbild; die beiden oberen Plätze rechts bleiben frei
      { id: 'main', x: 0, y: 0, w: 0.75, h: 0.75 },
      { id: 'side3', x: 0.75, y: 0.5, w: 0.25, h: 0.25 },
    ],
  },
  { id: 'quad', name: '4er', hotkey: 'r', slots: grid16x9(2, 2, 4) },
  { id: 'grid', name: 'Alle', hotkey: 't', slots: [] },
  { id: 'starting', name: 'Starting Soon', hotkey: 'z', slots: [] },
  { id: 'pause', name: 'Pause', hotkey: 'y', slots: [] },
];

/** Raster „Alle“ passend zur Anzahl der Feeds: so viele Spalten, dass die 16:9-Kacheln möglichst groß werden. */
export function gridSlots(count: number): SlotDef[] {
  if (count <= 0) return [];
  let best = { cols: 1, rows: 1, size: 0 };
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const size = Math.min(1 / cols, 1 / rows);
    // Bei Gleichstand mehr Spalten: weniger Reihen, mehr Platz unten für Ticker und Bauchbinde
    if (size >= best.size - 1e-9) best = { cols, rows, size };
  }
  return grid16x9(best.cols, best.rows, count);
}

export function defaultLayouts(feedCount: number): LayoutDef[] {
  const out: LayoutDef[] = [];
  for (const l of BASE_LAYOUTS) {
    if (l.id === 'grid') {
      // 5er bis 9er – so weit es Feeds gibt, plus einer für die Kommentar-Kamera (z. B. 8 Runner → bis 9er)
      for (const n of [5, 6, 7, 8, 9]) {
        if (n > feedCount + 1) break;
        out.push({ id: `grid${n}`, name: `${n}er`, hotkey: GROUP_HOTKEYS[n], slots: gridSlots(n) });
      }
      out.push({ ...l, slots: gridSlots(feedCount) });
      const withHost = hostCenterLayout(feedCount);
      if (withHost) out.push(withHost);
    } else out.push(l);
  }
  return out;
}

/**
 * „Alle + Kommentar“: die Kommentar-Kamera fest im mittleren Feld, alle Runner außen herum.
 * Bei 8 Runnern ein volles 3×3-Raster, das die ganze Leinwand füllt.
 */
export function hostCenterLayout(feedCount: number): LayoutDef | null {
  if (feedCount < 2) return null;
  const slots = gridSlots(feedCount + 1);
  const cols = Math.round(1 / slots[0].w);
  const rows = Math.ceil(slots.length / cols);
  // Mittleres Feld: mittlere Reihe, mittlere Spalte (bei gerader Anzahl die linke der beiden)
  const center = Math.min(slots.length - 1, Math.floor((rows - 1) / 2) * cols + Math.floor((cols - 1) / 2));
  let n = 0;
  const named = slots.map((s, i) => (i === center ? { ...s, id: 'host' } : { ...s, id: `s${++n}` }));
  return { id: 'grid-host', name: 'Alle + Kommentar', hotkey: 'u', slots: named, hostSlot: 'host' };
}

/** Tastenkürzel der Gruppen-Layouts (Zahlen sind für die Feeds belegt) */
const GROUP_HOTKEYS: Record<number, string> = { 5: 'a', 6: 's', 7: 'd', 8: 'f', 9: 'g' };

/** Standard-Layouts für 10 Feeds (Rückwärtskompatibilität, Tests). */
export const DEFAULT_LAYOUTS: LayoutDef[] = defaultLayouts(10);

export function emptyComposition(layout: LayoutDef): Composition {
  return {
    layoutId: layout.id,
    slots: Object.fromEntries(layout.slots.map((s) => [s.id, s.id === layout.hostSlot ? HOST_FEED_ID : null])),
  };
}

/**
 * Wechselt das Layout und übernimmt die bisherigen Feeds der Reihe nach
 * in die neuen Slots – so bleibt der Hauptfeed beim Layoutwechsel im ersten Slot.
 */
export function switchLayout(current: Composition, from: LayoutDef | undefined, to: LayoutDef): Composition {
  const ordered = (from?.slots ?? [])
    .map((s) => current.slots[s.id])
    .filter((f): f is string => !!f && !(to.hostSlot && f === HOST_FEED_ID));
  const next = emptyComposition(to);
  const free = to.slots.filter((s) => s.id !== to.hostSlot);
  free.forEach((slot, i) => {
    next.slots[slot.id] = ordered[i] ?? null;
  });
  if (current.host) next.host = { ...current.host };
  // Kommentar fest im Layout: kein zusätzliches Overlay
  if (to.hostSlot && next.host?.mode === 'pip') next.host = { ...next.host, mode: 'off' };
  return next;
}

/** Setzt einen Feed in einen Slot; steckt er schon in einem anderen Slot, werden die beiden getauscht. */
export function assignFeed(comp: Composition, slotId: string, feedId: string | null): Composition {
  if (!(slotId in comp.slots)) return comp;
  const slots = { ...comp.slots };
  const previous = slots[slotId];
  if (feedId) {
    for (const [sid, fid] of Object.entries(slots)) {
      if (fid === feedId && sid !== slotId) slots[sid] = previous ?? null;
    }
  }
  slots[slotId] = feedId;
  return { ...comp, slots };
}

/** Feeds einer Belegung in Slot-Reihenfolge. */
export function feedsInComposition(comp: Composition, layout: LayoutDef | undefined): string[] {
  // Die Kommentar-Kamera (HOST_FEED_ID) ist kein Runner-Feed
  const isFeed = (f: string | null | undefined): f is string => !!f && f !== HOST_FEED_ID;
  if (!layout) return Object.values(comp.slots).filter(isFeed);
  return layout.slots.map((s) => comp.slots[s.id]).filter(isFeed);
}

export function sameComposition(a: Composition, b: Composition): boolean {
  if (a.layoutId !== b.layoutId) return false;
  const ha = a.host ?? { mode: 'off', corner: 'br' };
  const hb = b.host ?? { mode: 'off', corner: 'br' };
  if (ha.mode !== hb.mode || (ha.mode === 'pip' && ha.corner !== hb.corner)) return false;
  const keys = new Set([...Object.keys(a.slots), ...Object.keys(b.slots)]);
  for (const k of keys) if ((a.slots[k] ?? null) !== (b.slots[k] ?? null)) return false;
  return true;
}

/** OBS-Transform für einen Slot auf einer Leinwand der Größe width × height. */
export function slotTransform(slot: { x: number; y: number; w: number; h: number }, width: number, height: number) {
  return {
    positionX: Math.round(slot.x * width),
    positionY: Math.round(slot.y * height),
    alignment: 5, // oben links
    boundsType: 'OBS_BOUNDS_SCALE_INNER',
    boundsAlignment: 0, // zentriert innerhalb des Slots
    boundsWidth: Math.max(1, Math.round(slot.w * width)),
    boundsHeight: Math.max(1, Math.round(slot.h * height)),
  };
}
