import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_LAYOUTS } from '../server/core/layouts';
import { Production } from '../server/core/production';
import { ObsController } from '../server/obs/obsController';
import { TwitchClient } from '../server/integrations/twitch';
import { sm64Format } from '../server/formats/sm64';
import { coveredAreas, miniBoardRect, soloFeedId } from '../web/src/overlay/backdrop';
import { SoloStatsLower, soloColumns } from '../web/src/overlay/Boards';
import { sm64BoardData } from '../web/src/formats/sm64/Sm64';
import { HOST_FEED_ID } from '../shared/host';
import type { Composition, GraphicsState } from '../shared/types';

const layout = (id: string) => DEFAULT_LAYOUTS.find((l) => l.id === id)!;
const comp = (layoutId: string, slots: Record<string, string | null>, host?: Composition['host']): Composition => ({
  layoutId,
  slots,
  ...(host ? { host } : {}),
});

describe('Solo-Stats: Einzelansicht erkennen', () => {
  it('liefert den Runner nur, wenn er allein im Bild ist', () => {
    expect(soloFeedId(layout('single'), comp('single', { main: 'r3' }))).toBe('r3');
    expect(soloFeedId(layout('single'), comp('single', { main: null }))).toBeNull();
    expect(soloFeedId(layout('single'), comp('single', { main: HOST_FEED_ID }))).toBeNull();
    expect(soloFeedId(layout('duo'), comp('duo', { a: 'r1', b: 'r2' }))).toBeNull();
    expect(soloFeedId(layout('pause'), comp('pause', {}))).toBeNull();
    // Kommentar im Vollbild verdeckt den Runner
    expect(soloFeedId(layout('single'), comp('single', { main: 'r3' }, { mode: 'full', corner: 'br' }))).toBeNull();
  });

  it('belegt im Hintergrund den Platz der Mini-Tabelle', () => {
    const g = { soloStats: true, miniBoard: false, lowerThird: { visible: false } } as GraphicsState;
    const args = { commentary: null, graphics: g, hasBoard: true, hasSideBoard: true, tickerOn: true };
    const rect = miniBoardRect(true);
    const on = coveredAreas({ ...args, layout: layout('single'), comp: comp('single', { main: 'r1' }) });
    expect(on).toContainEqual(rect);
    const off = coveredAreas({ ...args, layout: layout('duo'), comp: comp('duo', { a: 'r1', b: 'r2' }) });
    expect(off).not.toContainEqual(rect);
  });
});

describe('Solo-Stats: Grafik', () => {
  const make = async () => {
    const p = new Production(
      {
        id: 's',
        name: 'S',
        format: 'sm64-marathon',
        feeds: [
          { id: 'r1', label: 'Alpha', meta: { targetMs: 3_600_000, scoreClass: 'PRO' } },
          { id: 'r2', label: 'Beta' },
        ],
        simulation: { enabled: false },
      },
      sm64Format,
      { obs: new ObsController(null), twitch: new TwitchClient(null), publicUrl: 'http://x', persist: false },
    );
    await p.handleAction('format.runs.add', { feedId: 'r1', ms: 3_300_000 });
    return p;
  };

  it('schaltet per Grafik-Aktion und schreibt ins Logbuch', async () => {
    const p = await make();
    expect(p.getState().graphics.soloStats).toBe(false);
    await p.handleAction('graphics', { patch: { soloStats: true } });
    expect(p.getState().graphics.soloStats).toBe(true);
    expect(p.getState().log.at(-1)?.text).toBe('Solo-Stats eingeblendet');
  });

  it('zeigt Rang, Name, Wertung und die Score-Stats des Runners', async () => {
    const p = await make();
    await p.handleAction('format.scoring', { mode: 'score' });
    const board = sm64BoardData(p.getState(), Date.now(), 0)!;
    expect(soloColumns(board).map((c) => c.label)).toEqual(['Klasse', 'Event-PB', 'Finishes', 'Performance', 'Grind']);
    const html = renderToStaticMarkup(createElement(SoloStatsLower, { data: board, feedId: 'r1', tickerOn: true }));
    expect(html).toContain('Alpha');
    expect(html).toContain('PRO');
    expect(html).toContain('55:00,0');
    expect(html).toContain('Punkte');
    expect(html).toContain('above-ticker');
    // Unbekannter Runner: nichts
    expect(renderToStaticMarkup(createElement(SoloStatsLower, { data: board, feedId: 'x', tickerOn: false }))).toBe('');
  });

  it('nimmt bei Zeit-Wertungen Fortschritt, Zeit und PB-Werte', async () => {
    const p = await make();
    const board = sm64BoardData(p.getState(), Date.now(), 0)!;
    expect(soloColumns(board).map((c) => c.key)).toEqual(['stars', 'time', 'delta', 'pb', 'runs', 'total']);
  });
});

describe('Tabellen-Grafiken: Herausanimieren', () => {
  it('kehrt beim Ausblenden die Zeilen-Reihenfolge um und blendet danach aus', async () => {
    const { BoardFull } = await import('../web/src/overlay/Boards');
    const { fullBoardExitMs } = await import('../web/src/overlay/presence');
    const data = {
      title: 'Tabelle',
      valueLabel: 'Punkte',
      columns: [],
      rows: ['a', 'b', 'c'].map((id, i) => ({
        feedId: id,
        rank: i + 1,
        name: id,
        value: '1',
        detail: '',
        active: false,
        cells: {},
      })),
    };
    const html = renderToStaticMarkup(
      createElement(BoardFull, { data, eventName: 'E', onAir: new Set<string>(), leaving: true }),
    );
    expect(html).toContain('leaving');
    expect(html).toContain('--ovb-exit-delay:240ms');
    // unterste Zeile zuerst
    expect([...html.matchAll(/animation-delay:(\d+)ms/g)].map((m) => Number(m[1]))).toEqual([60, 30, 0]);
    // Die Grafik bleibt lange genug stehen: Verzögerung + 0,4 s Ausblenden
    expect(fullBoardExitMs(3)).toBeGreaterThanOrEqual(240 + 400);
  });
});

describe('Vollbild-Tabelle: Spalten', () => {
  it('zeigt keinen aktuellen Split mehr', async () => {
    const { sm64BoardData } = await import('../web/src/formats/sm64/Sm64');
    const p = new Production(
      {
        id: 's',
        name: 'S',
        format: 'sm64-marathon',
        feeds: [{ id: 'r1', label: 'A' }],
        simulation: { enabled: false },
      },
      sm64Format,
      { obs: new ObsController(null), twitch: new TwitchClient(null), publicUrl: 'http://x', persist: false },
    );
    const board = sm64BoardData(p.getState(), Date.now(), 0)!;
    expect(board.columns.map((c) => c.label)).not.toContain('Aktueller Split');
    expect(board.rows[0].cells.split).toBeUndefined();
  });
});
