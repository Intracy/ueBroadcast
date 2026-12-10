import { HOST_FEED_ID } from '../shared/host';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUTS,
  defaultLayouts,
  assignFeed,
  emptyComposition,
  gridSlots,
  slotTransform,
  switchLayout,
} from '../server/core/layouts';

const layout = (id: string) => DEFAULT_LAYOUTS.find((l) => l.id === id)!;

describe('Layouts', () => {
  it('übernimmt beim Layoutwechsel die Feeds in Slot-Reihenfolge', () => {
    const featured = emptyComposition(layout('featured'));
    featured.slots = { main: 'a', side1: 'b', side2: 'c', side3: 'd' };
    const duo = switchLayout(featured, layout('featured'), layout('duo'));
    expect(duo).toEqual({ layoutId: 'duo', slots: { left: 'a', right: 'b' } });
    const single = switchLayout(duo, layout('duo'), layout('single'));
    expect(single.slots.main).toBe('a');
  });

  it('tauscht Feeds, statt sie doppelt zu belegen', () => {
    const comp = { layoutId: 'duo', slots: { left: 'a', right: 'b' } };
    expect(assignFeed(comp, 'left', 'b').slots).toEqual({ left: 'b', right: 'a' });
    expect(assignFeed(comp, 'right', 'c').slots).toEqual({ left: 'a', right: 'c' });
    expect(assignFeed(comp, 'gibtsnicht', 'c')).toBe(comp);
  });

  it('rechnet Slots in OBS-Transformationen um', () => {
    const t = slotTransform({ x: 0.75, y: 1 / 3, w: 0.25, h: 1 / 3 }, 1920, 1080);
    expect(t).toMatchObject({ positionX: 1440, positionY: 360, boundsWidth: 480, boundsHeight: 360 });
    expect(t.boundsType).toBe('OBS_BOUNDS_SCALE_INNER');
  });

  it('hat in allen Standard-Layouts unbeschnittene 16:9-Slots', () => {
    // Auf der 16:9-Leinwand ist ein Slot genau dann 16:9, wenn normierte Breite und Höhe gleich sind
    for (const l of [
      ...DEFAULT_LAYOUTS,
      ...[1, 2, 3, 5, 7, 12].map((n) => ({ id: `grid${n}`, slots: gridSlots(n) })),
    ]) {
      for (const s of l.slots) expect(s.w, `${l.id}/${s.id}`).toBeCloseTo(s.h, 9);
    }
    // Haupt + 3: Hauptbild 3/4, Nebenbilder stapeln sich genau daneben
    const f = layout('featured').slots;
    expect(f[0]).toMatchObject({ w: 0.75, h: 0.75 });
    expect(f[3].y + f[3].h).toBeCloseTo(0.75, 9);
    // Raster mit 10 Feeds: 4 Spalten, letzte Reihe mittig
    const g = gridSlots(10);
    expect(g[0].w).toBeCloseTo(0.25, 9);
    expect(g[8].x).toBeCloseTo(0.25, 9);
  });

  it('Haupt + 1: Hauptbild plus ein Nebenbild unten rechts, oben rechts frei', () => {
    const from = { layoutId: 'featured', slots: { main: 'a', side1: 'b', side2: 'c', side3: 'd' } };
    const r = switchLayout(from, layout('featured'), layout('featured1'));
    // Reihenfolge bleibt: Hauptbild und der nächste Runner
    expect(r).toEqual({ layoutId: 'featured1', slots: { main: 'a', side3: 'b' } });
    expect(layout('featured1').slots.find((s) => s.id === 'side3')).toMatchObject({ x: 0.75, y: 0.5 });
    // Freie Fläche oben rechts bleibt leer, ohne Logos
    expect(layout('featured1').noLogos).toBe(true);
  });

  it('bietet 5er bis 9er passend zur Zahl der Feeds', () => {
    const ids = (n: number) => defaultLayouts(n).map((l) => l.id);
    expect(ids(8)).toEqual([
      'single',
      'duo',
      'featured',
      'featured1',
      'quad',
      'grid5',
      'grid6',
      'grid7',
      'grid8',
      'grid9',
      'grid',
      'grid-host',
      'starting',
      'pause',
    ]);
    expect(ids(4)).toContain('grid5');
    expect(ids(4)).not.toContain('grid6');
    const nine = defaultLayouts(8).find((l) => l.id === 'grid9')!;
    expect(nine).toMatchObject({ name: '9er', hotkey: 'g' });
    expect(nine.slots).toHaveLength(9);
    const keys = defaultLayouts(9).map((l) => l.hotkey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('hat alle Slots innerhalb der Leinwand', () => {
    for (const l of DEFAULT_LAYOUTS) {
      for (const s of l.slots) {
        expect(s.x + s.w).toBeLessThanOrEqual(1.0001);
        expect(s.y + s.h).toBeLessThanOrEqual(1.0001);
      }
    }
  });

  it('Alle + Kommentar: Kamera fest in der Mitte, Runner füllen den ganzen Rahmen', () => {
    const l = defaultLayouts(8).find((x) => x.id === 'grid-host')!;
    expect(l.slots).toHaveLength(9);
    const host = l.slots.find((s) => s.id === l.hostSlot)!;
    expect(host).toMatchObject({ x: 1 / 3, y: 1 / 3 });
    const area = l.slots.reduce((a, s) => a + s.w * s.h, 0);
    expect(area).toBeCloseTo(1, 6);
    const comp = emptyComposition(l);
    expect(comp.slots.host).toBe(HOST_FEED_ID);
  });
});
